import { readFile, writeFile } from 'node:fs/promises';
import { aplicarEvento, atualizarExposicoes } from '../demo/estoque.mjs';

const [backup, contas, identificadorGerente, destino] = process.argv.slice(2);
if (!backup || !contas || !identificadorGerente || !destino) {
    throw new Error('Informe o JSON do backup, o inventário Auth, o e-mail ou UID do gerente e o arquivo privado de saída.');
}

const ler = async caminho => JSON.parse((await readFile(caminho, 'utf8')).replace(/^\uFEFF/, ''));
const legado = await ler(backup);
const inventario = await ler(contas);
if (!Array.isArray(inventario.users)) throw new Error('Inventário Auth inválido.');
const gerentes = inventario.users.filter(usuario => !usuario.disabled
    && (usuario.localId === identificadorGerente || usuario.email?.toLowerCase() === identificadorGerente.toLowerCase()));
if (gerentes.length !== 1) throw new Error('O gerente precisa corresponder a uma única conta ativa do Firebase Authentication.');
const gerenteUid = gerentes[0].localId;

const usuarios = Object.fromEntries(inventario.users.map(({ localId, displayName, disabled }) => {
    if (typeof localId !== 'string' || !localId || /[.#$\[\]/]/.test(localId)) {
        throw new Error('O inventário contém UID incompatível com o RTDB.');
    }
    const perfil = legado?.usuarios?.[localId] ?? legado?.Usuarios?.[localId];
    const nome = [perfil?.nome, displayName].find(valor => typeof valor === 'string' && valor.trim());
    const estado = { nome: nome?.trim().slice(0, 120) || 'Funcionário aguardando aprovação',
        status: disabled ? 'desativado' : 'pendente' };
    if (localId === gerenteUid) Object.assign(estado, { cargo: 'gerente', status: 'ativo', acessoGeral: true });
    return [localId, estado];
}));

const setores = { higiene: { nome: 'Higiene pessoal' } };
const operacao = {};
const horario = Date.now();
for (const [codigo, nome, estoqueTotal, quantidade] of [
    ['001001', 'Sabonete neutro fictício', 100, 30],
    ['001002', 'Xampu suave fictício', 15, 5],
    ['001003', 'Creme dental fictício', 0, 0]
]) {
    const produto = { nome, setor: 'higiene', estoqueTotal,
        exposicoes: { original: { original: true, capacidade: 30, minimo: 8, quantidade } } };
    atualizarExposicoes(produto, horario, gerenteUid);
    operacao[codigo] = produto;
}
operacao['001003'] = aplicarEvento(operacao['001003'],
    { id: 'demonstracao-ruptura', tipo: 'divergencia', quantidade: 0, exposicaoId: 'original',
        motivo: 'Exemplo fictício para demonstrar conferência de ruptura.' }, gerenteUid, horario);
const carga = { usuarios, setores, operacao, configuracoes: { modoDemonstracao: true, versaoModelo: 1 } };
await writeFile(destino, JSON.stringify(carga, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Carga privada preparada com ' + Object.keys(usuarios).length + ' perfis e 3 produtos fictícios.');
