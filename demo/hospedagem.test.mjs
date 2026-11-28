import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

test('transporte HTTP aceita o Hosting do ReposiMais e rejeita outra origem', async () => {
    const porta = 4217;
    const processo = spawn(process.execPath, ['demo/servidor.mjs'], {
        stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, PORT: String(porta), REPOSICHECK_AMBIENTE: 'remoto', REPOSICHECK_BIND: '127.0.0.1',
            REPOSICHECK_RTDB_URL: 'https://reposimais-default-rtdb.firebaseio.com',
            REPOSICHECK_ORIGEM: 'https://127.0.0.1:' + porta,
            REPOSICHECK_WEB_API_KEY: 'nao-utilizada-neste-teste' },
    });
    try {
        await new Promise((resolve,reject) => {
            const prazo = setTimeout(() => reject(new Error('Servidor de teste não iniciou.')), 8000);
            processo.stdout.once('data', () => { clearTimeout(prazo); resolve(); });
            processo.once('exit', () => { clearTimeout(prazo); reject(new Error('Servidor de teste encerrou.')); });
        });
        const consultar = origem => fetch('http://127.0.0.1:' + porta + '/evento', {
            method:'OPTIONS', headers:{ Origin:origem }, redirect:'error',
        });
        const aceito = await consultar('https://reposimais.web.app');
        assert.equal(aceito.status, 204);
        assert.equal(aceito.headers.get('access-control-allow-origin'), 'https://reposimais.web.app');
        const negado = await consultar('https://outra-origem.example.invalid');
        assert.equal(negado.status, 403);
        assert.equal(negado.headers.get('access-control-allow-origin'), null);
        const saude = await fetch('http://127.0.0.1:' + porta + '/health', { redirect:'error' });
        assert.deepEqual(await saude.json(), { pronto:true });
    } finally {
        processo.kill();
    }
});
