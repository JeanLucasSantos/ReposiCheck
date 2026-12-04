import { createHash } from 'node:crypto';

const hash = valor => createHash('sha256').update(valor).digest('hex');
const idTokenValido = valor => typeof valor === 'string' && /^[A-Za-z0-9:_-]{12,512}$/.test(valor);
const validade = 45 * 86400000;

export function registrarDispositivo(loja, uid, token, agora) {
    if (!idTokenValido(token)) throw new Error('Identificador do aparelho inválido.');
    const chave = hash(token);
    loja.dispositivosAvisos ??= {};
    const existente = loja.dispositivosAvisos[chave];
    if (existente?.uid===uid && agora-existente.atualizadoEm<3600000) return false;
    for (const [id, d] of Object.entries(loja.dispositivosAvisos)) {
        if (!loja.usuarios?.[d.uid] || agora-d.atualizadoEm>=validade) delete loja.dispositivosAvisos[id];
    }
    const doUsuario = Object.entries(loja.dispositivosAvisos).filter(([id,d])=>id!==chave&&d.uid===uid)
        .sort(([,a],[,b])=>b.atualizadoEm-a.atualizadoEm);
    for (const [id] of doUsuario.slice(4)) delete loja.dispositivosAvisos[id];
    loja.dispositivosAvisos[chave]={uid,token,atualizadoEm:agora};
    return true;
}

export function tarefaParaAviso(operacao, codigo) {
    const produto=operacao?.[codigo];
    const exposicao=produto?.exposicoes?.original;
    const id=exposicao?.tarefaAtiva;
    const tarefa=produto?.tarefas?.[id];
    if (!tarefa) return null;
    return {id,tipo:tarefa.tipo,status:tarefa.status,responsavel:tarefa.responsavelUid,
        setor:produto.setor,setorSubstituto:operacao?.[exposicao.substituto]?.setor};
}

export function planejarAvisos(loja, antes, codigos, evento, agora) {
    const avisos=[];
    for (const codigo of new Set(codigos.filter(Boolean))) {
        const tarefa=tarefaParaAviso(loja.operacao,codigo);
        if (!tarefa) continue;
        const anterior=antes.get(codigo);
        const mesmaTarefa=anterior?.id===tarefa.id;
        const designada=evento.tipo==='designarTarefa' && tarefa.status==='em_andamento' &&
            tarefa.responsavel && anterior?.responsavel!==tarefa.responsavel;
        const disponivel=tarefa.status==='pendente' && (!mesmaTarefa || anterior.status!=='pendente');
        if (!designada && !disponivel) continue;
        const tipo=designada?'designada':tarefa.tipo==='restauracao'?'restauracao':'pendente';
        for (const dispositivo of Object.values(loja.dispositivosAvisos??{})) {
            const {uid,token,atualizadoEm}=dispositivo;
            const perfil=loja.usuarios?.[uid];
            if (!idTokenValido(token) || !Number.isFinite(atualizadoEm) || agora-atualizadoEm>=validade ||
                perfil?.status!=='ativo' || perfil.cargo!=='repositor' || (designada&&uid!==tarefa.responsavel)) continue;
            if (perfil.acessoGeral!==true && (perfil.setores?.[tarefa.setor]!==true ||
                (tarefa.setorSubstituto && perfil.setores?.[tarefa.setorSubstituto]!==true))) continue;
            const identidade=hash(JSON.stringify([codigo,tarefa.id,evento.id,tipo,uid]));
            avisos.push({message:{
                token,
                notification:{title:'ReposiCheck',body:'Você tem uma atualização nas suas tarefas.'},
                data:{uid,tipo,evento:identidade},
                android:{
                    priority:'HIGH',ttl:'900s',restricted_package_name:'com.example.reposimais',
                    notification:{tag:identidade,channel_id:'tarefas_loja',visibility:'PRIVATE',default_sound:true}
                }
            }});
        }
    }
    return avisos;
}

export async function enviarLoteDeAvisos(avisos, enviar) {
    let falhas=0;
    for (let i=0;i<avisos.length;i+=6) {
        const resultados=await Promise.allSettled(avisos.slice(i,i+6).map(aviso=>enviar(aviso)));
        falhas+=resultados.filter(r=>r.status==='rejected'||!r.value).length;
    }
    return falhas;
}
