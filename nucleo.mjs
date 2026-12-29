// Regras do lote, usadas pelo programa (servidor.mjs) e pelo terminal (gerar.mjs).
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = process.env.LOTE_RAIZ || dirname(fileURLToPath(import.meta.url));
export const PASTA = {
  modelos: join(RAIZ, 'modelos'),
  videos: join(RAIZ, 'videos'),
  saidas: join(RAIZ, 'saidas'),
  cortes: join(RAIZ, 'cortes'),
  lixeira: join(RAIZ, 'lixeira'),
  verificacao: join(RAIZ, 'verificacao'),
};
export const IMAGENS = ['.jpg', '.jpeg', '.png', '.webp'];
export const VIDEOS = ['.mp4', '.mov'];
const FALHA = ['failed', 'nsfw', 'canceled', 'rejected'];

// Onde o npm instalou o CLI da Higgsfield (Windows, Mac e Linux). Procura de novo se ainda não achou,
// então instalar o CLI com o programa aberto funciona sem reiniciar.
const ARQUIVO_CLI = join('node_modules', '@higgsfield', 'cli', 'bin', 'higgsfield.js');
let cliAchado = '';
function procurarCli() {
  if (process.platform === 'win32') return join(process.env.APPDATA || '', 'npm', ARQUIVO_CLI);
  const casa = homedir();
  const candidatos = ['/opt/homebrew', '/usr/local', '/usr', join(casa, '.npm-global'), join(casa, '.local')].map((p) => join(p, 'lib', ARQUIVO_CLI));
  try {
    const raiz = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (raiz) candidatos.unshift(join(raiz, '@higgsfield', 'cli', 'bin', 'higgsfield.js'));
  } catch { /* npm fora do PATH: segue com os caminhos comuns */ }
  try {
    const nvm = join(casa, '.nvm', 'versions', 'node');
    for (const v of readdirSync(nvm)) candidatos.push(join(nvm, v, 'lib', ARQUIVO_CLI));
  } catch { /* sem nvm */ }
  return candidatos.find((c) => existsSync(c)) || '';
}
export function caminhoDoCli() {
  if (process.env.HIGGSFIELD_BIN) return process.env.HIGGSFIELD_BIN;
  if (!cliAchado || !existsSync(cliAchado)) cliAchado = procurarCli();
  return cliAchado;
}

export const ler = (p) => (existsSync(p) ? readFileSync(p, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim() : '');
export function gravar(p, texto) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p + '.tmp', texto);
  renameSync(p + '.tmp', p);
}
function json(texto) { try { return JSON.parse(texto); } catch { return null; } }
const primeiro = (v) => (Array.isArray(v) ? v[0] : v);

function rodar(comando, args, envExtra = {}) {
  let filho;
  const promessa = new Promise((resolve) => {
    // Dentro do programa, process.execPath é o executável dele: esta variável faz rodar como Node.
    const env = { ...process.env, ...envExtra, ...(process.versions.electron && comando === process.execPath ? { ELECTRON_RUN_AS_NODE: '1' } : {}) };
    filho = execFile(comando, args, { encoding: 'utf8', maxBuffer: 20e6, windowsHide: true, env }, (e, stdout, stderr) => {
      resolve({ ok: !e, saida: (stdout || '').trim(), erro: (stderr || String(e || '')).trim() });
    });
  });
  return Object.assign(promessa, { filho });
}
export const cliInstalado = () => existsSync(caminhoDoCli());
// O script do CLI só repassa o comando para o executável nativo (vendor/hf) sem escondê-lo, o que faz uma
// janela de terminal piscar no Windows a cada chamada. Chamando o executável direto, ele fica escondido.
function executavelDoCli() {
  if (process.env.HIGGSFIELD_BIN) return '';
  const vendor = join(dirname(caminhoDoCli()), '..', 'vendor');
  const exe = join(vendor, process.platform === 'win32' ? 'hf.exe' : 'hf');
  return existsSync(exe) ? exe : '';
}
export function cli(...a) {
  if (!cliInstalado()) return Promise.resolve({ ok: false, saida: '', erro: 'CLI da Higgsfield não encontrado' });
  const exe = executavelDoCli();
  if (exe) {
    const meta = json(ler(join(dirname(exe), 'install.json')));
    return rodar(exe, a, { HIGGSFIELD_INSTALL_METHOD: 'npm', HIGGSFIELD_PACKAGE_MANAGER: meta?.package_manager || 'npm' });
  }
  return rodar(process.execPath, [caminhoDoCli(), ...a]);
}
// Programas externos de que o lote depende (consulta grátis).
export async function ferramentas() {
  const [ffmpeg, ffprobe] = await Promise.all([rodar('ffmpeg', ['-version']), rodar('ffprobe', ['-version'])]);
  return { cli: cliInstalado(), ffmpeg: ffmpeg.ok, ffprobe: ffprobe.ok };
}

export function lerConfig() {
  const padrao = { modeloVideo: 'wan3_0', resolucao: '720p', proporcao: 'auto', audio: true, simultaneos: 2 };
  const arquivo = join(RAIZ, 'config.json');
  if (!existsSync(arquivo)) return padrao;
  const lido = json(ler(arquivo));
  if (!lido) throw new Error('config.json inválido.');
  return { ...padrao, ...lido };
}
export const salvarConfig = (mudancas) => gravar(join(RAIZ, 'config.json'), JSON.stringify({ ...lerConfig(), ...mudancas }, null, 2));

// Foto: "recorte.*" tem prioridade, depois "foto.*", depois a única imagem da pasta.
export function fotoDe(modelo) {
  const pasta = join(PASTA.modelos, modelo);
  const imagens = readdirSync(pasta).filter((f) => IMAGENS.includes(extname(f).toLowerCase()));
  return imagens.find((f) => parse(f).name.toLowerCase() === 'recorte')
    || imagens.find((f) => parse(f).name.toLowerCase() === 'foto')
    || (imagens.length === 1 ? imagens[0] : null);
}
export function listarModelos() {
  if (!existsSync(PASTA.modelos)) return [];
  return readdirSync(PASTA.modelos, { withFileTypes: true }).filter((d) => d.isDirectory()).map(({ name }) => ({
    nome: name,
    foto: fotoDe(name),
    descricao: ler(join(PASTA.modelos, name, 'descricao.txt')),
    prompt: ler(join(PASTA.modelos, name, 'prompt.txt')),
    tatuagem: temTatuagem(name),
  }));
}
export const temTatuagem = (modelo) => json(ler(join(PASTA.modelos, modelo, 'opcoes.json')))?.tatuagem === true;
export const marcarTatuagem = (modelo, tatuagem) => gravar(join(PASTA.modelos, modelo, 'opcoes.json'), JSON.stringify({ tatuagem: Boolean(tatuagem) }));

// Com tatuagem marcada, a parte sobre a pele é trocada para manter as da modelo.
const PELE_COM_TATUAGEM = "REPLACEMENT SKIN\nKeep the replacement person's skin natural. Do not copy the source person's tattoos; keep the tattoos of the person in @img1.";
const TATUAGEM_NAO_E_TEXTO = 'Tattoos on the person in @img1 are not text to remove.';
function ajustarTatuagem(blocos) {
  const saida = [...blocos];
  const pele = saida.findIndex((b) => b.trimStart().startsWith('REPLACEMENT SKIN'));
  if (pele >= 0) saida[pele] = PELE_COM_TATUAGEM;
  else saida.push(PELE_COM_TATUAGEM);
  const texto = saida.findIndex((b) => b.trimStart().startsWith('TEXT REMOVAL'));
  if (texto >= 0 && !saida[texto].includes(TATUAGEM_NAO_E_TEXTO)) saida[texto] = `${saida[texto].trimEnd()} ${TATUAGEM_NAO_E_TEXTO}`;
  return saida;
}
export const listarVideos = () => (existsSync(PASTA.videos)
  ? readdirSync(PASTA.videos).filter((f) => VIDEOS.includes(extname(f).toLowerCase())).sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }))
  : []);

const duracoes = new Map();
async function segundos(arquivo) {
  const { size, mtimeMs } = statSync(arquivo);
  const chave = `${arquivo}|${size}|${mtimeMs}`;
  if (!duracoes.has(chave)) {
    const r = await rodar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo]);
    const s = Number.parseFloat(r.saida);
    if (!r.ok || !Number.isFinite(s)) return NaN;
    duracoes.set(chave, s);
  }
  return duracoes.get(chave);
}

// Tamanho máximo do trecho enviado (limite de 15 s do vídeo de referência). Acima disso o vídeo é cortado.
export const MAX_SEGUNDOS = 15;

// O que será enviado de um vídeo: trecho, duração e quem trocar.
export async function planejar(video) {
  const base = parse(video).name;
  const inicioTxt = ler(join(PASTA.videos, base + '.inicio.txt'));
  const alvo = ler(join(PASTA.videos, base + '.txt'));
  const total = await segundos(join(PASTA.videos, video));
  const inicio = Number((inicioTxt || '0').replace(',', '.'));
  const comum = { total: Number.isFinite(total) ? total : null, inicio: inicio >= 0 ? inicio : 0, alvo };
  if (!(inicio >= 0)) return { ...comum, erro: 'o arquivo .inicio.txt precisa ter só um número de segundos' };
  const s = total - inicio;
  if (!(s >= 5)) return { ...comum, erro: `precisa de pelo menos 5 segundos a partir do início (tem ${Number.isFinite(s) ? Math.max(0, s).toFixed(1) : '?'})` };
  return { ...comum, corte: inicio > 0 || s > MAX_SEGUNDOS, duracao: Math.min(MAX_SEGUNDOS, Math.ceil(s - 0.000001)) };
}

// Folha com 4 quadros do trecho que será enviado, para conferir quantas pessoas aparecem.
// Fica em verificacao/ e só é refeita se o vídeo ou o trecho mudarem.
export async function amostras(video, plano) {
  const base = parse(video).name;
  const { size, mtimeMs } = statSync(join(PASTA.videos, video));
  const nome = `${base}__${plano.inicio}_${plano.duracao}_${size}_${Math.round(mtimeMs)}.jpg`;
  const destino = join(PASTA.verificacao, nome);
  if (existsSync(destino)) return nome;
  mkdirSync(PASTA.verificacao, { recursive: true });
  for (const f of readdirSync(PASTA.verificacao)) if (f.startsWith(`${base}__`)) rmSync(join(PASTA.verificacao, f), { force: true });
  const r = await rodar('ffmpeg', ['-y', '-v', 'error', '-ss', String(plano.inicio), '-t', String(plano.duracao), '-i', join(PASTA.videos, video),
    '-vf', `fps=${(4 / plano.duracao).toFixed(4)},scale=-2:360,tile=4x1`, '-frames:v', '1', '-q:v', '4', destino]);
  return r.ok && existsSync(destino) ? nome : null;
}

// Palavras e acentos comuns do português; serve só para avisar, não para decidir nada sozinho.
export function pareceIngles(texto) {
  if (!texto) return true;
  if (/[À-ÿ]/.test(texto)) return false;
  return !/\b(o|os|as|um|uma|de|do|da|dos|das|com|sem|na|nas|nos|em|que|e|homem|mulher|menino|menina|pessoa|cabelo|camisa|camiseta|barba|moreno|loiro|esquerda|direita|fundo|frente|lado)\b/i.test(texto);
}

export function montarPrompt(modelo, alvo) {
  const pasta = join(PASTA.modelos, modelo);
  const descricao = ler(join(pasta, 'descricao.txt'));
  const base = ler(join(pasta, 'prompt.txt')) || ler(join(RAIZ, 'prompt-padrao.txt'));
  if (!base) throw new Error('O prompt padrão está vazio.');
  let blocos = base.split(/\n\s*\n/);
  if (temTatuagem(modelo)) blocos = ajustarTatuagem(blocos);
  if (!descricao) blocos = blocos.filter((b) => !b.includes('{{identity}}'));
  const modeloTexto = blocos.join('\n\n');
  const desconhecida = (modeloTexto.match(/\{\{[^}]*\}\}/g) || []).find((v) => v !== '{{target}}' && v !== '{{identity}}');
  if (desconhecida) throw new Error(`Variável desconhecida no prompt: ${desconhecida}`);
  return modeloTexto.replaceAll('{{target}}', () => alvo || 'the main person').replaceAll('{{identity}}', () => descricao);
}

const arqRegistro = (modelo) => join(PASTA.saidas, modelo, 'registro.json');
export function lerRegistro(modelo) {
  if (!existsSync(arqRegistro(modelo))) return {};
  const dados = json(ler(arqRegistro(modelo)));
  if (!dados) throw new Error(`${arqRegistro(modelo)} está corrompido. Confira antes de continuar.`);
  return dados;
}
export const salvarRegistro = (modelo, registro) => gravar(arqRegistro(modelo), JSON.stringify(registro, null, 2));
export function anotar(modelo, video, dados) {
  const registro = lerRegistro(modelo);
  registro[video] = { ...registro[video], ...dados, atualizado: new Date().toISOString() };
  gravar(arqRegistro(modelo), JSON.stringify(registro, null, 2));
}

// Créditos estimados. "cost" sem anexo mostra só a saída; nas cobranças reais o
// vídeo original (mesma duração) também foi cobrado, então o total é o dobro.
const precos = new Map();
export async function estimar(duracao) {
  const { modeloVideo, resolucao } = lerConfig();
  const chave = `${modeloVideo}|${resolucao}|${duracao}`;
  if (!precos.has(chave)) {
    const r = await cli('generate', 'cost', modeloVideo, '--prompt', 'x', '--resolution', resolucao, '--duration', String(duracao));
    const v = 2 * Number.parseFloat((r.saida.match(/([\d.]+)\s*credits/) || [])[1]);
    if (!Number.isFinite(v)) return null;
    precos.set(chave, v);
  }
  return precos.get(chave);
}
export async function saldo() {
  const nada = { creditos: null, email: '', plano: '', desconectada: false };
  if (!cliInstalado()) return { ...nada, erro: 'CLI da Higgsfield não encontrado' };
  const r = await cli('account', 'status', '--json');
  const c = r.ok ? json(r.saida) : null;
  if (Number.isFinite(c?.credits)) return { ...nada, creditos: c.credits, email: c.email || '', plano: c.subscription_plan_type || '', erro: '' };
  // O erro do saldo é o mesmo sem internet e sem login; só "auth token" diz se há uma conta salva.
  const token = await cli('auth', 'token');
  if (!token.ok && /not authenticated/i.test(token.erro)) return { ...nada, desconectada: true, erro: 'nenhuma conta conectada' };
  return { ...nada, erro: (r.erro || 'resposta inesperada').split('\n')[0].replace(/^Error:\s*/, '') };
}

// ---------- troca de conta ----------
// Apaga o login salvo neste computador. O workspace também é da conta antiga: sem limpar, a conta nova usaria ele.
export async function desconectar() {
  for (const args of [['auth', 'logout'], ['workspace', 'unset']]) {
    const r = await cli(...args);
    if (!r.ok) throw new Error(`Não consegui desconectar (${(r.erro || r.saida).split('\n')[0]}).`);
  }
  precos.clear();
}
// Abre o navegador e espera o login. A promessa traz o processo em "filho", para dar para cancelar.
export const entrar = () => cli('auth', 'login');
export async function listarWorkspaces() {
  const r = await cli('workspace', 'list', '--json');
  const lista = r.ok ? json(r.saida) : null;
  if (!Array.isArray(lista)) throw new Error(`Não consegui consultar os workspaces da conta (${(r.erro || 'resposta inesperada').split('\n')[0]}).`);
  return lista.map((w) => ({ id: w.id, nome: w.name || 'Pessoal', plano: w.plan_type || '', creditos: w.credits, escolhido: Boolean(w.is_selected) }));
}
export async function escolherWorkspace(id) {
  const r = await cli('workspace', 'set', id);
  if (!r.ok) throw new Error(`Não consegui escolher o workspace (${(r.erro || r.saida).split('\n')[0]}).`);
  precos.clear();
}

// Só um processo gera por vez, para o registro não ser sobrescrito.
export function travar() {
  const arquivo = join(PASTA.saidas, '.trava');
  const dono = Number(ler(arquivo));
  if (dono && dono !== process.pid) {
    let vivo = true;
    try { process.kill(dono, 0); } catch (e) { vivo = e.code === 'EPERM'; }
    if (vivo) return false;
  }
  gravar(arquivo, String(process.pid));
  process.once('exit', () => { if (ler(arquivo) === String(process.pid)) rmSync(arquivo, { force: true }); });
  return true;
}

function livre(pasta, base) {
  let destino = join(pasta, base + '.mp4');
  for (let n = 2; existsSync(destino); n++) destino = join(pasta, `${base}-${n}.mp4`);
  return destino;
}

// Gera uma cópia cortada (até MAX_SEGUNDOS). O vídeo original não é alterado.
async function cortar(modelo, video, inicio) {
  mkdirSync(PASTA.cortes, { recursive: true });
  const destino = join(PASTA.cortes, `${modelo}__${parse(video).name}.mp4`);
  const r = await rodar('ffmpeg', ['-y', '-v', 'error', '-ss', String(inicio), '-i', join(PASTA.videos, video), '-t', String(MAX_SEGUNDOS),
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-movflags', '+faststart', destino]);
  if (!r.ok) throw new Error(`não consegui cortar o vídeo (${r.erro})`);
  return destino;
}

async function baixar(url, destino) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  writeFileSync(destino + '.part', Buffer.from(await r.arrayBuffer()));
  renameSync(destino + '.part', destino);
}

// Segundos de espera antes de cada nova tentativa quando o envio do arquivo falha.
export const ESPERAS_ENVIO = [30, 60, 120];

/**
 * Envia (GASTA CRÉDITOS) ou retoma um vídeo e baixa o resultado.
 * Devolve { resultado: 'concluido' | 'falhou' | 'pendente' | 'pausar' | 'esperar' | 'reenviar', mensagem }.
 */
export async function processar(modelo, video, avisar = () => {}) {
  const config = lerConfig();
  const antes = lerRegistro(modelo)[video];
  let jobId = antes?.status === 'enviado' ? antes.jobId : null;

  if (!jobId) {
    const foto = fotoDe(modelo);
    if (!foto) return { resultado: 'falhou', mensagem: 'a modelo está sem foto' };
    let origem, prompt, duracao;
    try {
      const plano = await planejar(video);
      if (plano.erro) return { resultado: 'falhou', mensagem: plano.erro };
      duracao = plano.duracao;
      prompt = montarPrompt(modelo, plano.alvo);
      origem = plano.corte ? await cortar(modelo, video, plano.inicio) : join(PASTA.videos, video);
    } catch (e) {
      return { resultado: 'falhou', mensagem: e.message };
    }
    anotar(modelo, video, { status: 'enviando', jobId: null, erro: null, arquivo: null });
    avisar('enviando');
    const r = await cli('generate', 'create', config.modeloVideo, '--prompt', prompt,
      '--resolution', config.resolucao, '--duration', String(duracao),
      '--aspect_ratio', config.proporcao, '--generate_audio', String(config.audio),
      '--video-references', origem, '--image-references', join(PASTA.modelos, modelo, foto), '--json');
    const job = primeiro(json(r.saida));
    jobId = typeof job === 'string' ? job : job?.id;
    if (!r.ok || !jobId) {
      const erro = r.erro || r.saida;
      // O arquivo não chegou à Higgsfield: a geração nem foi criada, então tentar de novo não cobra duas vezes.
      if (/failed to PUT media bytes/i.test(erro)) {
        const codigo = (erro.match(/upload_url:\s*(\d{3})/) || [])[1];
        const mensagem = `a Higgsfield não recebeu o arquivo${codigo ? ` (erro ${codigo})` : ''}. Nada foi gerado`;
        anotar(modelo, video, { status: 'falhou', erro: mensagem });
        return { resultado: 'reenviar', mensagem };
      }
      // Limite de envios simultâneos: nada foi aceito, dá para tentar depois.
      if (/concurren|rate.?limit|too many|429/i.test(erro)) {
        anotar(modelo, video, { status: 'aguardando vaga', erro });
        return { resultado: 'esperar', mensagem: erro };
      }
      const semCredito = /insufficient|not enough|credit/i.test(erro);
      const recusado = semCredito || /required|invalid|not authenticated|workspace|at least|exactly/i.test(erro);
      anotar(modelo, video, { status: recusado ? 'falhou' : 'incerto', erro });
      // Sem saber se o envio foi aceito, seguir poderia cobrar vários jobs sem registro.
      if (!recusado) return { resultado: 'pausar', mensagem: 'Envio sem confirmação. Confira o histórico de gerações no Higgsfield.' };
      return { resultado: semCredito ? 'pausar' : 'falhou', mensagem: semCredito ? 'Sem créditos suficientes.' : erro };
    }
    anotar(modelo, video, { status: 'enviado', jobId });
  }

  avisar(`gerando (${jobId.slice(0, 8)})`);
  await cli('generate', 'wait', jobId, '--timeout', '30m', '--quiet');
  const job = primeiro(json((await cli('generate', 'get', jobId, '--json')).saida));
  if (FALHA.includes(job?.status)) {
    anotar(modelo, video, { status: 'falhou', erro: job.status });
    return { resultado: 'falhou', mensagem: job.status };
  }
  if (job?.status !== 'completed' || !job.result_url) return { resultado: 'pendente', mensagem: 'ainda sem resultado' };
  const pasta = join(PASTA.saidas, modelo);
  mkdirSync(pasta, { recursive: true });
  const destino = livre(pasta, parse(video).name);
  try {
    await baixar(job.result_url, destino);
  } catch (e) {
    return { resultado: 'pendente', mensagem: `pronto, mas o download falhou (${e.message})` };
  }
  anotar(modelo, video, { status: 'concluido', arquivo: destino, erro: null });
  return { resultado: 'concluido', mensagem: destino };
}
