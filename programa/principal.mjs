// Estúdio de Lotes: programa de computador (Electron). Não abre porta de rede nem navegador.
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, dirname, extname, join, parse } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { PROVEDORES, analisarAmostra, estadoIa, removerChaveIa, salvarIa, testarIa, traduzir } from './ia.mjs';
import {
  IMAGENS, PASTA, RAIZ, VIDEOS, amostras, anotar, estimar, ferramentas, fotoDe, gravar, gravarTraducao, pareceIngles, ler, lerConfig, lerRegistro,
  listarModelos, listarVideos, marcarTatuagem, montarPrompt, planejar, processar, saldo, salvarConfig, salvarRegistro, travar,
} from '../nucleo.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const TELA = join(AQUI, '..', 'interface');
const ICONE = join(AQUI, 'icone.ico');
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};

// No Mac, programas abertos pelo Finder não herdam o PATH do terminal (Homebrew, nvm...).
// Pega o PATH do shell do usuário para achar o ffmpeg e o npm.
if (process.platform === 'darwin') {
  let caminho = process.env.PATH || '';
  try {
    const saida = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'echo "__PATH__$PATH"'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] });
    caminho = saida.split('__PATH__').pop().split('\n')[0].trim() || caminho;
  } catch { /* usa o PATH atual mais os comuns abaixo */ }
  process.env.PATH = [...new Set([...caminho.split(':'), '/opt/homebrew/bin', '/usr/local/bin'])].filter(Boolean).join(':');
}

// ---------- saldo ----------
let conta = { creditos: null, erro: 'consultando...' };
const atualizarConta = async () => { conta = await saldo(); };

// ---------- fila ----------
const fila = []; // { modelo, video, refazer, ativo, mensagem, naoAntes }
let aviso = '';
let falhasSeguidas = 0;
const naFila = (modelo, video) => fila.find((i) => i.modelo === modelo && i.video === video);

function pausar(motivo) {
  aviso = motivo;
  for (let i = fila.length - 1; i >= 0; i--) if (!fila[i].ativo) fila.splice(i, 1);
}

function andar() {
  const limite = lerConfig().simultaneos;
  for (const item of fila) {
    if (fila.filter((i) => i.ativo).length >= limite) break;
    if (item.ativo || (item.naoAntes || 0) > Date.now()) continue;
    item.ativo = true;
    executar(item);
  }
}

async function executar(item) {
  let r;
  try {
    // Refazer apaga a marca de concluído só na hora de enviar; o resultado antigo fica na pasta.
    if (item.refazer) anotar(item.modelo, item.video, { status: 'refazendo', jobId: null });
    item.refazer = false;
    r = await processar(item.modelo, item.video, (m) => { item.mensagem = m; });
  } catch (e) {
    r = { resultado: 'pausar', mensagem: e.message };
  }
  if (r.resultado === 'esperar') {
    Object.assign(item, { ativo: false, naoAntes: Date.now() + 60000, mensagem: 'aguardando vaga no Higgsfield' });
  } else {
    fila.splice(fila.indexOf(item), 1);
    if (r.resultado === 'falhou') {
      aviso = `${item.video}: ${r.mensagem}`;
      if (++falhasSeguidas >= 3) pausar('3 falhas seguidas. A fila foi pausada.');
    } else if (r.resultado === 'concluido') falhasSeguidas = 0;
    else if (r.resultado === 'pausar') pausar(`${item.video}: ${r.mensagem}`);
    else aviso = `${item.video}: ${r.mensagem}. Use "Buscar resultado".`;
    atualizarConta();
  }
  andar();
}

// ---------- validação ----------
function modeloValido(nome) {
  if (typeof nome !== 'string' || !listarModelos().some((m) => m.nome === nome)) throw new Error('Modelo não encontrada.');
  return nome;
}
function videoValido(nome) {
  if (!listarVideos().includes(nome)) throw new Error('Vídeo não encontrado.');
  return nome;
}
function nomeArquivo(caminho, extensoes) {
  const limpo = basename(String(caminho || '')).replace(/[^\p{L}\p{N} ._()-]/gu, '_').trim();
  if (!limpo || limpo.startsWith('.') || !extensoes.includes(extname(limpo).toLowerCase())) throw new Error(`Use um arquivo ${extensoes.join(', ')}.`);
  return limpo;
}
// Nomes de vídeo já em uso: arquivos atuais e qualquer vídeo que já tenha histórico em algum registro.
function nomesUsados() {
  const usados = new Set(listarVideos().map((v) => parse(v).name.toLowerCase()));
  for (const m of listarModelos()) for (const v of Object.keys(lerRegistro(m.nome))) usados.add(parse(v).name.toLowerCase());
  return usados;
}
const nomeModeloValido = (nome) => {
  const limpo = String(nome || '').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,40}$/u.test(limpo)) throw new Error('Use um nome com letras, números, espaço, - ou _ (até 41).');
  return limpo;
};
const naFilaDe = (campo, valor) => fila.some((i) => i[campo] === valor);
// Tudo que é excluído vai para lixeira/, de onde dá para recuperar.
function paraLixeira(origem, ...subpastas) {
  const pasta = join(PASTA.lixeira, ...subpastas);
  mkdirSync(pasta, { recursive: true });
  const destino = join(pasta, `${Date.now()}-${basename(origem)}`);
  renameSync(origem, destino);
  return destino;
}
// Nome novo para um vídeo enviado: não pode repetir arquivo nem um nome já usado em algum registro.
function nomeLivre(nome) {
  const { name, ext } = parse(nome);
  const usados = nomesUsados();
  let base = name;
  for (let n = 2; usados.has(base.toLowerCase()); n++) base = `${name}-${n}`;
  return base + ext.toLowerCase();
}

// Analisa os quadros dos vídeos com a IA configurada (se houver). Só preenche "Quem trocar"
// quando o campo está vazio e a IA viu mais de uma pessoa; o que o usuário escreveu nunca é trocado.
async function analisarComIa(itens, avisos) {
  const { provedor, modelo, temChave } = estadoIa();
  if (!provedor || !temChave) return { ativa: false, provedor, modelo };
  const resumo = { ativa: true, provedor: PROVEDORES[provedor].nome, modelo, analisados: 0, comVarias: 0, aplicados: 0, erro: '' };
  const fila = itens.filter((i) => i.amostra);
  async function trabalhador() {
    while (fila.length) {
      const item = fila.shift();
      try {
        const r = await analisarAmostra(item.amostra);
        resumo.analisados++;
        item.analise = { pessoas: r.pessoas, observacoes: r.observacoes, sugestao: r.alvo };
        if (r.pessoas >= 2) resumo.comVarias++;
        const arquivo = join(PASTA.videos, parse(item.video).name + '.txt');
        if (r.alvo && !item.alvo && !r.doCache) {
          gravar(arquivo, r.alvo);
          item.alvo = r.alvo;
          item.analise.aplicada = true;
          resumo.aplicados++;
        } else if (item.alvo && item.alvo === r.alvo) item.analise.aplicada = true;
      } catch (e) {
        resumo.erro ||= e.message;
        item.analise = { erro: e.message };
      }
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  if (resumo.erro) avisos.push(`Análise por IA: ${resumo.erro}.`);
  return resumo;
}

// "Quem trocar" pode ser escrito em português: com a IA ligada, a tradução fica guardada ao lado do vídeo
// e é ela que vai no prompt. Sem IA, o texto segue como foi escrito.
async function garantirTraducao(video) {
  const plano = await planejar(video);
  if (!plano.alvo || pareceIngles(plano.alvo) || plano.alvoPrompt !== plano.alvo) return { en: plano.alvoPrompt, traduzido: plano.alvoPrompt !== plano.alvo };
  const { provedor, temChave } = estadoIa();
  if (!provedor || !temChave) return { en: plano.alvo, semIa: true };
  try {
    const en = await traduzir(plano.alvo);
    gravarTraducao(video, plano.alvo, en);
    return { en, traduzido: true };
  } catch (e) {
    return { en: plano.alvo, erro: e.message };
  }
}

// ---------- ações da tela ----------
const acoes = {
  async estado({ modelo } = {}) {
    const modelos = listarModelos();
    const escolhida = modelos.find((m) => m.nome === modelo)?.nome || modelos[0]?.nome || null;
    const registro = escolhida ? lerRegistro(escolhida) : {};
    const videos = [];
    for (const video of listarVideos()) {
      const item = escolhida ? naFila(escolhida, video) : null;
      const r = registro[video];
      videos.push({
        nome: video,
        ...(await planejar(video)),
        status: item ? 'fila' : r?.status || 'novo',
        mensagem: item ? item.mensagem || (item.ativo ? 'preparando' : 'na fila') : r?.erro || '',
        arquivo: r?.arquivo && existsSync(r.arquivo) ? basename(r.arquivo) : null,
      });
    }
    return {
      modelos, modelo: escolhida, videos, aviso, conta,
      config: lerConfig(),
      promptPadrao: ler(join(RAIZ, 'prompt-padrao.txt')),
      fila: { total: fila.length, ativos: fila.filter((i) => i.ativo).length },
    };
  },
  async 'criar-modelo'({ nome }) {
    const limpo = nomeModeloValido(nome);
    if (listarModelos().some((m) => m.nome.toLowerCase() === limpo.toLowerCase())) throw new Error('Já existe uma modelo com esse nome.');
    mkdirSync(join(PASTA.modelos, limpo), { recursive: true });
    return { nome: limpo };
  },
  async 'renomear-modelo'({ nome, novo }) {
    modeloValido(nome);
    const limpo = nomeModeloValido(novo);
    if (naFilaDe('modelo', nome)) throw new Error('Essa modelo tem vídeos na fila. Espere terminar ou pare a fila.');
    const mesmo = limpo.toLowerCase() === nome.toLowerCase();
    if (!mesmo && listarModelos().some((m) => m.nome.toLowerCase() === limpo.toLowerCase())) throw new Error('Já existe uma modelo com esse nome.');
    if (limpo === nome) return { nome };
    renameSync(join(PASTA.modelos, nome), join(PASTA.modelos, limpo));
    if (existsSync(join(PASTA.saidas, nome))) {
      renameSync(join(PASTA.saidas, nome), join(PASTA.saidas, limpo));
      // O registro guarda o caminho de cada resultado; aponta para a pasta nova.
      const registro = lerRegistro(limpo);
      for (const r of Object.values(registro)) if (r.arquivo) r.arquivo = join(PASTA.saidas, limpo, basename(r.arquivo));
      salvarRegistro(limpo, registro);
    }
    return { nome: limpo };
  },
  async 'excluir-modelo'({ nome }) {
    modeloValido(nome);
    if (naFilaDe('modelo', nome)) throw new Error('Essa modelo tem vídeos na fila. Espere terminar ou pare a fila.');
    // Foto, descrição e resultados vão juntos para a mesma pasta da lixeira.
    const destino = join(PASTA.lixeira, 'modelos', `${Date.now()}-${nome}`);
    mkdirSync(destino, { recursive: true });
    renameSync(join(PASTA.modelos, nome), join(destino, 'modelo'));
    if (existsSync(join(PASTA.saidas, nome))) renameSync(join(PASTA.saidas, nome), join(destino, 'saidas'));
    return {};
  },
  async 'renomear-video'({ video, novo }) {
    videoValido(video);
    if (naFilaDe('video', video)) throw new Error('Esse vídeo está na fila.');
    const { name: antigo, ext } = parse(video);
    const base = String(novo || '').trim().replace(new RegExp(`${ext.replace('.', '\\.')}$`, 'i'), '');
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _()-]{0,80}$/u.test(base)) throw new Error('Use um nome com letras, números, espaço, - ou _ (sem ponto).');
    if (base === antigo) return { nome: video };
    const usados = nomesUsados();
    usados.delete(antigo.toLowerCase());
    if (usados.has(base.toLowerCase())) throw new Error('Esse nome já é de outro vídeo ou de um resultado anterior.');
    const novoNome = base + ext;
    for (const [de, para] of [[video, novoNome], [`${antigo}.txt`, `${base}.txt`], [`${antigo}.inicio.txt`, `${base}.inicio.txt`], [`${antigo}.en.json`, `${base}.en.json`]]) {
      if (existsSync(join(PASTA.videos, de))) renameSync(join(PASTA.videos, de), join(PASTA.videos, para));
    }
    // O histórico de cada modelo acompanha o novo nome.
    for (const m of listarModelos()) {
      const registro = lerRegistro(m.nome);
      if (!Object.hasOwn(registro, video)) continue;
      registro[novoNome] = registro[video];
      delete registro[video];
      salvarRegistro(m.nome, registro);
    }
    return { nome: novoNome };
  },
  async 'excluir-resultado'({ modelo, video }) {
    modeloValido(modelo);
    if (naFila(modelo, video)) throw new Error('Esse vídeo está na fila.');
    const registro = lerRegistro(modelo);
    const r = registro[video];
    if (!r) throw new Error('Esse vídeo não tem resultado.');
    if (r.status === 'enviado') throw new Error('Esse vídeo ainda está sendo gerado.');
    if (r.arquivo && existsSync(r.arquivo)) paraLixeira(r.arquivo, 'resultados', modelo);
    delete registro[video];
    salvarRegistro(modelo, registro);
    return {};
  },
  async 'salvar-modelo'({ nome, descricao, prompt, tatuagem }) {
    const pasta = join(PASTA.modelos, modeloValido(nome));
    gravar(join(pasta, 'descricao.txt'), String(descricao || '').trim());
    marcarTatuagem(nome, tatuagem);
    if (String(prompt || '').trim()) gravar(join(pasta, 'prompt.txt'), String(prompt).trim());
    else rmSync(join(pasta, 'prompt.txt'), { force: true });
    return {};
  },
  async 'importar-foto'({ nome, caminho }) {
    const pasta = join(PASTA.modelos, modeloValido(nome));
    const ext = extname(nomeArquivo(caminho, IMAGENS)).toLowerCase();
    const temporario = join(pasta, 'nova' + ext);
    await copyFile(caminho, temporario);
    // As fotos anteriores são guardadas, não apagadas.
    for (const antiga of [...IMAGENS.map((e) => 'foto' + e), ...IMAGENS.map((e) => 'recorte' + e)]) {
      if (existsSync(join(pasta, antiga))) {
        mkdirSync(join(pasta, 'antigas'), { recursive: true });
        renameSync(join(pasta, antiga), join(pasta, 'antigas', `${Date.now()}-${antiga}`));
      }
    }
    renameSync(temporario, join(pasta, 'foto' + ext));
    return {};
  },
  async 'importar-video'({ caminho }) {
    const nome = nomeLivre(nomeArquivo(caminho, VIDEOS));
    if (statSync(caminho).size > 500e6) throw new Error('Arquivo maior que 500 MB.');
    mkdirSync(PASTA.videos, { recursive: true });
    await copyFile(caminho, join(PASTA.videos, nome));
    return { nome };
  },
  async 'salvar-video'({ video, alvo, inicio }) {
    const base = join(PASTA.videos, parse(videoValido(video)).name);
    const segundo = String(inicio ?? '').trim().replace(',', '.');
    if (segundo && !(Number(segundo) >= 0)) throw new Error('O início precisa ser um número de segundos.');
    for (const [arquivo, texto] of [[base + '.txt', String(alvo || '').trim()], [base + '.inicio.txt', Number(segundo) > 0 ? segundo : '']]) {
      if (texto) gravar(arquivo, texto);
      else rmSync(arquivo, { force: true });
    }
    return {};
  },
  async 'remover-video'({ video }) {
    videoValido(video);
    if (naFilaDe('video', video)) throw new Error('Esse vídeo está na fila.');
    for (const arquivo of [video, parse(video).name + '.txt', parse(video).name + '.inicio.txt', parse(video).name + '.en.json']) {
      if (existsSync(join(PASTA.videos, arquivo))) paraLixeira(join(PASTA.videos, arquivo), 'videos');
    }
    return {};
  },
  async 'prompt-padrao'({ texto }) {
    if (!String(texto || '').trim()) throw new Error('O prompt padrão não pode ficar vazio.');
    gravar(join(RAIZ, 'prompt-padrao.txt'), String(texto).trim() + '\n');
    return {};
  },
  async config({ resolucao, simultaneos, audio }) {
    if (!['480p', '720p', '1080p'].includes(resolucao)) throw new Error('Resolução inválida.');
    const n = Number(simultaneos);
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error('Gerações ao mesmo tempo: de 1 a 4.');
    salvarConfig({ resolucao, simultaneos: n, audio: Boolean(audio) });
    andar();
    return {};
  },
  async estimar({ videos }) {
    let total = 0, semPreco = 0;
    for (const video of videos || []) {
      const plano = await planejar(videoValido(video));
      const v = plano.erro ? null : await estimar(plano.duracao);
      if (v === null) semPreco++;
      else total += v;
    }
    await atualizarConta();
    return { total, semPreco, saldo: conta.creditos };
  },
  // Confere tudo que a geração precisaria, sem enviar nada e sem gastar créditos.
  async verificar({ modelo, videos }) {
    modeloValido(modelo);
    const m = listarModelos().find((x) => x.nome === modelo);
    const [ferr] = await Promise.all([ferramentas(), atualizarConta()]);
    const registro = lerRegistro(modelo);
    const problemas = [];
    const avisos = [];
    if (!ferr.cli) problemas.push('O CLI da Higgsfield não está instalado neste computador.');
    else if (conta.creditos === null) problemas.push(`Não consegui consultar a conta da Higgsfield (${conta.erro}). Entre de novo com "higgsfield auth login".`);
    if (!ferr.ffmpeg || !ferr.ffprobe) problemas.push('O ffmpeg não foi encontrado. Ele é necessário para medir e cortar os vídeos.');
    if (!m.foto) problemas.push('Esta modelo está sem foto.');
    if (m.foto && !m.descricao) avisos.push('Esta modelo está sem descrição: só a foto será usada para definir a aparência.');

    const itens = [];
    let total = 0, semPreco = 0;
    for (const video of videos || []) {
      videoValido(video);
      const plano = await planejar(video);
      const status = naFila(modelo, video) ? 'fila' : registro[video]?.status || 'novo';
      const item = { video, status, alvo: plano.alvo || '', duracao: plano.duracao ?? null, total: plano.total, corte: Boolean(plano.corte), inicio: plano.inicio };
      if (plano.erro) Object.assign(item, { vai: false, problema: true, motivo: plano.erro });
      else if (['fila', 'enviado', 'enviando'].includes(status)) Object.assign(item, { vai: false, motivo: 'já está na fila ou sendo gerado' });
      else if (['concluido', 'incerto'].includes(status)) Object.assign(item, { vai: false, motivo: status === 'concluido' ? 'já tem resultado (use Refazer para gerar de novo)' : 'envio sem confirmação (confira no histórico do Higgsfield antes de refazer)' });
      else {
        item.vai = true;
        item.amostra = await amostras(video, plano);
        item.custo = await estimar(plano.duracao);
        if (item.custo === null) semPreco++;
        else total += item.custo;
        if (plano.corte) item.aviso = plano.inicio > 0 ? `será cortado a partir de ${plano.inicio}s` : `será cortado em ${plano.duracao}s (tem ${plano.total.toFixed(1)}s)`;
        item.avisoCorte = item.aviso;
        if (!item.amostra) avisos.push(`${video}: não consegui gerar os quadros de conferência.`);
      }
      if (item.problema) problemas.push(`${video}: ${item.motivo}`);
      itens.push(item);
    }
    const aGerar = itens.filter((i) => i.vai);
    const ia = await analisarComIa(aGerar, avisos);
    for (const item of aGerar) {
      const t = await garantirTraducao(item.video);
      item.alvoEn = t.traduzido ? t.en : '';
      if (t.semIa) avisos.push(`${item.video}: "Quem trocar" parece estar em português. Ligue a IA em Configurações para traduzir sozinha, ou escreva em inglês.`);
      if (t.erro) avisos.push(`${item.video}: não consegui traduzir "Quem trocar" (${t.erro}); será enviado como está.`);
      item.aviso = [item.avisoCorte, item.alvo ? '' : 'sem "quem trocar": será a pessoa principal'].filter(Boolean).join('; ');
      delete item.avisoCorte;
      if (m.foto) {
        try { item.prompt = montarPrompt(modelo, item.alvoEn || item.alvo); } catch (e) { problemas.push(`Prompt: ${e.message}`); }
      }
    }
    if (!aGerar.length && !itens.some((i) => i.problema)) avisos.push('Nenhum destes vídeos precisa ser gerado agora.');

    if (aGerar.length && conta.creditos !== null && total > conta.creditos) problemas.push(`Saldo insuficiente: o lote custa cerca de ${total} créditos e há ${conta.creditos}.`);
    if (semPreco) avisos.push(`${semPreco} vídeo(s) sem estimativa de custo.`);
    const cfg = lerConfig();
    return {
      ok: problemas.length === 0 && aGerar.length > 0,
      modelo: { nome: modelo, foto: Boolean(m.foto), descricao: Boolean(m.descricao), tatuagem: m.tatuagem, promptProprio: Boolean(m.prompt) },
      ferramentas: ferr, config: { resolucao: cfg.resolucao, audio: cfg.audio, modeloVideo: cfg.modeloVideo },
      problemas: [...new Set(problemas)], avisos, ia, itens, aGerar: aGerar.map((i) => i.video), total, semPreco, saldo: conta.creditos,
    };
  },
  // Visão geral de todas as modelos: o que falta, o que está andando, o que terminou e o que deu problema.
  async 'status-lote'() {
    const videos = listarVideos();
    const modelos = listarModelos().map((m) => {
      const registro = lerRegistro(m.nome);
      const contagem = { novo: 0, andamento: 0, pronto: 0, problema: 0 };
      const atividade = [];
      for (const video of videos) {
        const item = naFila(m.nome, video);
        const r = registro[video];
        const status = item ? 'fila' : r?.status || 'novo';
        const grupo = ['concluido'].includes(status) ? 'pronto' : ['falhou', 'incerto'].includes(status) ? 'problema' : status === 'novo' ? 'novo' : 'andamento';
        contagem[grupo]++;
        if (grupo !== 'novo' && grupo !== 'pronto') atividade.push({ video, status, mensagem: item ? item.mensagem || (item.ativo ? 'preparando' : 'na fila') : r?.erro || '' });
      }
      return { nome: m.nome, foto: Boolean(m.foto), total: videos.length, contagem, atividade };
    });
    const { simultaneos } = lerConfig();
    const pendentes = fila.length;
    return {
      modelos, totalVideos: videos.length, aviso, conta,
      fila: { total: pendentes, ativos: fila.filter((i) => i.ativo).length, simultaneos },
      // Cada geração levou cerca de 15 minutos nos testes; é só uma referência.
      previsaoMinutos: pendentes ? Math.ceil(pendentes / simultaneos) * 15 : 0,
    };
  },
  async 'ia-estado'() { return estadoIa(); },
  async 'ia-salvar'(dados) { salvarIa(dados); return estadoIa(); },
  async 'ia-remover-chave'() { removerChaveIa(); return estadoIa(); },
  async 'ia-testar'() { return { resposta: await testarIa() }; },
  async gerar({ modelo, videos, refazer }) {
    modeloValido(modelo);
    if (!fotoDe(modelo)) throw new Error('Essa modelo está sem foto.');
    if (!travar()) throw new Error('Outro gerador está rodando nesta pasta. Espere terminar.');
    const registro = lerRegistro(modelo);
    let novos = 0;
    for (const video of videos || []) {
      videoValido(video);
      const antes = registro[video]?.status;
      if (naFila(modelo, video)) continue;
      // Concluído ou sem confirmação só reenvia quando pedido; já enviado só é acompanhado.
      if (['concluido', 'incerto', 'enviando'].includes(antes) && !refazer) continue;
      if (antes !== 'enviado') await garantirTraducao(video);
      fila.push({ modelo, video, refazer: Boolean(refazer) && antes !== 'enviado' });
      novos++;
    }
    aviso = '';
    falhasSeguidas = 0;
    andar();
    return { novos };
  },
  async parar() {
    pausar('Fila parada. O que já foi enviado continua sendo gerado.');
    return {};
  },
  async 'abrir-pasta'({ modelo }) {
    const pasta = join(PASTA.saidas, modeloValido(modelo));
    mkdirSync(pasta, { recursive: true });
    const erro = await shell.openPath(pasta);
    if (erro) throw new Error(erro);
    return {};
  },
};

// ---------- arquivos da tela e mídias (estudio://app/...) ----------
protocol.registerSchemesAsPrivileged([{ scheme: 'estudio', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

function arquivo(pedido, caminho) {
  if (!existsSync(caminho)) return new Response('Não encontrado.', { status: 404 });
  const { size } = statSync(caminho);
  const cab = { 'content-type': TIPOS[extname(caminho).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  const faixa = /^bytes=(\d+)-(\d*)$/.exec(pedido.headers.get('range') || '');
  const de = faixa && Number(faixa[1]) < size ? Number(faixa[1]) : 0;
  const ate = faixa?.[2] ? Math.min(Number(faixa[2]), size - 1) : size - 1;
  const corpo = Readable.toWeb(createReadStream(caminho, { start: de, end: ate }));
  if (faixa) return new Response(corpo, { status: 206, headers: { ...cab, 'content-range': `bytes ${de}-${ate}/${size}`, 'content-length': String(ate - de + 1) } });
  return new Response(corpo, { headers: { ...cab, 'content-length': String(size) } });
}

function atender(pedido) {
  try {
    const url = new URL(pedido.url);
    const q = (k) => url.searchParams.get(k);
    const rota = url.pathname;
    if (['/index.html', '/app.js', '/estilo.css'].includes(rota)) return arquivo(pedido, join(TELA, rota.slice(1)));
    if (rota === '/midia/foto') {
      const modelo = modeloValido(q('modelo'));
      const foto = fotoDe(modelo);
      return foto ? arquivo(pedido, join(PASTA.modelos, modelo, foto)) : new Response('Sem foto.', { status: 404 });
    }
    if (rota === '/midia/amostra') return arquivo(pedido, join(PASTA.verificacao, basename(q('arquivo') || '')));
    if (rota === '/midia/video')return arquivo(pedido, join(PASTA.videos, videoValido(q('arquivo'))));
    if (rota === '/midia/saida') return arquivo(pedido, join(PASTA.saidas, modeloValido(q('modelo')), basename(q('arquivo') || '')));
    return new Response('Não encontrado.', { status: 404 });
  } catch (e) {
    return new Response(e.message, { status: 400 });
  }
}

// ---------- janela ----------
let janela = null;

// Retoma o que foi enviado e ainda não baixado (não cobra de novo).
function retomar() {
  if (!travar()) return;
  for (const { nome } of listarModelos()) {
    for (const [video, r] of Object.entries(lerRegistro(nome))) {
      if (r.status === 'enviado') fila.push({ modelo: nome, video });
      if (r.status === 'enviando') anotar(nome, video, { status: 'incerto', erro: 'o programa fechou durante o envio' });
    }
  }
  andar();
}

function abrirJanela() {
  janela = new BrowserWindow({
    width: 1280, height: 820, minWidth: 940, minHeight: 600,
    title: 'Estúdio de Lotes', icon: ICONE, backgroundColor: '#0f1115', autoHideMenuBar: true,
    webPreferences: { preload: join(AQUI, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (e) => e.preventDefault());
  janela.on('close', (e) => {
    if (!fila.length) return;
    const resposta = dialog.showMessageBoxSync(janela, {
      type: 'warning', buttons: ['Continuar aberto', 'Fechar mesmo assim'], defaultId: 0, cancelId: 0,
      title: 'Estúdio de Lotes', message: `Há ${fila.length} vídeo(s) na fila.`,
      detail: 'O que já foi enviado continua no Higgsfield e é baixado quando você abrir de novo. O que está esperando na fila não será enviado.',
    });
    if (resposta === 0) e.preventDefault();
  });
  janela.loadURL('estudio://app/index.html');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('estudio.lotes');
  app.setName('Estúdio de Lotes');
  app.on('second-instance', () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    // No Mac o menu é o que liga copiar/colar e Cmd+Q; no Windows a janela fica sem menu.
    Menu.setApplicationMenu(process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null);
    const iconeDock = join(AQUI, 'icone.png');
    if (process.platform === 'darwin' && existsSync(iconeDock)) app.dock?.setIcon(iconeDock);
    protocol.handle('estudio', atender);
    ipcMain.handle('estudio', async (evento, acao, dados) => {
      if (!evento.senderFrame?.url.startsWith('estudio://app/') || !Object.hasOwn(acoes, acao)) return { erro: 'Recusado.' };
      try { return { dados: await acoes[acao](dados || {}) }; } catch (e) { return { erro: e.message }; }
    });
    retomar();
    atualizarConta();
    setInterval(atualizarConta, 120000);
    setInterval(andar, 5000);
    abrirJanela();
  });
}
