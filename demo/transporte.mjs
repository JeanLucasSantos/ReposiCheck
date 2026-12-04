const modo = process.env.REPOSICHECK_AMBIENTE ?? 'local';
if (!['local', 'remoto'].includes(modo)) throw new Error('Ambiente do serviço inválido.');
export const remoto = modo === 'remoto';

const instancia = remoto ? process.env.REPOSICHECK_RTDB_URL : 'http://127.0.0.1:9000';
const apiKey = remoto ? process.env.REPOSICHECK_WEB_API_KEY : 'demo-local';
const origem = remoto ? process.env.REPOSICHECK_ORIGEM ?? process.env.RENDER_EXTERNAL_URL : 'http://127.0.0.1:4173';
if (remoto && (!/^https:\/\/reposimais[a-z0-9-]*(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(instancia ?? '')
    || !/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(origem ?? '') || !apiKey)) {
    throw new Error('Configure a instância ReposiMais, a origem pública HTTPS e a chave web.');
}
const servidorAuth = 'https://identitytoolkit.googleapis.com';
const auth = remoto ? servidorAuth : 'http://127.0.0.1:9099/identitytoolkit.googleapis.com';
const ns = remoto ? '' : '?ns=demo-reposicheck-default-rtdb';
const credencial = remoto ? new (await import('google-auth-library')).GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/firebase.database', 'https://www.googleapis.com/auth/userinfo.email']
}) : null;
const credencialAvisos = remoto ? new (await import('google-auth-library')).GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/firebase.messaging']
}) : null;

export async function enviarAviso(mensagem) {
    if (!remoto) return false;
    const token = await credencialAvisos.getAccessToken();
    if (!token) return false;
    const requisitar = () => fetch('https://fcm.googleapis.com/v1/projects/reposimais/messages:send',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(mensagem)
    });
    let resposta = await requisitar();
    if (resposta.status===500 || resposta.status===503) {
        await resposta.body?.cancel();
        await new Promise(resolve=>setTimeout(resolve,1200));
        resposta=await requisitar();
    }
    await resposta.body?.cancel();
    // O corpo do erro pode conter identificadores de aparelhos. Não registrar seu conteúdo.
    return resposta.ok;
}

export function hostValido(host) {
    return remoto ? new URL(origem).host === host : ['127.0.0.1:4173','localhost:4173','10.0.2.2:4173'].includes(host);
}

export function origemPermitida(origemDaRequisicao) {
    return remoto && ['https://reposimais.web.app', 'https://reposimais.firebaseapp.com'].includes(origemDaRequisicao);
}

export async function banco(path, options = {}, tokenUsuario) {
    const token = tokenUsuario ?? (remoto ? await credencial.getAccessToken() : 'owner');
    if (!token) throw new Error('Credencial do serviço indisponível.');
    return fetch(instancia + '/' + path + '.json' + ns, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(7000),
        headers: { Authorization: 'Bearer ' + token, ...options.headers }
    });
}

export function conta(acao, dados) {
    return fetch(auth + '/v1/accounts:' + acao + '?key=' + encodeURIComponent(apiKey), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados), redirect: 'error', signal: AbortSignal.timeout(7000)
    });
}

export function tokenDoProjeto(token) {
    if (!token) return false;
    if (!remoto) return true;
    try {
        const partes = token.split('.');
        if (partes.length !== 3) return false;
        const identificacao = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
        // O Auth ainda valida a assinatura e a sessão em accounts:lookup.
        return identificacao.aud === 'reposimais'
            && identificacao.iss === 'https://securetoken.google.com/reposimais';
    } catch {
        return false;
    }
}
