import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { aplicarEvento, atualizarExposicoes } from './estoque.mjs';
import { movimentarEspaco, sugerirSubstitutos } from './remanejamento.mjs';
import { banco, conta, enviarAviso, hostValido, origemPermitida, remoto, tokenDoProjeto, validarCredencialDeAvisos } from './transporte.mjs';
import { registrarDispositivo, tarefaParaAviso, planejarAvisos, enviarLoteDeAvisos } from './avisos.mjs';
import { prepararEdicaoExposicao, aplicarEdicaoExposicao } from './editar-exposicao.mjs';
const saude = { pronto:true, edicaoProduto:true, designacaoTarefa:true, edicaoNome:true, avisosTarefas:true,
    edicaoExposicao:true, avisosVisiveis:true, credencialAvisos:remoto?'verificando':'local' };
let consultaCredencial;
let ultimaConsultaCredencial = 0;
function atualizarSaudeDosAvisos() {
    const agora=Date.now();
    const intervalo=saude.credencialAvisos==='aceita'?60*60*1000:20000;
    if (!remoto || consultaCredencial || agora-ultimaConsultaCredencial<intervalo) return;
    ultimaConsultaCredencial=agora;
    consultaCredencial=validarCredencialDeAvisos().then(estado=>{saude.credencialAvisos=estado;})
        .finally(()=>{consultaCredencial=null;});
}
function notificar(avisos) {
    if (!remoto || !avisos.length) return;
    void enviarLoteDeAvisos(avisos,enviarAviso).then(falhas=>{
        if (falhas) console.warn('Avisos de tarefas sem confirmação do FCM:',falhas);
    }).catch(()=>console.warn('Falha ao processar avisos de tarefas.'));
}
async function json(resposta) {
    if (!resposta.ok) throw new Error('Serviço local recusou a solicitação.');
    return resposta.json();
}
async function corpo(req) {
    let texto = '';
    for await (const parte of req) {
        texto += parte;
        if (texto.length > 16384) throw new Error('Solicitação muito extensa.');
    }
    return JSON.parse(texto);
}
const servidor = http.createServer(async (req, res) => {
    const responder = (status, valor) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(valor));
    };
    const responderSaude = () => {
        atualizarSaudeDosAvisos();
        return responder(200,saude);
    };
    try {
        if (req.method === 'GET' && req.url === '/health' && !req.headers.origin)
            return responderSaude();
        if (!hostValido(req.headers.host))
            return responder(403, { erro: 'Destino inválido.' });
        const origem = req.headers.origin;
        if (origemPermitida(origem)) {
            res.setHeader('Access-Control-Allow-Origin', origem);
            res.setHeader('Vary', 'Origin');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
            if (req.method === 'OPTIONS') {
                res.writeHead(204);
                return res.end();
            }
        } else if (origem && (req.method === 'OPTIONS' || new URL(origem).host !== req.headers.host)) {
            return responder(403, { erro: 'Origem não autorizada.' });
        }
        if (req.method === 'GET' && req.url === '/health')
            return responderSaude();
        if (req.method === 'GET' && req.url === '/ambiente.json')
            return responder(200, { api: '' });
        if (req.method === 'GET' && ['/', '/painel.js','/painel.css'].includes(req.url)) {
            const arquivo = req.url === '/' ? 'painel.html' : req.url.slice(1);
            res.setHeader('Content-Type', ({'/':'text/html','/painel.js':'text/javascript','/painel.css':'text/css'})[req.url] + '; charset=utf-8');
            res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'");
            return res.end(await readFile(new URL(arquivo, import.meta.url)));
        }
        if (req.method === 'GET' && req.url === '/marca.png') {
            res.setHeader('Content-Type','image/png');
            return res.end(await readFile(new URL('../assets/logo_previa.png',import.meta.url)));
        }
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
            return responder(405, { erro: 'Solicitação inválida.' });
        const dados = await corpo(req);
        if (!remoto && ['/cadastro/auth','/cadastro/perfil'].includes(req.url)) {
            if (req.url === '/cadastro/auth') {
                const resultado = await conta(dados.recuperar === true ? 'signInWithPassword' : 'signUp',
                    {email:dados.email,password:dados.password,returnSecureToken:true});
                const sessao = await resultado.json();
                return responder(resultado.status, resultado.ok ? {idToken:sessao.idToken,localId:sessao.localId}
                    : {error:{message:sessao.error?.message}});
            }
            const tokenCadastro = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
            if (!tokenCadastro) return responder(401,{erro:'Sessão de cadastro inválida.'});
            const verificacao = await conta('lookup',{idToken:tokenCadastro});
            const identidade = verificacao.ok ? (await verificacao.json()).users?.[0] : null;
            if (!identidade || identidade.disabled) return responder(401,{erro:'Sessão de cadastro inválida.'});
            const perfil = await banco('usuarios/'+identidade.localId,{method:'PUT',
                body:JSON.stringify({nome:dados.nome,status:'pendente'})},tokenCadastro);
            return responder(perfil.status,{confirmado:perfil.ok});
        }
        if (req.url === '/login') {
            const login = await conta('signInWithPassword', {email:dados.email,password:dados.senha,returnSecureToken:true});
            if (!login.ok) return responder(401, { erro:'Confira o e-mail e a senha.' });
            const sessao = await login.json();
            if (!tokenDoProjeto(sessao.idToken)) return responder(401,{erro:'Sessão de outro projeto.'});
            return responder(200, { token:sessao.idToken, uid:sessao.localId, email:sessao.email });
        }
        const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
        if (!tokenDoProjeto(token)) return responder(401,{erro:'Sessão inválida. Entre novamente.'});
        const verificacao = await conta('lookup', { idToken: token });
        if(!verificacao.ok) return responder(401,{erro:'Sessão inválida. Entre novamente.'});
        const identidade=await verificacao.json();
        const contaAtiva = identidade.users?.[0];
        if (!contaAtiva?.localId || contaAtiva.disabled)
            return responder(401,{erro:'Sessão inválida. Entre novamente.'});
        const uid = contaAtiva.localId;
        // Perfis e saldos participam da mesma transação. Uma revogação concorrente invalida o ETag.
        for (let tentativa = 0; tentativa < 6; tentativa++) {
            const leitura = await banco('', { headers: { 'X-Firebase-ETag': 'true' } });
            const loja = await json(leitura);
            const perfil = loja?.usuarios?.[uid];
            if (perfil?.status !== 'ativo' || !['gerente','repositor'].includes(perfil.cargo))
                return responder(403, { erro: 'Perfil sem liberação.' });
            const gerente = perfil.cargo === 'gerente';
            if (req.url === '/avisos/dispositivo') {
                if (perfil.cargo!=='repositor') return responder(403,{erro:'Avisos operacionais são destinados aos repositores.'});
                if (!registrarDispositivo(loja,uid,dados.token,Date.now()))
                    return responder(200,{confirmado:true});
                const escrita=await banco('',{method:'PUT',headers:{'if-match':leitura.headers.get('etag')},body:JSON.stringify(loja)});
                if (escrita.status===412) continue;
                await json(escrita);
                return responder(200,{confirmado:true});
            }
            if (req.url === '/perfil/nome') {
                if (!gerente) return responder(403,{erro:'Somente o gerente pode editar nomes.'});
                const {id, funcionarioUid} = dados;
                const nome = typeof dados.nome === 'string' ? dados.nome.trim() : '';
                if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof funcionarioUid !== 'string' ||
                    !Object.hasOwn(loja.usuarios,funcionarioUid) || !nome || nome.length>120 || /[\p{Cc}]/u.test(nome))
                    return responder(400,{erro:'Informe um funcionário válido e um nome de até 120 caracteres.'});
                const pessoa = loja.usuarios[funcionarioUid];
                loja.auditoriaAdministrativa ??= {};
                const chave = 'nome-'+id;
                const anterior = loja.auditoriaAdministrativa[chave];
                if (anterior) {
                    const mesmaOperacao = anterior.autorUid===uid && anterior.funcionarioUid===funcionarioUid && anterior.depois?.nome===nome;
                    return mesmaOperacao ? responder(200,{confirmado:true})
                        : responder(409,{erro:'Esta solicitação já foi usada com outros dados.'});
                }
                if (pessoa.nome===nome) return responder(200,{confirmado:true});
                loja.auditoriaAdministrativa[chave]={tipo:'edicaoNome',autorUid:uid,funcionarioUid,horario:Date.now(),
                    antes:{nome:pessoa.nome??null},depois:{nome}};
                pessoa.nome=nome;
                const escrita = await banco('',{method:'PUT',headers:{'if-match':leitura.headers.get('etag')},body:JSON.stringify(loja)});
                if (escrita.status===412) continue;
                await json(escrita);
                return responder(200,{confirmado:true});
            }
            if (req.url === '/importacoes') {
                if (!gerente) return responder(403,{erro:'Acesso exclusivo da gerência.'});
                return responder(200,loja.catalogo_importado ?? {});
            }
            if (req.url === '/setores') {
                if (!gerente) return responder(403,{erro:'Somente o gerente administra setores.'});
                return responder(200,loja.setores ?? {});
            }
            if (req.url === '/produto/editar') {
                if (!gerente) return responder(403,{erro:'Somente o gerente administra o catálogo.'});
                const {codigo,id}=dados;
                if (typeof codigo!=='string'||!/^\d{1,40}$/.test(codigo)||
                    typeof id!=='string'||!/^edicao-[a-f0-9-]{36}$/.test(id))
                    return responder(400,{erro:'Edição inválida.'});
                const produto=loja.operacao?.[codigo];
                if(!produto)return responder(404,{erro:'Produto não encontrado.'});
                const campos=['nome','categoria','subcategoria'];
                if(campos.some(campo=>typeof dados[campo]!=='string'||dados[campo].trim().length>120)||!dados.nome.trim())
                    return responder(400,{erro:'Informe o nome e use até 120 caracteres em cada campo.'});
                const alteracoes=Object.fromEntries(campos.map(campo=>[campo,dados[campo].trim()]));
                const querEditarExposicao=Object.hasOwn(dados,'exposicao');
                const assinatura=JSON.stringify(querEditarExposicao
                    ? [uid,codigo,alteracoes,dados.exposicao] : [uid,codigo,alteracoes]);
                loja.auditoriaAdministrativa??={};
                const existente=loja.auditoriaAdministrativa[id];
                if(existente)return existente.assinatura===assinatura?responder(200,{confirmado:true})
                    :responder(409,{erro:'Esta edição já foi registrada com outros dados.'});
                const agora=Date.now();
                const edicao=querEditarExposicao
                    ? prepararEdicaoExposicao(produto,dados.exposicao,loja.setores,agora) : null;
                if (edicao?.erro) return responder(edicao.status,{erro:edicao.erro});
                const antes=edicao?.antes??Object.fromEntries(campos.map(campo=>[campo,produto[campo]??null]));
                const tarefaAnterior=edicao && remoto
                    ? new Map([[codigo,tarefaParaAviso(loja.operacao,codigo)]]) : null;
                Object.assign(produto,alteracoes);
                if (edicao) aplicarEdicaoExposicao(produto,edicao.depois,agora,uid);
                loja.auditoriaAdministrativa[id]={tipo:edicao?'edicaoExposicao':'edicaoProduto',autorUid:uid,codigo,horario:agora,
                    antes,depois:{...alteracoes,...edicao?.depois},assinatura};
                const escrita=await banco('',{method:'PUT',headers:{'if-match':leitura.headers.get('etag')},body:JSON.stringify(loja)});
                if(escrita.status===412)continue;
                await json(escrita);
                if (tarefaAnterior) notificar(planejarAvisos(loja,tarefaAnterior,[codigo],{id},agora));
                return responder(200,{confirmado:true});
            }
            if (req.url === '/setor' || req.url === '/produto') {
                if (!gerente) return responder(403,{erro:'Somente o gerente administra o catálogo.'});
                const nome = String(dados.nome ?? '').trim();
                let avisos=[];
                if (!nome || nome.length > 120) throw new Error('Informe um nome de até 120 caracteres.');
                if (req.url === '/setor') {
                    if (!/^[a-z0-9-]{1,50}$/.test(dados.id) || ['constructor','prototype'].includes(dados.id))
                        throw new Error('Identificador de setor inválido.');
                    loja.setores ??= {}; loja.setores[dados.id] = { nome };
                } else {
                    const {codigo,total,quantidade,capacidade,minimo,setor} = dados;
                    if (!/^\d{1,40}$/.test(codigo) || loja.operacao?.[codigo] || !Object.hasOwn(loja.setores ?? {},setor)
                        || ![total,quantidade,capacidade,minimo].every(n=>Number.isSafeInteger(n)&&n>=0)
                        || capacidade===0 || quantidade>total || quantidade>capacidade || minimo>capacidade)
                        throw new Error('Revise código, setor, saldo e limites da exposição.');
                    loja.operacao ??= {};
                    loja.operacao[codigo] = {nome,setor,estoqueTotal:total,categoria:String(dados.categoria ?? ''),subcategoria:String(dados.subcategoria ?? ''),exposicoes:{original:{
                        original:true,capacidade,minimo,quantidade,localizacao:String(dados.localizacao ?? ''),
                        bloqueioComercial:dados.bloqueioComercial===true,
                        sugestao:quantidade<=minimo ? Math.min(total-quantidade,capacidade-quantidade) : 0
                    }}};
                    const importado=loja.catalogo_importado?.[codigo];
                    if(importado) for(const campo of ['marca','preco','categoria','subcategoria']) {
                        if(!loja.operacao[codigo][campo] && importado[campo]!=null) loja.operacao[codigo][campo]=importado[campo];
                    }
                    atualizarExposicoes(loja.operacao[codigo],Date.now(),uid);
                    if (remoto) avisos=planejarAvisos(loja,new Map(),[codigo],{id:'produto-'+codigo},Date.now());
                    if (loja.catalogo_importado) delete loja.catalogo_importado[codigo];
                }
                const escrita = await banco('',{method:'PUT',headers:{'if-match':leitura.headers.get('etag')},body:JSON.stringify(loja)});
                if (escrita.status===412) continue;
                await json(escrita);
                notificar(avisos);
                return responder(200,{confirmado:true});
            }
            if (req.url === '/funcionarios') {
                if (!gerente) return responder(403, { erro:'Acesso exclusivo da gerência.' });
                return responder(200, Object.entries(loja.usuarios).map(([id,p]) =>
                    ({id,nome:p.nome,status:p.status,cargo:p.cargo,setores:p.setores,acessoGeral:p.acessoGeral})));
            }
            const autorizado = p => gerente || perfil.acessoGeral === true || perfil.setores?.[p.setor] === true;
            if (req.url === '/consulta') {
                const produtos = Object.entries(loja.operacao ?? {}).filter(([,p]) => autorizado(p))
                    .map(([codigo,p]) => ({ ...p, codigo, historico: Object.fromEntries(
                        Object.entries(p.historico ?? {}).filter(([,h]) => gerente || h.autorUid === uid)) }));
                for (const produto of produtos) produto.sugestoesSubstitutos=sugerirSubstitutos(produto.codigo,produtos);
                const setoresAtendidos = Object.entries(loja.setores??{}).filter(([id])=>autorizado({setor:id}))
                    .map(([id,setor])=>setor.nome || id);
                return responder(200, { nome: perfil.nome, cargo: perfil.cargo, status:perfil.status,
                    coberturaGeral:gerente || perfil.acessoGeral===true, setoresAtendidos, produtos,
                    simulador: gerente && (!remoto || loja.configuracoes?.modoDemonstracao === true) });
            }
            if (req.url === '/designar') {
                if (!gerente || dados.uid === uid) return responder(403,{erro:'Alteração não permitida.'});
                if (!Object.hasOwn(loja.usuarios,dados.uid) || !['gerente','repositor'].includes(dados.cargo)
                    || !['ativo','desativado'].includes(dados.status) || !Array.isArray(dados.setores)
                    || !dados.setores.every(s=>Object.hasOwn(loja.setores ?? {},s))
                    || (!dados.setores.length && !dados.acessoGeral))
                    return responder(400,{erro:'Funcionário, setor ou função inválidos.'});
                const pessoa = loja.usuarios[dados.uid];
                loja.auditoriaAdministrativa ??= {};
                loja.auditoriaAdministrativa[randomUUID()]={tipo:'atribuicao',autorUid:uid,funcionarioUid:dados.uid,horario:Date.now(),
                    antes:{cargo:pessoa.cargo??null,status:pessoa.status??null,setores:pessoa.setores??null},
                    depois:{cargo:dados.cargo,status:dados.status,setores:dados.setores}};
                Object.assign(pessoa,{cargo:dados.cargo,status:dados.status,setores:Object.fromEntries(dados.setores.map(s=>[s,true])),acessoGeral:dados.acessoGeral===true});
                const escrita = await banco('',{method:'PUT',headers:{'if-match':leitura.headers.get('etag')},body:JSON.stringify(loja)});
                if (escrita.status === 412) continue;
                await json(escrita);
                return responder(200,{confirmado:true});
            }
            if (req.url !== '/evento') return responder(404, { erro: 'Rota desconhecida.' });
            const { codigo, evento } = dados;
            if (!evento || typeof evento !== 'object') return responder(400, { erro:'Evento inválido.' });
            if (remoto && ['venda','entrada'].includes(evento?.tipo) && loja.configuracoes?.modoDemonstracao !== true)
                return responder(403, { erro:'Simulador indisponível nesta base.' });
            const produto = loja.operacao?.[codigo];
            if (!/^\d{1,40}$/.test(codigo) || !produto || !autorizado(produto) ||
                (!gerente && !['reposicao','conferencia','assumir','liberar','divergencia','configurar','remanejar','restaurar'].includes(evento.tipo)))
                return responder(403, { erro: 'Operação sem permissão.' });
            if (evento.tipo === 'designarTarefa') {
                if (typeof evento.responsavelUid !== 'string' ||
                    !Object.hasOwn(loja.usuarios, evento.responsavelUid) || evento.quantidade !== 0)
                    return responder(400, { erro:'Selecione um repositor ativo.' });
                const responsavel = loja.usuarios[evento.responsavelUid];
                const cobreSetor = p => responsavel.acessoGeral === true || responsavel.setores?.[p.setor] === true;
                const substituto = loja.operacao[produto.exposicoes?.[evento.exposicaoId]?.substituto];
                if (responsavel.cargo !== 'repositor' || responsavel.status !== 'ativo' ||
                    !cobreSetor(produto) || (substituto && !cobreSetor(substituto)))
                    return responder(400, { erro:'O repositor precisa estar ativo e autorizado para o setor.' });
            }
            const codigosAviso=['remanejar','restaurar'].includes(evento.tipo)?[codigo,evento.substituto]:[codigo];
            const antesAviso=new Map(codigosAviso.map(c=>[c,tarefaParaAviso(loja.operacao,c)]));
            if (['remanejar','restaurar'].includes(evento.tipo)) {
                movimentarEspaco(loja,codigo,evento,uid,Date.now(),autorizado);
            } else {
                if (produto.exposicoes.original.substituto && ['reposicao','conferencia','configurar'].includes(evento.tipo))
                    throw new Error('Restaure o espaço antes de alterar sua ocupação original.');
                loja.operacao[codigo] = aplicarEvento(produto, evento, uid, Date.now());
            }
            const escrita = await banco('', { method:'PUT', headers:{'if-match': leitura.headers.get('etag')}, body:JSON.stringify(loja) });
            if (escrita.status === 412) continue;
            await json(escrita);
            if (remoto) notificar(planejarAvisos(loja,antesAviso,codigosAviso,evento,Date.now()));
            return responder(200, { confirmado: true });
        }
        responder(409, { erro: 'Houve alterações simultâneas. Repita a solicitação.' });
    } catch (erro) {
        responder(400, { erro: erro.message });
    }
});
const porta = remoto ? Number(process.env.PORT ?? 8080) : 4173;
const interfaceRede = remoto ? process.env.REPOSICHECK_BIND ?? '0.0.0.0' : '127.0.0.1';
servidor.listen(porta, interfaceRede, () => {
    console.log(remoto ? 'Serviço remoto iniciado.' : 'ReposiCheck local em http://127.0.0.1:4173');
    atualizarSaudeDosAvisos();
});
