export function movimentarEspaco(loja, codigo, evento, uid, agora, autorizado) {
    const origem = loja.operacao[codigo];
    const substituto = loja.operacao[evento.substituto];
    if (!/^\d+$/.test(evento.substituto) || codigo === evento.substituto || !substituto || !autorizado(substituto))
        throw new Error('Substituto inválido ou fora de sua responsabilidade.');
    if (!/^[\w-]{1,100}$/.test(evento.id) || !evento.motivo?.trim()) throw new Error('Informe o motivo.');
    origem.historico ??= {};
    const anterior = origem.historico[evento.id];
    const assinatura = JSON.stringify([evento.tipo,evento.substituto,evento.quantidade,evento.motivo,uid]);
    if (anterior) {
        if (anterior.assinatura !== assinatura) throw new Error('ID reutilizado.');
        return;
    }
    const espaco = origem.exposicoes.original;
    if (tarefaDeOutro(espaco, uid, agora)) throw new Error('Outro funcionário assumiu a tarefa.');
    const chave = 'temporaria_' + codigo;
    let quantidade;
    if (evento.tipo === 'remanejar') {
        quantidade = evento.quantidade;
        if (espaco.bloqueioComercial || espaco.substituto || !Number.isSafeInteger(quantidade) || quantidade <= 0
            || quantidade + espaco.quantidade > espaco.capacidade) throw new Error('Espaço indisponível.');
        const deposito = substituto.estoqueTotal - Object.values(substituto.exposicoes).reduce((s,e)=>s+e.quantidade,0);
        const principal = substituto.exposicoes.original;
        const reservado = principal.quantidade <= principal.minimo || principal.incompletaAposReposicao
            ? Math.min(deposito, principal.capacidade-principal.quantidade) : 0;
        if (quantidade > deposito-reservado) throw new Error('Saldo insuficiente após reservar o abastecimento do substituto.');
        substituto.exposicoes[chave] = { quantidade, capacidade:quantidade, minimo:0, original:false, setor:origem.setor };
        espaco.substituto = evento.substituto;
        espaco.sugestao = 0;
    } else {
        if (espaco.substituto !== evento.substituto || !substituto.exposicoes[chave]) throw new Error('Sem remanejamento ativo.');
        quantidade = substituto.exposicoes[chave].quantidade;
        delete substituto.exposicoes[chave];
        delete espaco.substituto;
        if(espaco.tarefaAtiva && origem.tarefas?.[espaco.tarefaAtiva]?.tipo==='restauracao') {
            Object.assign(origem.tarefas[espaco.tarefaAtiva],{status:'concluida',encerradaEm:agora,responsavelUid:uid,resultado:'restauracao'});
            delete espaco.tarefaAtiva;
            delete espaco.responsavelUid;
            delete espaco.iniciadaEm;
        }
        const deposito = origem.estoqueTotal - Object.values(origem.exposicoes).reduce((s,e)=>s+e.quantidade,0);
        espaco.sugestao = Math.min(espaco.capacidade-espaco.quantidade,deposito);
    }
    origem.historico[evento.id] = { ...evento, quantidade, assinatura, autorUid:uid, horario:agora, unidadesRepostas:0 };
    atualizarExposicoes(origem,agora,uid);
    atualizarExposicoes(substituto,agora,uid);
}
import { atualizarExposicoes, tarefaDeOutro } from './estoque.mjs';

export function sugerirSubstitutos(codigo, produtos) {
    const original=produtos.find(p=>p.codigo===codigo);
    if (!original?.categoria || !original.subcategoria || original.exposicoes.original.bloqueioComercial) return [];
    return produtos.filter(p=>{
        if (p.codigo===codigo || p.categoria!==original.categoria || p.subcategoria!==original.subcategoria) return false;
        const e=p.exposicoes.original;
        const reserva=e.quantidade<=e.minimo || e.incompletaAposReposicao ? e.capacidade-e.quantidade : 0;
        return p.estoqueTotal-Object.values(p.exposicoes).reduce((s,x)=>s+x.quantidade,0)>reserva;
    }).map(p=>p.codigo);
}
