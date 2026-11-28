import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const [pasta, arquivoCarga, opcao] = process.argv.slice(2);
const verificarBackup = arquivoCarga === '--verificar-backup' && !opcao;
if (!pasta || !arquivoCarga || (opcao && opcao !== '--aplicar') || (arquivoCarga === '--verificar-backup' && !verificarBackup)) {
    throw new Error('Informe a pasta do backup, o JSON da carga e, para gravar, --aplicar.');
}
for (const chave of ['FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_DATABASE_EMULATOR_HOST', 'FIREBASE_TOKEN']) {
    assert.ok(!process.env[chave], 'Execute com o login oficial da CLI e fora dos emuladores.');
}
const projeto = 'reposimais';
const instancia = 'reposimais-default-rtdb';
const url = 'https://reposimais-default-rtdb.firebaseio.com';
const json = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
const manifesto = json(await readFile(join(pasta, 'manifesto.json')));
assert.equal(manifesto.projeto, projeto);
assert.equal(manifesto.instancia, instancia);

async function validarArquivo(nome) {
    const entrada = manifesto.arquivos.find(item => item.nome === nome);
    assert.ok(entrada, 'O manifesto precisa incluir dados e regras.');
    const arquivo = await readFile(join(pasta,nome));
    assert.equal(arquivo.length, entrada.bytes);
    assert.equal(createHash('sha256').update(arquivo).digest('hex'), entrada.sha256.toLowerCase());
    return json(arquivo);
}
const anterior = await validarArquivo('dados-export.json');
const regrasBackup = await validarArquivo('regras.json');
assert.ok(regrasBackup.rules, 'Backup sem regras.');
const candidata = json(await readFile(new URL('../database.rules.json',import.meta.url)));
const carga = verificarBackup ? null : json(await readFile(arquivoCarga));
if (carga) {
    assert.deepEqual(Object.keys(carga).sort(), ['configuracoes','operacao','setores','usuarios']);
    assert.ok(carga.configuracoes?.modoDemonstracao === true);
    assert.equal(Object.values(carga.usuarios).filter(perfil => perfil.cargo === 'gerente' && perfil.status === 'ativo').length, 1);
    assert.ok(Object.keys(carga.operacao).length > 0);
}

// Reutiliza em memória a autenticação oficial da versão local da CLI.
const require = createRequire(import.meta.url);
const caminhoCli = '../.tools/node_modules/firebase-tools/lib/';
const cliAuth = require(caminhoCli + 'auth.js');
const sessao = cliAuth.getGlobalDefaultAccount();
assert.ok(sessao?.user && sessao?.tokens, 'Faça firebase login na CLI.');
const { requireAuth } = require(caminhoCli + 'requireAuth.js');
const { getAccessToken } = require(caminhoCli + 'apiv2.js');
await requireAuth({ project: projeto, user: sessao.user, tokens: sessao.tokens }, true);
const token = await getAccessToken();
const requisitar = (caminho, opcoes = {}) => fetch(url + caminho, {
    ...opcoes, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + token, ...opcoes.headers }
});
const regras = await requisitar('/.settings/rules.json');
assert.ok(regras.ok, 'Não foi possível confirmar as regras publicadas.');
assert.ok(isDeepStrictEqual(await regras.json(), candidata),
    'As regras remotas são diferentes das candidatas locais.');
const atual = await requisitar('/.json?format=export', { headers: { 'X-Firebase-ETag': 'true' } });
assert.ok(atual.ok && atual.headers.has('etag'), 'Não foi possível confirmar o estado atual do banco.');
assert.ok(isDeepStrictEqual(await atual.json(), anterior),
    'O banco mudou após o backup. Gere e verifique um novo backup antes de gravar.');
if (opcao === '--aplicar') {
    const confirmacao = await requisitar('/.json', {
        method: 'PUT', headers: { 'If-Match': atual.headers.get('etag'), 'Content-Type': 'application/json' },
        body: JSON.stringify(carga)
    });
    assert.ok(confirmacao.ok, 'Substituição não confirmada. HTTP ' + confirmacao.status);
    console.log('Substituição confirmada no Realtime Database de ReposiMais.');
} else {
    console.log('Prévia confirmada. Backup, regras e estado remoto conferem. Nenhuma gravação executada.');
}
