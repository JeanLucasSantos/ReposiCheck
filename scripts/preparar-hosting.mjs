import { copyFile, mkdir, writeFile } from 'node:fs/promises';

const origem = process.argv[2];
if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origem ?? '')) {
    throw new Error('Informe a origem HTTPS do serviço Render, sem caminho nem barra final.');
}

const raiz = new URL('../.firebase/', import.meta.url);
const publico = new URL('hosting-public/', raiz);
await mkdir(publico, { recursive: true });
for (const [arquivo, destino] of [
    ['demo/painel.html', 'index.html'],
    ['demo/painel.css', 'painel.css'],
    ['demo/painel.js', 'painel.js'],
    ['assets/logo_previa.png', 'marca.png'],
]) {
    await copyFile(new URL('../' + arquivo, import.meta.url), new URL(destino, publico));
}
await writeFile(new URL('ambiente.json', publico), JSON.stringify({ api: origem }) + '\n');
const politica = "default-src 'self'; connect-src 'self' " + origem
    + "; frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
const config = {
    hosting: {
        site: 'reposimais',
        public: 'hosting-public',
        headers: [{ source: '**', headers: [
            { key: 'Content-Security-Policy', value: politica },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'Cache-Control', value: 'no-cache' },
        ] }],
    },
};
await writeFile(new URL('firebase.hosting.json', raiz), JSON.stringify(config, null, 2) + '\n');
console.log('Painel preparado para o Firebase Hosting. A publicação é uma operação separada.');
