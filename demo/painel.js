const el = id => document.getElementById(id);
for (const botao of document.querySelectorAll('[data-pagina]')) botao.onclick = () => {
    for (const pagina of document.querySelectorAll('.pagina')) pagina.hidden=pagina.id!==botao.dataset.pagina;
    for (const item of document.querySelectorAll('[data-pagina]')) item.setAttribute('aria-current',String(item===botao));
};
document.querySelector('[data-pagina=visao]').click();
let token, dados, pendente;
let linhas = [];
const config = await fetch('/ambiente.json').then(resposta => resposta.json()).catch(() => ({api:''}));
const origemApi = config.api || location.origin;
async function aguardarServico() {
    const limite = Date.now() + 95000;
    while (Date.now() < limite) {
        try {
            const resposta = await fetch(origemApi + '/health', {cache:'no-store',signal:AbortSignal.timeout(10000)});
            if (resposta.ok && (await resposta.json()).pronto) return;
        } catch {
            // Durante a inicialização o proxy pode responder antes de a API estar disponível.
        }
        el('mensagem').textContent = 'Iniciando o servidor. Isso pode levar cerca de um minuto.';
        await new Promise(resolve => setTimeout(resolve, 3000));
    }
    throw new Error('Servidor indisponível. Aguarde alguns instantes e tente entrar novamente.');
}
const nomes = {venda:'Venda simulada', entrada:'Entrada', reposicao:'Reposição', conferencia:'Conferência física',
    assumir:'Assumir tarefa', liberar:'Liberar tarefa', divergencia:'Registrar divergência',
    remanejar:'Remanejar espaço', restaurar:'Restaurar exposição',devolucao:'Devolver ao depósito',configurar:'Configurar exposição'};
async function api(rota, body = {}) {
    const resposta = await fetch(origemApi + rota, {method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer ' + (token ?? '')},
        body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});
    const resultado = await resposta.json().catch(() => ({erro:'O serviço não confirmou a resposta. Tente novamente.'}));
    if (!resposta.ok) {const erro=new Error(resultado.erro);erro.status=resposta.status;throw erro;}
    return resultado;
}
function mostrar() {
    const busca = el('busca').value.toLowerCase();
    for(const select of [el('evento').elements.codigo,el('evento').elements.substituto]) {
        const anterior=select.value;
        if(Array.from(select.options,o=>o.value).join('|')!==dados.produtos.map(p=>p.codigo).join('|')) {
            select.replaceChildren(...dados.produtos.map(p=>new Option(p.nome+' · '+p.codigo,p.codigo)));
            if(dados.produtos.some(p=>p.codigo===anterior)) select.value=anterior;
        }
    }
    el('produtos').replaceChildren();
    el('historico').replaceChildren();
    el('ocorrencias').replaceChildren(); linhas = [];
    let unidades = 0, conferencias = 0, completas=0, parciais=0, restauradas=0;
    const tempos=[], pessoas=new Map(), setores=new Map();
    for (const p of dados.produtos) {
        for (const h of Object.values(p.historico)) {
            const data = new Date(h.horario);
            const dia = [data.getFullYear(),String(data.getMonth()+1).padStart(2,'0'),String(data.getDate()).padStart(2,'0')].join('-');
            if ((el('inicio').value && dia<el('inicio').value) || (el('fim').value && dia>el('fim').value)
                || (el('autor').value && h.autorUid!==el('autor').value) || (el('filtroSetor').value && p.setor!==el('filtroSetor').value)) continue;
            linhas.push([dia,p.codigo,p.nome,p.setor,h.tipo,h.quantidade,h.autorUid]);
            unidades += h.unidadesRepostas;
            conferencias += Number(h.tipo === 'conferencia');
            completas+=Number(h.resultado==='completa'); parciais+=Number(h.resultado==='parcial');
            restauradas+=Number(h.tipo==='restaurar');
            if (Number.isFinite(h.tempoAtendimentoMs)) tempos.push(h.tempoAtendimentoMs);
            pessoas.set(h.autorUid,(pessoas.get(h.autorUid)??0)+h.unidadesRepostas);
            setores.set(p.setor,(setores.get(p.setor)??0)+h.unidadesRepostas);
            const linha = document.createElement('li');
            linha.textContent = new Date(h.horario).toLocaleString('pt-BR') + ' · ' + p.nome + ' · ' + nomes[h.tipo] + ' · ' + h.quantidade;
            el('historico').prepend(linha);
        }
        const e = p.exposicoes.original;
        for (const o of Object.values(p.ocorrencias ?? {})) {
            if ((o.resolvidaEm?'resolvida':'aberta')!==el('situacaoOc').value) continue;
            if(!o.tipo.toLowerCase().includes(el('tipoOc').value.toLowerCase()) || !p.setor.includes(el('setorOc').value))continue;
            if(el('desdeOc').value && o.criadaEm<new Date(el('desdeOc').value+'T00:00:00').getTime())continue;
            const li = document.createElement('li'); li.textContent = p.nome + ' · ' + p.setor + ' · ' + o.tipo
                + ' · ' + new Date(o.resolvidaEm || o.criadaEm).toLocaleString('pt-BR')+' · '+(o.resolvidaPor || o.autorUid);
            el('ocorrencias').append(li);
        }
        if (!(p.nome + p.codigo).toLowerCase().includes(busca)) continue;
        const card = document.createElement('article');
        for (const texto of [p.nome, p.codigo, 'Loja: ' + p.estoqueTotal, 'Exposição: ' + e.quantidade + ' / ' + e.capacidade,
            'Reposição sugerida: ' + e.sugestao, ...(e.ocorrencias ?? []), e.responsavelUid ? 'Em atendimento' : '',
            e.substituto ? 'Espaço remanejado · ' + (p.estoqueTotal > e.quantidade ? 'restauração necessária' : e.substituto) : '']) {
            if (!texto) continue;
            const linha = document.createElement('p'); linha.textContent = texto; card.append(linha);
        }
        el('produtos').append(card);
        const barra=document.createElement('progress'); barra.max=e.capacidade; barra.value=e.quantidade;
        barra.setAttribute('aria-label','Ocupação da exposição de '+p.nome); card.append(barra);
    }
    el('indicadores').textContent = unidades + ' unidades repostas · ' + conferencias + ' conferências';
    for(const [id,mensagem] of [['ocorrencias','Nenhuma ocorrência para os filtros selecionados.'],['historico','Nenhuma atividade no período selecionado.']]) {
        if(!el(id).childElementCount){const item=document.createElement('li');item.textContent=mensagem;el(id).append(item);}
    }
    el('metricasRelatorio').replaceChildren();
    for (const linha of [
        completas+' reposições completas · '+parciais+' parciais · '+conferencias+' conferências · '+restauradas+' restaurações',
        tempos.length?'Atendimento médio: '+Math.round(tempos.reduce((a,b)=>a+b,0)/tempos.length/60000)+' min':'Sem atendimentos cronometrados no período.',
        ...Array.from(pessoas,([uid,n])=>'Funcionário '+uid+' · '+n+' unidades repostas'),
        ...Array.from(setores,([s,n])=>'Setor '+s+' · '+n+' unidades repostas')
    ]) {const p=document.createElement('p');p.textContent=linha;el('metricasRelatorio').append(p);}
    const metricas = [
        ['Tarefas disponíveis',dados.produtos.filter(p=>p.exposicoes.original.sugestao>0 && !p.exposicoes.original.responsavelUid).length],
        ['Em atendimento',dados.produtos.filter(p=>p.exposicoes.original.responsavelUid).length],
        ['Rupturas totais',dados.produtos.filter(p=>!p.estoqueTotal).length],
        ['Espaços remanejados',dados.produtos.filter(p=>p.exposicoes.original.substituto).length],
        ['Tarefas concluídas',dados.produtos.reduce((n,p)=>n+Object.values(p.tarefas??{}).filter(t=>t.status==='concluida').length,0)],
        ['Divergências ativas',dados.produtos.filter(p=>p.exposicoes.original.divergencia).length]
    ];
    el('resumo').replaceChildren(...metricas.map(([titulo,valor])=>{
        const card=document.createElement('article'), numero=document.createElement('strong');
        numero.textContent=valor; card.append(titulo,numero); return card;
    }));
}
el('login').onsubmit = async e => {
    e.preventDefault();
    const formulario = e.target;
    const submit = formulario.querySelector('button');
    submit.disabled = true;
    el('mensagem').textContent = 'Conectando ao servidor…';
    try {
        await aguardarServico();
        token = (await api('/login', Object.fromEntries(new FormData(e.target)))).token;
        dados = await api('/consulta');
        if (dados.cargo !== 'gerente') throw new Error('O painel exige um perfil gerencial ativo.');
        await atualizarEquipe();
        el('acesso').hidden = true; el('operacao').hidden = false;
        const f = el('evento').elements;
        f.codigo.replaceChildren(...dados.produtos.map(p => new Option(p.nome,p.codigo)));
        f.substituto.replaceChildren(...dados.produtos.map(p => new Option(p.nome,p.codigo)));
        f.tipo.replaceChildren(...Object.entries(nomes)
            .filter(([k]) => dados.simulador || !['venda','entrada'].includes(k))
            .map(([k,v]) => new Option(v,k)));
        el('evento').oninput();
        e.target.reset(); el('mensagem').textContent = ''; mostrar();
    } catch (erro) { token = null; el('mensagem').textContent = erro.message; }
    finally { submit.disabled = false; }
};
el('sair').onclick = () => location.reload();
async function atualizarEquipe() {
    const equipe = await api('/funcionarios');
    el('equipe').elements.uid.replaceChildren(...equipe.map(p => new Option(p.nome + ' · ' + p.status,p.id)));
    const setores = Object.entries(await api('/setores'));
    for (const form of ['produto','equipe']) el(form).elements.setor.replaceChildren(...setores.map(([id,s])=>new Option(s.nome,id)));
    const lote=await api('/importacoes');
    el('lote').replaceChildren(new Option('Cadastro manual',''),...Object.entries(lote).map(([id,p])=>new Option(id+' · '+p.nome,id)));
    el('lote').onchange=()=>{
        const codigo=el('lote').value; if(!codigo) return;
        const campos=el('produto').elements; campos.codigo.value=codigo; campos.nome.value=lote[codigo].nome; campos.total.value=lote[codigo].estoqueTotal;
    };
}
for (const rota of ['setor','produto']) el(rota).onsubmit = async e => {
    e.preventDefault();
    const valores = Object.fromEntries(new FormData(e.target));
    if (rota==='produto') for (const k of ['quantidade','total','capacidade','minimo']) valores[k]=Number(valores[k]);
    if (rota==='produto') valores.bloqueioComercial=e.target.elements.restrito.checked;
    try { await api('/'+rota,valores); e.target.reset(); await atualizarEquipe(); dados=await api('/consulta'); mostrar(); el('mensagem').textContent='Cadastro confirmado.'; }
    catch(erro) { el('mensagem').textContent=erro.message; }
};
el('equipe').onsubmit = async e => {
    e.preventDefault();
    try {
        const form = new FormData(e.target);
        await api('/designar',{...Object.fromEntries(form),setores:form.getAll('setor'),acessoGeral:form.has('geral')});
        await atualizarEquipe(); el('mensagem').textContent = 'Atribuição confirmada.';
    } catch (erro) { el('mensagem').textContent = erro.message; }
};
let atualizando = false;
setInterval(async () => {
    if (!token || el('operacao').hidden || document.hidden || atualizando) return;
    atualizando = true;
    try {
        dados = await api('/consulta');
        if (dados.cargo !== 'gerente') throw new Error('Perfil sem acesso gerencial.');
        mostrar();
    } catch (erro) {
        if(erro.status===403 || erro.status===401 || erro.message==='Perfil sem acesso gerencial.') {
            token = null; el('operacao').hidden = true; el('acesso').hidden = false;
        }
        el('mensagem').textContent = erro.message;
    } finally { atualizando = false; }
},5000);
el('busca').oninput = mostrar;
el('situacaoOc').onchange=mostrar;
for(const id of ['tipoOc','setorOc','desdeOc']) el(id).oninput=mostrar;
for (const id of ['inicio','fim','autor','filtroSetor']) el(id).oninput=mostrar;
el('imprimir').onclick=()=>window.print();
el('csv').onclick=()=>{
    const escape = v => {
        let s=String(v); if (/^\s*[=+@-]/.test(s)) s="'"+s;
        return '"' + s.replaceAll('"','""') + '"';
    };
    const registros=[['Data','Código','Produto','Setor','Tipo','Quantidade','UID'],...linhas];
    const url=URL.createObjectURL(new Blob(['\uFEFF'+registros.map(r=>r.map(escape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a'); a.href=url; a.download='ReposiCheck-historico.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
};
el('evento').oninput = () => { pendente = null; const tipo=el('evento').elements.tipo.value;
    el('origemVenda').hidden=tipo!=='venda'; el('substituicao').hidden = !['remanejar','restaurar'].includes(tipo);
    el('minimoConfig').hidden=tipo!=='configurar';
    const p=dados.produtos.find(p=>p.codigo===el('evento').elements.codigo.value);
    el('sugestaoSubstituto').textContent=p?.sugestoesSubstitutos?.length?'Mesma categoria e subcategoria: '+p.sugestoesSubstitutos.join(', '):'Seleção manual. Confira a compatibilidade física e comercial.';
};
el('evento').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements;
    const botao = e.target.querySelector('button');
    const camposAtivos = Array.from(f).filter(campo => !campo.disabled);
    for (const campo of camposAtivos) campo.disabled = true;
    botao.textContent = 'Aguardando confirmação…';
    try {
        pendente ??= crypto.randomUUID();
        await api('/evento',{codigo:f.codigo.value,evento:{id:pendente,tipo:f.tipo.value,quantidade:Number(f.quantidade.value),minimo:f.tipo.value==='configurar'?Number(f.minimo.value):null,motivo:f.motivo.value,origemFisicaSimulada:f.tipo.value==='venda'?f.origemFisica.value:null,substituto:f.substituto.value,exposicaoId:'original'}});
        dados = await api('/consulta'); mostrar(); pendente = null;
        el('mensagem').textContent = 'Movimentação confirmada.'; f.quantidade.value = '';
    } catch (erro) { el('mensagem').textContent = erro.message; }
    finally {
        for (const campo of camposAtivos) campo.disabled = false;
        botao.textContent = 'Confirmar operação';
    }
};
