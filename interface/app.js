'use strict';
const $ = (id) => document.getElementById(id);
let dados = null;
let modelo = null;          // modelo do lote
let editando = null;        // modelo aberta na aba Modelos
let formAberto = '';        // evita que a atualização apague o que está sendo digitado
const marcados = new Set();
// Vídeos já gerados (com qualquer modelo) saem de "Para gerar" e ficam na sub-aba "Concluídos".
let subaba = 'gerar';
const concluido = (v) => v.status === 'concluido' || (v.status === 'novo' && v.feitos.length > 0 && !v.reativado);
const visiveis = () => dados.videos.filter((v) => !concluido(v));
const doConcluidos = () => dados.videos.filter(concluido);
const linhas = new Map();   // nome do vídeo -> elementos da linha

// Conversa com o programa (preload.cjs).
async function chamar(acao, corpo) {
  const r = await window.estudio.chamar(acao, corpo);
  if (r.erro) throw new Error(r.erro);
  return r.dados;
}

function avisar(texto) {
  $('aviso').textContent = texto || '';
  $('aviso').hidden = !texto;
}
let erroLocal = '';
function falhou(e) { erroLocal = e.message; avisar(e.message); }
const agir = (fn) => async (...a) => {
  erroLocal = '';
  try { await fn(...a); } catch (e) { falhou(e); }
};

function el(tag, props = {}, ...filhos) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...filhos);
  return n;
}
const urlFoto = (nome) => `midia/foto?modelo=${encodeURIComponent(nome)}&v=${versaoFoto}`;
let versaoFoto = 0;

const STATUS = {
  novo: ['Novo', ''], fila: ['Na fila', 'indo'], enviado: ['Enviado', 'indo'], concluido: ['Pronto', 'ok'],
  falhou: ['Falhou', 'ruim'], incerto: ['Sem confirmação', 'ruim'], enviando: ['Enviando', 'indo'],
  refazendo: ['A refazer', ''], 'aguardando vaga': ['Aguardando vaga', 'indo'],
};

// ---------- atualização ----------
let pedido = 0;
async function atualizar() {
  const meu = ++pedido;
  const novo = await chamar('estado', { modelo });
  if (meu !== pedido) return;
  dados = novo;
  modelo = novo.modelo;
  if (!editando || !novo.modelos.some((m) => m.nome === editando)) editando = modelo;
  if (!erroLocal) avisar(novo.aviso);
  const { creditos, erro } = novo.conta;
  $('conta').textContent = creditos === null ? `Higgsfield: ${erro}` : `Saldo: ${creditos} créditos`;
  $('conta').className = `conta ${creditos === null && erro !== 'consultando...' ? 'ruim' : ''}`;
  desenharLote();
  desenharModelos();
  desenharAjustes();
  desenharConta();
}

function desenharLote() {
  const sel = $('modelo');
  const nomes = dados.modelos.map((m) => m.nome);
  if ([...sel.options].map((o) => o.value).join('|') !== nomes.join('|')) sel.replaceChildren(...nomes.map((n) => el('option', { value: n, textContent: n })));
  if (modelo) sel.value = modelo;
  const m = dados.modelos.find((x) => x.nome === modelo);
  const img = $('modelo-foto');
  img.hidden = !m?.foto;
  if (m?.foto && img.getAttribute('src') !== urlFoto(m.nome)) img.src = urlFoto(m.nome);
  $('modelo-info').textContent = !m ? 'Cadastre uma modelo na aba Modelos.'
    : !m.foto ? 'Falta a foto desta modelo.' : m.descricao ? 'Foto e descrição prontas.' : 'Sem descrição: só a foto será usada.';

  const lista = visiveis();
  for (const [nome, linha] of linhas) {
    if (!lista.some((v) => v.nome === nome)) { linha.tr.remove(); linhas.delete(nome); marcados.delete(nome); }
  }
  lista.forEach((v) => {
    const linha = linhas.get(v.nome) || criarLinha(v);
    linha.caixa.checked = marcados.has(v.nome);
    linha.duracao.textContent = v.erro ? '—' : v.corte ? `${v.duracao}s (cortado de ${v.total.toFixed(1)}s)` : `${v.duracao}s`;
    linha.duracao.title = v.erro || '';
    for (const [campo, valor] of [[linha.inicio, v.inicio ? String(v.inicio) : ''], [linha.alvo, v.alvo || '']]) {
      if (document.activeElement !== campo && !campo.dataset.mudado) campo.value = valor;
    }
    const [rotulo, classe] = STATUS[v.status] || [v.status, ''];
    linha.etiqueta.textContent = rotulo;
    linha.etiqueta.className = `etiqueta ${classe}`;
    linha.detalhe.textContent = v.erro || v.mensagem || '';
    linha.ver.hidden = !v.arquivo;
    linha.ver.dataset.arquivo = v.arquivo || '';
    linha.refazer.hidden = !['concluido', 'incerto', 'enviando'].includes(v.status);
    linha.limpar.hidden = !['concluido', 'falhou', 'incerto', 'enviando', 'refazendo'].includes(v.status);
    linha.limpar.textContent = v.arquivo ? 'Excluir resultado' : 'Limpar status';
    linha.buscar.hidden = v.status !== 'enviado';
    linha.remover.disabled = v.status === 'fila';
  });
  // Mantém a ordem da lista (linhas que voltaram a aparecer entram no lugar certo), sem mexer se já está certa.
  const atual = [...$('linhas').children];
  const certa = lista.map((v) => linhas.get(v.nome).tr);
  if (atual.length !== certa.length || atual.some((tr, i) => tr !== certa[i])) $('linhas').append(...certa);
  const feitos = doConcluidos();
  $('sub-gerar').textContent = `Para gerar (${lista.length})`;
  $('sub-concluidos').textContent = `Concluídos (${feitos.length})`;
  $('vazio').hidden = subaba !== 'gerar' || lista.length > 0;
  $('vazio').textContent = dados.videos.length === 0 ? 'Adicione vídeos para começar.'
    : 'Todos os vídeos já foram gerados. Envie vídeos novos ou veja a sub-aba Concluídos.';
  desenharConcluidos(feitos);
  $('parar').hidden = dados.fila.total === 0;
  desenharResumo();
}

function trocarSubaba(nova) {
  subaba = nova;
  desenharLote();
}
$('sub-gerar').onclick = () => trocarSubaba('gerar');
$('sub-concluidos').onclick = () => trocarSubaba('concluidos');

let concluidosDesenhados = '';
function desenharConcluidos(feitos) {
  const naGerar = subaba === 'gerar';
  $('caixa-lote').hidden = !naGerar;
  $('caixa-concluidos').hidden = naGerar || feitos.length === 0;
  $('vazio-concluidos').hidden = naGerar || feitos.length > 0;
  for (const [id, ativa] of [['sub-gerar', naGerar], ['sub-concluidos', !naGerar]]) $(id).setAttribute('aria-selected', String(ativa));
  for (const id of ['resumo', 'verificar', 'gerar']) $(id).hidden = !naGerar;
  const chave = JSON.stringify([modelo, feitos.map((v) => [v.nome, v.status, v.duracao, v.feitos, v.reativado])]);
  if (chave === concluidosDesenhados) return;
  concluidosDesenhados = chave;
  $('linhas-concluidos').replaceChildren(...feitos.map((v) => {
    const nome = el('button', { className: 'botao secundario pequeno', textContent: v.nome, title: 'Assistir o original' });
    nome.onclick = () => assistir(`midia/video?arquivo=${encodeURIComponent(v.nome)}`);
    const resultados = v.feitos.map((f) => {
      const b = el('button', { className: 'botao pequeno', textContent: `Ver · ${f.modelo}`, title: `Assistir o resultado com ${f.modelo}` });
      b.onclick = () => assistir(`midia/saida?modelo=${encodeURIComponent(f.modelo)}&arquivo=${encodeURIComponent(f.arquivo)}`);
      return b;
    });
    const acoes = [];
    if (v.status === 'concluido') {
      const limpar = el('button', { className: 'botao secundario pequeno', textContent: 'Excluir resultado' });
      limpar.onclick = agir(async () => {
        const ok = await perguntar({ titulo: 'Excluir resultado', botao: 'Excluir', perigo: true, texto: `O resultado de "${v.nome}" com a modelo "${modelo}" vai para a pasta lixeira e o vídeo volta para "Para gerar".` });
        if (!ok) return;
        await chamar('excluir-resultado', { modelo, video: v.nome });
        await atualizar();
      });
      acoes.push(limpar);
    } else {
      const de_novo = el('button', { className: 'botao secundario pequeno', textContent: `Gerar com ${modelo}`, title: 'Volta para "Para gerar" com a modelo escolhida' });
      de_novo.onclick = agir(async () => {
        await chamar('reativar-video', { modelo, video: v.nome });
        marcados.add(v.nome);
        await atualizar();
        trocarSubaba('gerar');
      });
      acoes.push(de_novo);
    }
    const remover = el('button', { className: 'botao perigo pequeno', textContent: 'Excluir vídeo' });
    remover.onclick = agir(async () => {
      const ok = await perguntar({ titulo: 'Excluir vídeo', botao: 'Excluir', perigo: true, texto: `"${v.nome}" e as anotações dele vão para a pasta lixeira. Os resultados já gerados continuam nas pastas das modelos.` });
      if (!ok) return;
      await chamar('remover-video', { video: v.nome });
      await atualizar();
    });
    acoes.push(remover);
    return el('tr', {}, el('td', { className: 'nome' }, nome), el('td', {}, v.erro ? '—' : `${v.duracao}s`),
      el('td', {}, el('div', { className: 'acoes' }, ...resultados)), el('td', {}, el('div', { className: 'acoes' }, ...acoes)));
  }));
}

function selecionaveis() {
  return dados.videos.filter((v) => marcados.has(v.nome) && !v.erro && !['fila', 'enviado', 'concluido', 'incerto', 'enviando'].includes(v.status)).map((v) => v.nome);
}
function desenharResumo() {
  const n = selecionaveis().length;
  const fila = dados.fila.total ? ` · Na fila geral: ${dados.fila.total} (${dados.fila.ativos} gerando)` : '';
  $('resumo').textContent = (n ? `${n} vídeo(s) para gerar` : 'Nenhum vídeo selecionado para gerar') + fila;
  $('gerar').disabled = !n || !dados.modelos.find((m) => m.nome === modelo)?.foto;
  const lista = visiveis();
  $('verificar').disabled = !modelo || lista.length === 0;
  $('verificar').textContent = marcados.size ? 'Verificar selecionados' : 'Verificar lote';
  $('todos').checked = lista.length > 0 && lista.every((v) => marcados.has(v.nome));
}

function criarLinha(v) {
  const caixa = el('input', { type: 'checkbox', ariaLabel: `Selecionar ${v.nome}` });
  const nome = el('button', { className: 'botao secundario pequeno', textContent: v.nome, title: 'Assistir o original' });
  const renomear = el('button', { className: 'botao secundario pequeno', textContent: '✎', title: 'Renomear o vídeo', ariaLabel: `Renomear ${v.nome}` });
  const duracao = el('td');
  const inicio = el('input', { type: 'text', className: 'inicio', placeholder: '0', ariaLabel: `Início de ${v.nome}` });
  const alvo = el('input', { type: 'text', className: 'alvo', placeholder: 'a pessoa principal', ariaLabel: `Quem trocar em ${v.nome}` });
  const etiqueta = el('span', { className: 'etiqueta' });
  const detalhe = el('div', { className: 'apagado' });
  const ver = el('button', { className: 'botao pequeno', textContent: 'Ver resultado' });
  const buscar = el('button', { className: 'botao secundario pequeno', textContent: 'Buscar resultado' });
  const refazer = el('button', { className: 'botao secundario pequeno', textContent: 'Refazer' });
  const limpar = el('button', { className: 'botao secundario pequeno', textContent: 'Excluir resultado' });
  const remover = el('button', { className: 'botao perigo pequeno', textContent: 'Excluir vídeo' });
  const tr = el('tr', {},
    el('td', {}, caixa), el('td', { className: 'nome' }, el('div', { className: 'linha' }, nome, renomear)), duracao, el('td', {}, inicio), el('td', {}, alvo),
    el('td', {}, etiqueta, detalhe), el('td', {}, el('div', { className: 'acoes' }, ver, buscar, refazer, limpar, remover)));
  $('linhas').append(tr);

  caixa.onchange = () => { caixa.checked ? marcados.add(v.nome) : marcados.delete(v.nome); desenharResumo(); };
  nome.onclick = () => assistir(`midia/video?arquivo=${encodeURIComponent(v.nome)}`);
  ver.onclick = () => assistir(`midia/saida?modelo=${encodeURIComponent(modelo)}&arquivo=${encodeURIComponent(ver.dataset.arquivo)}`);
  const salvar = agir(async () => {
    await chamar('salvar-video', { video: v.nome, alvo: alvo.value, inicio: inicio.value });
    delete alvo.dataset.mudado;
    delete inicio.dataset.mudado;
    await atualizar();
  });
  for (const campo of [inicio, alvo]) {
    campo.oninput = () => { campo.dataset.mudado = '1'; };
    campo.onchange = salvar;
  }
  buscar.onclick = agir(async () => { await chamar('gerar', { modelo, videos: [v.nome] }); await atualizar(); });
  refazer.onclick = agir(() => pedirConfirmacao([v.nome], true));
  renomear.onclick = agir(async () => {
    const novo = await perguntar({ titulo: 'Renomear vídeo', texto: `Novo nome para "${v.nome}" (sem a extensão).`, campo: 'Nome do vídeo', valor: v.nome.replace(/\.[^.]+$/, ''), botao: 'Renomear' });
    if (novo === null) return;
    const r = await chamar('renomear-video', { video: v.nome, novo });
    if (marcados.delete(v.nome)) marcados.add(r.nome);
    await atualizar();
  });
  limpar.onclick = agir(async () => {
    const pronto = limpar.textContent === 'Excluir resultado'; // o estado atual, não o da criação da linha
    const ok = await perguntar({
      titulo: pronto ? 'Excluir resultado' : 'Limpar status', botao: pronto ? 'Excluir' : 'Limpar', perigo: Boolean(pronto),
      texto: pronto ? `O resultado de "${v.nome}" com a modelo "${modelo}" vai para a pasta lixeira e o vídeo volta a ficar disponível para gerar.`
        : `O status de "${v.nome}" com a modelo "${modelo}" será apagado e o vídeo volta a ficar disponível para gerar. Se o envio ficou sem confirmação, confira antes o histórico no Higgsfield.`,
    });
    if (!ok) return;
    await chamar('excluir-resultado', { modelo, video: v.nome });
    await atualizar();
  });
  remover.onclick = agir(async () => {
    const ok = await perguntar({
      titulo: 'Excluir vídeo', botao: 'Excluir', perigo: true,
      texto: `"${v.nome}" e as anotações dele (início e quem trocar) vão para a pasta lixeira. Os resultados já gerados continuam nas pastas das modelos.`,
    });
    if (!ok) return;
    await chamar('remover-video', { video: v.nome });
    await atualizar();
  });

  const linha = { tr, caixa, duracao, inicio, alvo, etiqueta, detalhe, ver, buscar, refazer, limpar, remover };
  linhas.set(v.nome, linha);
  return linha;
}

// Caixa de pergunta própria (o Electron não tem prompt()). Devolve o texto, true ou null se cancelar.
function perguntar({ titulo, texto, campo, valor = '', botao = 'OK', perigo = false }) {
  return new Promise((resolver) => {
    const caixa = $('pergunta');
    const entrada = $('pergunta-campo');
    const ok = $('pergunta-ok');
    $('pergunta-titulo').textContent = titulo;
    $('pergunta-texto').textContent = texto;
    entrada.hidden = !campo;
    entrada.value = valor;
    entrada.placeholder = campo || '';
    ok.textContent = botao;
    ok.className = `botao${perigo ? ' perigo' : ''}`;
    let resposta = null;
    ok.onclick = () => { resposta = campo ? entrada.value : true; caixa.close(); };
    $('pergunta-cancelar').onclick = () => caixa.close();
    entrada.onkeydown = (e) => { if (e.key === 'Enter') ok.click(); };
    caixa.onclose = () => resolver(resposta);
    caixa.showModal();
    if (campo) { entrada.focus(); entrada.select(); }
  });
}

function assistir(url) {
  $('player').src = url;
  $('assistir').showModal();
}
$('assistir').addEventListener('close', () => { $('player').pause(); $('player').removeAttribute('src'); });
$('fechar-player').onclick = () => $('assistir').close();

// ---------- gerar ----------
let aConfirmar = null;
async function pedirConfirmacao(videos, refazer = false) {
  const alvo = modelo;
  const { total, semPreco, saldo } = await chamar('estimar', { videos });
  aConfirmar = { modelo: alvo, videos, refazer };
  $('confirmar-texto').textContent = `${videos.length} vídeo(s) com a modelo "${alvo}", em ${dados.config.resolucao}. `
    + `Custo estimado: ${total} créditos${semPreco ? ` (+${semPreco} sem estimativa)` : ''}. `
    + `Saldo: ${saldo ?? 'não consegui consultar'}.`
    + (refazer ? ' Isto é um novo envio e cobra de novo; se o anterior ficou sem confirmação, confira antes no histórico do Higgsfield.' : '');
  $('confirmar').showModal();
}
$('gerar').onclick = agir(() => pedirConfirmacao(selecionaveis()));
$('cancelar').onclick = () => $('confirmar').close();
$('confirmar-gerar').onclick = agir(async () => {
  $('confirmar').close();
  await chamar('gerar', aConfirmar);
  aConfirmar.videos.forEach((v) => marcados.delete(v));
  await atualizar();
});
// ---------- verificar lote ----------
const lista = (marca, classe, itens) => el('ul', {}, ...itens.map((t) => el('li', {}, el('span', { className: `marca ${classe}`, textContent: marca }), el('span', { textContent: t }))));
const secao = (titulo, ...filhos) => el('div', {}, el('h3', { textContent: titulo }), ...filhos);
let aVerificar = null;

let videosVerificados = [];
function cartaoDeVideo(i) {
  const cab = el('div', { className: 'cab-video' }, el('strong', { textContent: i.video }),
    el('span', { className: 'apagado', textContent: i.vai
      ? [i.duracao ? `${i.duracao}s` : '', i.custo === null ? 'custo ?' : `${i.custo} créditos`, i.corte ? (i.inicio > 0 ? `corte a partir de ${i.inicio}s` : `cortado em ${i.duracao}s (tem ${i.total.toFixed(1)}s)`) : ''].filter(Boolean).join(' · ')
      : `não vai gerar: ${i.motivo}` }));
  if (!i.vai) { cab.lastChild.className = i.problema ? 'erro-texto' : 'apagado'; return el('div', { className: 'video-card' }, cab); }
  const alvo = el('input', { type: 'text', className: 'alvo', value: i.alvo, placeholder: 'a pessoa principal', ariaLabel: `Quem trocar em ${i.video}` });
  alvo.onchange = agir(async () => {
    await chamar('salvar-video', { video: i.video, alvo: alvo.value, inicio: i.inicio || '' });
    await rodarVerificacao(false);
    await atualizar();
  });
  return el('div', { className: 'video-card' }, cab,
    i.amostra ? el('img', { className: 'amostra', src: `midia/amostra?arquivo=${encodeURIComponent(i.amostra)}`, alt: `Quadros de ${i.video}` }) : el('p', { className: 'apagado', textContent: 'Sem quadros para conferir.' }),
    el('label', {}, 'Quem trocar (pode escrever em português; vazio = a pessoa principal)', alvo),
    ...(i.prompt ? [el('details', {}, el('summary', { textContent: 'Ver o prompt deste vídeo' }), el('pre', { textContent: i.prompt }))] : []));
}

async function rodarVerificacao(novo) {
  if (novo) {
    // Sem seleção, confere todos os vídeos da lista.
    const marcadosAgora = visiveis().filter((v) => marcados.has(v.nome)).map((v) => v.nome);
    videosVerificados = marcadosAgora.length ? marcadosAgora : visiveis().map((v) => v.nome);
    $('verificacao-corpo').replaceChildren(el('p', { className: 'apagado', textContent: 'Conferindo (consulta o saldo e os preços e tira quadros de cada vídeo, pode levar alguns segundos)...' }));
    $('verificacao-gerar').disabled = true;
    $('verificacao').showModal();
  }
  const topo = $('verificacao').scrollTop;
  const r = await chamar('verificar', { modelo, videos: videosVerificados });
  aVerificar = { modelo: r.modelo.nome, videos: r.aGerar };
  const m = r.modelo;
  const feitos = r.itens.filter((i) => i.vai);
  $('verificacao-corpo').replaceChildren(
    el('div', { className: `veredito ${r.ok ? 'ok' : 'ruim'}`, textContent: r.ok
      ? `Pronto para gerar: ${feitos.length} vídeo(s), cerca de ${r.total} créditos de ${r.saldo} disponíveis.`
      : r.problemas.length ? 'Há problemas a resolver antes de gerar.' : 'Nada para gerar com esta seleção.' }),
    ...(r.problemas.length ? [secao('Problemas', lista('✕', 'ruim', [...new Set(r.problemas)]))] : []),
    ...(r.avisos.length ? [secao('Atenção', lista('!', 'atencao', r.avisos))] : []),
    secao('Modelo e ambiente', lista('✓', 'ok', [
      `Modelo "${m.nome}": ${m.foto ? 'foto ok' : 'sem foto'}${m.descricao ? ', descrição ok' : ', sem descrição'}`,
      `Tatuagem: ${m.tatuagem ? 'marcada (mantém as tatuagens da foto)' : 'não marcada'}${m.promptProprio ? ' · usa prompt próprio' : ' · usa o prompt padrão'}`,
      `Configuração: ${r.config.modeloVideo}, ${r.config.resolucao}, áudio ${r.config.audio ? 'ligado' : 'desligado'}`,
      `Higgsfield: ${r.ferramentas.cli ? 'CLI instalado' : 'CLI ausente'} · ffmpeg ${r.ferramentas.ffmpeg && r.ferramentas.ffprobe ? 'ok' : 'ausente'} · saldo ${r.saldo ?? 'indisponível'}`,
    ])),
    secao(`Revisão dos vídeos (${r.itens.length})`,
      el('p', { className: 'apagado', textContent: 'Confira os quadros de cada vídeo. Se aparecer mais de uma pessoa, escreva em "Quem trocar" qual delas deve ser substituída, por exemplo: o homem de cabelo escuro curto, não a mulher de cabelo azul. Pode escrever em português, mas o modelo de vídeo entende melhor em inglês. A alteração é salva na hora e vale só para esse vídeo.' }),
      ...r.itens.map(cartaoDeVideo)));
  $('verificacao-gerar').disabled = !r.ok;
  $('verificacao').scrollTop = topo;
}
$('verificar').onclick = agir(() => rodarVerificacao(true));

$('verificacao-fechar').onclick = () => $('verificacao').close();
$('verificacao-gerar').onclick = agir(async () => {
  $('verificacao').close();
  if (aVerificar?.modelo === modelo) await pedirConfirmacao(aVerificar.videos);
});

// ---------- status do lote ----------
let situacaoTimer = null;
async function desenharSituacao() {
  const s = await chamar('status-lote', {});
  const soma = (k) => s.modelos.reduce((t, m) => t + m.contagem[k], 0);
  const total = s.modelos.reduce((t, m) => t + m.total, 0) || 1;
  const cores = { pronto: 'var(--success)', andamento: 'var(--accent)', problema: 'var(--danger)' };
  const numero = (valor, rotulo) => el('div', { className: 'numero' }, el('b', { textContent: String(valor) }), el('span', { textContent: rotulo }));
  const atividade = s.modelos.flatMap((m) => m.atividade.map((a) => ({ ...a, modelo: m.nome })));
  $('situacao-corpo').replaceChildren(
    el('div', { className: 'cartoes' }, numero(soma('novo'), 'a gerar'), numero(soma('andamento'), 'em andamento'), numero(soma('pronto'), 'prontos'), numero(soma('problema'), 'com problema')),
    el('div', { className: 'barra-progresso' }, ...['pronto', 'andamento', 'problema'].map((k) => el('i', { style: `width:${(soma(k) / total) * 100}%;background:${cores[k]}` }))),
    el('p', { className: 'apagado', textContent: [
      s.fila.total ? `Fila: ${s.fila.total} (${s.fila.ativos} gerando agora, até ${s.fila.simultaneos} ao mesmo tempo). Previsão de cerca de ${s.previsaoMinutos} min, só como referência.` : 'Fila vazia.',
      s.conta.creditos !== null ? `Saldo: ${s.conta.creditos} créditos.` : '',
    ].filter(Boolean).join(' ') }),
    ...(s.aviso ? [el('div', { className: 'veredito ruim', textContent: s.aviso })] : []),
    secao('Por modelo', el('table', {},
      el('thead', {}, el('tr', {}, ...['Modelo', 'A gerar', 'Em andamento', 'Prontos', 'Problema'].map((t) => el('th', { textContent: t })))),
      el('tbody', {}, ...(s.modelos.length ? s.modelos : [{ nome: 'Nenhuma modelo cadastrada', contagem: {} }]).map((m) => el('tr', {},
        el('td', { textContent: m.nome }), ...['novo', 'andamento', 'pronto', 'problema'].map((k) => el('td', { textContent: String(m.contagem[k] ?? '') }))))))),
    ...(atividade.length ? [secao('Em andamento e com problema', el('ul', {}, ...atividade.map((a) => {
      const [rotulo, classe] = STATUS[a.status] || [a.status, ''];
      return el('li', {}, el('span', { className: `etiqueta ${classe}`, textContent: rotulo }), el('span', { textContent: `${a.modelo} · ${a.video}${a.mensagem ? ` — ${a.mensagem}` : ''}` }));
    })))] : []));
}
$('status-lote').onclick = agir(async () => {
  $('situacao-corpo').replaceChildren();
  await desenharSituacao();
  $('situacao').showModal();
  situacaoTimer = setInterval(() => desenharSituacao().catch(falhou), 3000);
});
$('situacao').addEventListener('close', () => clearInterval(situacaoTimer));
$('situacao-fechar').onclick = () => $('situacao').close();

$('parar').onclick = agir(async () => { await chamar('parar', {}); await atualizar(); });
$('pasta').onclick = agir(async () => { await chamar('abrir-pasta', { modelo }); });
$('todos').onchange = () => {
  visiveis().forEach((v) => ($('todos').checked ? marcados.add(v.nome) : marcados.delete(v.nome)));
  desenharLote();
};
$('modelo').onchange = agir(async () => { modelo = $('modelo').value; marcados.clear(); await atualizar(); });

// ---------- envio de arquivos ----------
function areaDeSoltar(area, entrada, receber) {
  const usar = agir(async (lista) => { if (lista.length) await receber([...lista]); entrada.value = ''; });
  entrada.onchange = () => usar(entrada.files);
  area.ondragover = (e) => { e.preventDefault(); area.classList.add('sobre'); };
  area.ondragleave = () => area.classList.remove('sobre');
  area.ondrop = (e) => { e.preventDefault(); area.classList.remove('sobre'); usar(e.dataTransfer.files); };
}
for (const tipo of ['dragover', 'drop']) window.addEventListener(tipo, (e) => e.preventDefault());

areaDeSoltar($('soltar-videos'), $('arquivos-videos'), async (arquivos) => {
  let feitos = 0;
  try {
    for (const f of arquivos) {
      $('envio-videos').textContent = `Copiando ${f.name} (${++feitos}/${arquivos.length})...`;
      const { nome } = await chamar('importar-video', { caminho: window.estudio.caminho(f) });
      marcados.add(nome);
    }
  } finally {
    $('envio-videos').textContent = '';
    await atualizar();
  }
});
areaDeSoltar($('soltar-foto'), $('arquivo-foto'), async ([f]) => {
  await chamar('importar-foto', { nome: editando, caminho: window.estudio.caminho(f) });
  versaoFoto++;
  await atualizar();
});

// ---------- modelos ----------
let listaDesenhada = '';
function desenharModelos() {
  const chave = JSON.stringify([editando, versaoFoto, dados.modelos.map((m) => [m.nome, m.foto])]);
  if (chave !== listaDesenhada) {
    listaDesenhada = chave;
    $('lista-modelos').replaceChildren(...dados.modelos.map((m) => {
      const b = el('button', { className: 'item', ariaCurrent: String(m.nome === editando) },
        m.foto ? el('img', { src: urlFoto(m.nome), alt: '' }) : el('span', { className: 'sem' }), el('span', { textContent: m.nome }));
      b.onclick = () => { editando = m.nome; desenharModelos(); };
      return b;
    }));
  }
  const m = dados.modelos.find((x) => x.nome === editando);
  $('editor').hidden = !m;
  if (!m) return;
  $('editor-titulo').textContent = m.nome;
  const img = $('editor-foto');
  img.hidden = !m.foto;
  if (m.foto && img.getAttribute('src') !== urlFoto(m.nome)) img.src = urlFoto(m.nome);
  if (formAberto !== m.nome) {
    formAberto = m.nome;
    $('descricao').value = m.descricao;
    $('prompt-modelo').value = m.prompt;
    $('tatuagem').checked = m.tatuagem;
  }
}
$('criar').onclick = agir(async () => {
  const { nome } = await chamar('criar-modelo', { nome: $('novo-nome').value });
  $('novo-nome').value = '';
  editando = nome;
  await atualizar();
});
$('renomear-modelo').onclick = agir(async () => {
  const novo = await perguntar({ titulo: 'Renomear modelo', texto: `Novo nome para "${editando}". Os resultados já gerados acompanham o novo nome.`, campo: 'Nome da modelo', valor: editando, botao: 'Renomear' });
  if (novo === null) return;
  const r = await chamar('renomear-modelo', { nome: editando, novo });
  if (modelo === editando) modelo = r.nome;
  editando = r.nome;
  formAberto = '';
  await atualizar();
});
$('excluir-modelo').onclick = agir(async () => {
  const ok = await perguntar({
    titulo: 'Excluir modelo', botao: 'Excluir', perigo: true,
    texto: `A foto, a descrição e os resultados de "${editando}" vão para a pasta lixeira. Os vídeos originais não são apagados.`,
  });
  if (!ok) return;
  await chamar('excluir-modelo', { nome: editando });
  if (modelo === editando) { modelo = null; marcados.clear(); }
  editando = null;
  formAberto = '';
  await atualizar();
});
$('copiar-padrao').onclick = () => { $('prompt-modelo').value = dados.promptPadrao; };
$('salvar-modelo').onclick = agir(async () => {
  await chamar('salvar-modelo', { nome: editando, descricao: $('descricao').value, prompt: $('prompt-modelo').value, tatuagem: $('tatuagem').checked });
  await atualizar();
  salvo($('salvar-modelo'));
});

// ---------- ajustes ----------
let ajustesAbertos = false;
function desenharAjustes() {
  if (ajustesAbertos) return;
  ajustesAbertos = true;
  $('resolucao').value = dados.config.resolucao;
  $('simultaneos').value = String(dados.config.simultaneos);
  $('audio').checked = dados.config.audio;
  $('prompt-padrao').value = dados.promptPadrao;
}
function desenharConta() {
  const c = dados.conta;
  const consultando = c.erro === 'consultando...';
  const conectada = c.creditos !== null;
  const escolher = c.workspaces.length > 0;
  const livre = !c.trocando && !consultando;
  $('conta-situacao').textContent = c.trocando === 'saindo' ? 'Desconectando...'
    : c.trocando === 'entrando' ? 'Esperando o login no navegador...'
      : c.trocando === 'preparando' ? 'Preparando a conta...'
        : consultando ? 'Consultando a conta...'
          : escolher ? 'Conta conectada. Escolha o workspace que vai pagar as gerações.'
            : conectada ? c.email || 'Conta conectada'
              : c.desconectada ? 'Nenhuma conta conectada.' : 'Não consegui consultar a conta.';
  $('conta-detalhe').textContent = c.trocando === 'entrando' ? 'Entre com a conta que quer usar. Se o navegador entrar direto na conta antiga, saia dela em higgsfield.ai, cancele aqui e tente de novo.'
    : !livre || escolher ? ''
      : conectada ? [c.plano && `Plano ${c.plano}`, `${c.creditos} créditos`].filter(Boolean).join(' · ')
        : c.desconectada ? 'O login abre no seu navegador.' : c.erro;
  $('conta-erro').textContent = c.erroConta;
  $('conta-erro').hidden = !c.erroConta;
  const sel = $('conta-workspace');
  if ([...sel.options].map((o) => o.value).join('|') !== c.workspaces.map((w) => w.id).join('|')) {
    sel.replaceChildren(...c.workspaces.map((w) => el('option', { value: w.id, textContent: `${w.nome}${w.plano ? ` · ${w.plano}` : ''} · ${w.creditos ?? '?'} créditos` })));
  }
  sel.hidden = $('usar-workspace').hidden = !livre || !escolher;
  $('conectar-conta').hidden = !livre || conectada || escolher;
  $('cancelar-login').hidden = c.trocando !== 'entrando';
  $('desconectar-conta').hidden = !livre || c.desconectada;
}
$('desconectar-conta').onclick = agir(async () => {
  const { email, aBuscar } = dados.conta;
  const ok = await perguntar({
    titulo: 'Desconectar conta', botao: 'Desconectar', perigo: true,
    texto: `${email || 'A conta atual'} será desconectada deste computador, também para o comando higgsfield no terminal. Modelos, vídeos e resultados continuam aqui.`
      + (aBuscar ? ` Atenção: há ${aBuscar} envio(s) ainda sem resultado baixado, que só podem ser buscados com esta conta.` : ''),
  });
  if (!ok) return;
  try { await chamar('desconectar-conta', {}); } finally { await atualizar(); }
});
$('conectar-conta').onclick = agir(async () => { await chamar('conectar-conta', {}); await atualizar(); });
$('cancelar-login').onclick = agir(async () => { await chamar('cancelar-login', {}); await atualizar(); });
$('usar-workspace').onclick = agir(async () => {
  try { await chamar('escolher-workspace', { id: $('conta-workspace').value }); } finally { await atualizar(); }
});
function salvo(botao) {
  const texto = botao.textContent;
  botao.textContent = 'Salvo ✓';
  botao.disabled = true;
  setTimeout(() => { botao.textContent = texto; botao.disabled = false; }, 1500);
}
$('salvar-config').onclick = agir(async () => {
  await chamar('config', { resolucao: $('resolucao').value, simultaneos: Number($('simultaneos').value), audio: $('audio').checked });
  await atualizar();
  salvo($('salvar-config'));
});
$('salvar-padrao').onclick = agir(async () => {
  await chamar('prompt-padrao', { texto: $('prompt-padrao').value });
  await atualizar();
  salvo($('salvar-padrao'));
});

for (const aba of document.querySelectorAll('.aba')) {
  aba.onclick = () => {
    for (const outra of document.querySelectorAll('.aba')) {
      outra.toggleAttribute('aria-current', outra === aba);
      if (outra === aba) outra.setAttribute('aria-current', 'page');
      $(`tela-${outra.dataset.aba}`).hidden = outra !== aba;
    }
  };
}

atualizar().catch(falhou);
setInterval(() => atualizar().catch(falhou), 3000);
