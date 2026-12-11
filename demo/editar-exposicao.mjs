import { atualizarExposicoes } from './estoque.mjs';

export function prepararEdicaoExposicao(produto, valores, setores, agora) {
    const e=produto.exposicoes?.original;
    if (!e || !valores || typeof valores !== 'object')
        return {status:400,erro:'Exposição original indisponível.'};
    const {setor,localizacao,bloqueioComercial,capacidade,minimo,anterior}=valores;
    if (typeof setor!=='string' || !Object.hasOwn(setores??{},setor)
        || typeof localizacao!=='string' || localizacao.trim().length>120
        || typeof bloqueioComercial!=='boolean' || !Number.isSafeInteger(capacidade)
        || !Number.isSafeInteger(minimo) || capacidade<1 || capacidade<e.quantidade || minimo<0 || minimo>capacidade)
        return {status:400,erro:'Revise o setor, a localização, a capacidade e o mínimo. A capacidade deve comportar as unidades expostas.'};
    const antes={nome:produto.nome,categoria:produto.categoria??'',subcategoria:produto.subcategoria??'',
        setor:produto.setor,localizacao:e.localizacao??'',bloqueioComercial:e.bloqueioComercial===true,
        capacidade:e.capacidade,minimo:e.minimo};
    if (Object.entries(antes).some(([k,v])=>anterior?.[k]!==v))
        return {status:409,erro:'A exposição mudou. Abra Configurar novamente para revisar os dados atuais.'};
    const emAtendimento=e.responsavelUid && (!e.iniciadaEm || agora-e.iniciadaEm<30*60*1000);
    if (setor!==produto.setor && (emAtendimento || Object.keys(produto.exposicoes).some(id=>id!=='original') || e.substituto))
        return {status:409,erro:'Aguarde o fim do atendimento ou do remanejamento antes de mudar o setor.'};
    if (e.substituto && capacidade!==e.capacidade)
        return {status:409,erro:'Restaure a exposição antes de alterar a capacidade.'};
    return {antes, depois:{setor,localizacao:localizacao.trim(),bloqueioComercial,capacidade,minimo}};
}

export function aplicarEdicaoExposicao(produto, dados, horario, uid) {
    produto.setor=dados.setor;
    Object.assign(produto.exposicoes.original,dados);
    atualizarExposicoes(produto,horario,uid);
}
