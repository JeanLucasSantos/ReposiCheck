// Transformação pura para uso dentro de uma transação sobre a operação da loja.
// Cada evento pertence a um produto. A chave externa deve ser estável em tentativas repetidas.
export function aplicarEvento(anterior, evento, autorUid, horario) {
    const { id, tipo, quantidade, exposicaoId, motivo } = evento;
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id ?? '') || !autorUid || !Number.isSafeInteger(horario))
        throw new Error('Evento sem identificação válida.');
    const camposAssinatura = [tipo, quantidade, exposicaoId ?? null, motivo ?? null, evento.minimo ?? null, autorUid,evento.origemFisicaSimulada ?? null];
    if (tipo === 'designarTarefa') camposAssinatura.push(evento.tarefaId, evento.responsavelUid, evento.responsavelAnteriorUid ?? null);
    const assinatura = JSON.stringify(camposAssinatura);
    if (Object.hasOwn(anterior.historico ?? {}, id)) {
        if (anterior.historico[id].assinatura !== assinatura) throw new Error('ID reutilizado.');
        return anterior;
    }
    const estado = structuredClone(anterior);
    const espacos = Object.entries(estado.exposicoes);
    const totalExposto = espacos.reduce((soma, [, e]) => soma + e.quantidade, 0);
    const deposito = estado.estoqueTotal - totalExposto;
    if (!Number.isSafeInteger(deposito) || deposito < 0) throw new Error('Saldo inconsistente.');
    if (!Number.isSafeInteger(quantidade) || quantidade < (['conferencia','divergencia','assumir','liberar','designarTarefa'].includes(tipo) ? 0 : 1))
        throw new Error('Quantidade inválida.');
    const e = Object.hasOwn(estado.exposicoes, exposicaoId) ? estado.exposicoes[exposicaoId] : null;
    if (e && !e.original && !['entrada','venda'].includes(tipo))
        throw new Error('A ocupação temporária exige a operação de remanejamento ou restauração.');
    const antes = e?.quantidade ?? null;
    const inicio = e?.iniciadaEm;
    if (tipo === 'venda') {
        if (quantidade > estado.estoqueTotal) throw new Error('Saldo insuficiente.');
        estado.estoqueTotal -= quantidade;
        let restante = quantidade;
        // A exposição original tem prioridade. Temporárias seguem a ordem dos identificadores.
        espacos.sort(([a, x], [b, y]) => Number(!!y.original) - Number(!!x.original) || a.localeCompare(b));
        for (const [, espaco] of espacos) {
            const retirada = Math.min(restante, espaco.quantidade);
            espaco.quantidade -= retirada;
            restante -= retirada;
        }
    } else if (tipo === 'devolucao') {
        if (!e || quantidade>e.quantidade || !motivo?.trim()) throw new Error('Verifique as unidades expostas e o motivo da devolução.');
        e.quantidade-=quantidade;
    } else if (tipo === 'entrada') {
        estado.estoqueTotal += quantidade;
        if (!Number.isSafeInteger(estado.estoqueTotal)) throw new Error('Saldo acima do limite.');
    } else if (tipo === 'configurar') {
        if (!e || quantidade < e.quantidade || !Number.isSafeInteger(evento.minimo) || evento.minimo < 0 || evento.minimo > quantidade)
            throw new Error('Capacidade ou mínimo inválido.');
        e.capacidade = quantidade; e.minimo = evento.minimo;
    } else if (tipo === 'designarTarefa') {
        if (!e?.tarefaAtiva || e.tarefaAtiva !== evento.tarefaId ||
            !['pendente','em_andamento'].includes(estado.tarefas?.[evento.tarefaId]?.status))
            throw new Error('A tarefa não está mais disponível.');
        if ((e.responsavelUid ?? null) !== (evento.responsavelAnteriorUid ?? null))
            throw new Error('O responsável mudou. Atualize a lista e tente novamente.');
        const restauracao = estado.tarefas[evento.tarefaId].tipo === 'restauracao';
        if (restauracao ? !e.substituto || deposito <= 0 : !(e.sugestao > 0))
            throw new Error('A tarefa não está mais disponível.');
        e.responsavelUid = evento.responsavelUid;
        e.iniciadaEm = horario;
    } else if (tipo === 'assumir' || tipo === 'liberar') {
        if (!e || (!e.sugestao && estado.tarefas?.[e.tarefaAtiva]?.tipo !== 'restauracao')) throw new Error('Tarefa indisponível.');
        if (tarefaDeOutro(e, autorUid, horario))
            throw new Error('Outro funcionário assumiu a tarefa.');
        if (tipo === 'assumir') { e.responsavelUid = autorUid; e.iniciadaEm = horario; }
        else { delete e.responsavelUid; delete e.iniciadaEm; }
    } else if (tipo === 'divergencia') {
        if (!e || !motivo?.trim()) throw new Error('Descreva a divergência observada.');
        if (tarefaDeOutro(e, autorUid, horario)) throw new Error('Outro funcionário assumiu a tarefa.');
        e.divergencia = { motivo, autorUid, horario };
    } else if (tipo === 'reposicao' || tipo === 'conferencia') {
        if (!e) throw new Error('Exposição desconhecida.');
        if (tarefaDeOutro(e, autorUid, horario))
            throw new Error('Outro funcionário assumiu a tarefa.');
        const nova = tipo === 'reposicao' ? antes + quantidade : quantidade;
        if (nova > e.capacidade || nova - antes > deposito) throw new Error('Quantidade incompatível com o saldo ou capacidade.');
        if ((tipo === 'conferencia' || nova < e.capacidade) && !motivo?.trim()) throw new Error('Informe o motivo.');
        e.quantidade = nova;
        delete e.divergencia;
        delete e.responsavelUid;
        delete e.iniciadaEm;
        if (tipo === 'reposicao') {
            e.ultimaReposicao = horario;
            e.incompletaAposReposicao = nova < e.capacidade;
        }
        if (nova === e.capacidade) e.incompletaAposReposicao = false;
    } else throw new Error('Tipo de evento desconhecido.');

    if (e?.tarefaAtiva && ['reposicao','conferencia','divergencia'].includes(tipo)) {
        const tarefa=estado.tarefas?.[e.tarefaAtiva];
        if(tarefa) Object.assign(tarefa,{status:'concluida',encerradaEm:horario,responsavelUid:autorUid,
            resultado:tipo==='reposicao'?(e.quantidade===e.capacidade?'completa':'parcial'):tipo,
            quantidadeReposta:tipo==='reposicao'?quantidade:0,motivo:motivo??''});
        delete e.tarefaAtiva;
    }
    atualizarExposicoes(estado, horario, autorUid);
    estado.historico ??= {};
    Object.defineProperty(estado.historico, id, { enumerable: true, configurable: true, writable: true,
        value: { ...evento, autorUid, horario, assinatura, antes, depois: e?.quantidade ?? null,
            resultado: tipo==='reposicao' ? (e.quantidade===e.capacidade?'completa':'parcial') : tipo,
            tempoAtendimentoMs: tipo==='reposicao' && inicio ? horario-inicio : null,
            unidadesRepostas: tipo === 'reposicao' ? quantidade : 0 } });
    return estado;
}

export function tarefaDeOutro(exposicao, uid, horario) {
    return exposicao.responsavelUid && exposicao.responsavelUid !== uid &&
        horario - exposicao.iniciadaEm < 30*60*1000;
}

export function atualizarExposicoes(estado, horario, autorUid) {
    const espacos = Object.entries(estado.exposicoes);
    const disponivel = estado.estoqueTotal - espacos.reduce((soma, [, x]) => soma + x.quantidade, 0);
    for (const [id, espaco] of espacos) {
        const espacoLivre = espaco.capacidade - espaco.quantidade;
        const necessita = espaco.quantidade <= espaco.minimo || espaco.incompletaAposReposicao;
        espaco.sugestao = espaco.original && necessita && !espaco.divergencia && !espaco.substituto ? Math.min(espacoLivre, disponivel) : 0;
        espaco.ocorrencias = [];
        if (!estado.estoqueTotal) espaco.ocorrencias.push('Ruptura total');
        if (!disponivel) espaco.ocorrencias.push('Falta no depósito');
        if (!espaco.quantidade) espaco.ocorrencias.push('Gôndola vazia');
        if (espaco.incompletaAposReposicao) espaco.ocorrencias.push('Exposição incompleta');
        if (espaco.divergencia) espaco.ocorrencias.push('Divergência física');
        if (espaco.substituto && disponivel > 0) espaco.ocorrencias.push('Restaurar exposição original');
        if (!espaco.original) continue;
        const tipoTarefa=espaco.substituto && disponivel>0?'restauracao':'reposicao';
        const executavel=tipoTarefa==='restauracao'||espaco.sugestao>0;
        estado.tarefas??={};
        let tarefa=estado.tarefas[espaco.tarefaAtiva];
        if(tarefa && (!executavel || tarefa.tipo!==tipoTarefa)) {
            Object.assign(tarefa,{status:'bloqueada',encerradaEm:horario});
            delete espaco.tarefaAtiva; delete espaco.responsavelUid; delete espaco.iniciadaEm; tarefa=null;
        }
        if(executavel) {
            if(!tarefa) {
                espaco.tarefaAtiva='t_'+Object.keys(estado.tarefas).length;
                tarefa={criadaEm:horario,tipo:tipoTarefa,exposicaoId:id};
                estado.tarefas[espaco.tarefaAtiva]=tarefa;
            }
            tarefa.quantidadeSugerida=espaco.sugestao;
            tarefa.status=espaco.responsavelUid?'em_andamento':'pendente';
            if(espaco.responsavelUid) Object.assign(tarefa,{responsavelUid:espaco.responsavelUid,iniciadaEm:espaco.iniciadaEm});
            else {delete tarefa.responsavelUid;delete tarefa.iniciadaEm;}
        }
        estado.ocorrencias ??= {};
        for (const ocorrencia of Object.values(estado.ocorrencias)) {
            if (ocorrencia.exposicaoId === id && !ocorrencia.resolvidaEm && !espaco.ocorrencias.includes(ocorrencia.tipo))
                Object.assign(ocorrencia,{resolvidaEm:horario,resolvidaPor:autorUid});
        }
        for (const tipo of espaco.ocorrencias) {
            if (Object.values(estado.ocorrencias).some(o=>o.tipo===tipo && o.exposicaoId===id && !o.resolvidaEm)) continue;
            const chave = 'oc_' + Object.keys(estado.ocorrencias).length;
            estado.ocorrencias[chave]={tipo,exposicaoId:id,criadaEm:horario,autorUid};
        }
    }
}
