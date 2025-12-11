// routes/disparos.js
// Modelo B: Loop contínuo automático — envia lotes definidos e espera intervalo entre ciclos
const express = require("express");
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { MessageMedia } = require('whatsapp-web.js');

const UPLOADS_MEDIA = path.resolve(__dirname, '../uploads/media');
if (!fs.existsSync(UPLOADS_MEDIA)) fs.mkdirSync(UPLOADS_MEDIA, { recursive: true });

const UPLOADS_LISTAS = path.resolve(__dirname, '../uploads/listas');
if (!fs.existsSync(UPLOADS_LISTAS)) fs.mkdirSync(UPLOADS_LISTAS, { recursive: true });

// Se seu Node não tem fetch global, use node-fetch
let fetchFn = global.fetch;
try {
  if (!fetchFn) fetchFn = require('node-fetch');
} catch (e) {
  fetchFn = global.fetch; // fallback
}

let client = null;             // será conectado pelo index.js
let fluxoRodando = false;      // indica se o loop principal está ativo
let pausado = false;           // controle de pausa (quando true, loop aguarda)
let stopRequested = false;     // solicitar parada total
let enviadosSet = new Set();   // números já enviados neste fluxo (evita duplicados)
let historico = [];            // histórico em memória (últimos envios)
let fluxoParams = null;        // guarda parâmetros do fluxo atual (mensagem, lote, intervalos)

// NOVAS ESTRUTURAS
const listasFluxos = {}; // { nome: { rodando, pausado, stopRequested, enviadosSet, params } }

const MIN_INTERVAL_MSG = 5;      // segundos (mínimo entre mensagens)
const MIN_CYCLE_SECONDS = 20 * 60; // 20 minutos em segundos

function conectarCliente(c) {
  client = c;
  console.log("[disparos] conectarCliente: client recebido.");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* -------------------------
 Util helpers
 -------------------------*/
function normalizeNumberToId(num){
  // aceita '5581...' ou '5581...@c.us' ou '+55...'
  if (!num) return null;
  let s = String(num).trim();
  s = s.replace(/\s|\+|\-|\.|\(|\)/g, '');
  if (s.endsWith('@c.us') || s.endsWith('@g.us')) return s;
  // if missing country code, we won't try to fix; simply append @c.us
  return `${s}@c.us`;
}

/**
 * Se for URL, baixa e cria MessageMedia.
 * Se for caminho local (file path), retorna null aqui — use MessageMedia.fromFilePath(localPath) diretamente.
 */
async function downloadMediaAsMessageMedia(url, providedMime) {
  try {
    if (!fetchFn) throw new Error('fetch não disponível no servidor. Instale node-fetch ou use Node >= 18.');
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Falha ao baixar mídia: ${res.status}`);
    const buffer = await (res.arrayBuffer ? res.arrayBuffer() : res.buffer());
    const buf = Buffer.from(buffer);
    const mime = providedMime || (res.headers && (res.headers.get ? res.headers.get('content-type') : res.headers['content-type'])) || 'application/octet-stream';
    const filename = path.basename(new URL(url).pathname) || 'file';
    const base64 = buf.toString('base64');
    return new MessageMedia(mime, base64, filename);
  } catch (err) {
    console.error('[disparos] downloadMediaAsMessageMedia erro:', err && err.message ? err.message : err);
    throw err;
  }
}

/* -------------------------
  ROTA DE UPLOAD (MULTER)
-------------------------*/
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, UPLOADS_MEDIA);
  },
  filename: function (req, file, cb) {
    // prefixa com timestamp para evitar colisões
    const safe = Date.now() + '-' + file.originalname.replace(/\s+/g,'_');
    cb(null, safe);
  }
});
const upload = multer({ storage });

/**
 * POST /disparos/upload
 * FormData: field 'file'
 * Retorna { ok:true, filename, path, webPath(optional) }
 */
router.post('/upload', upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok:false, msg:'Nenhum arquivo recebido.' });
    const filePath = path.resolve(req.file.path);
    // opcional: caminho relativo para expor via servidor estático (se você servir /uploads)
    const webPath = `/uploads/media/${path.basename(filePath)}`;
    console.log('[disparos] upload ok:', filePath);
    return res.json({ ok:true, msg:'Upload realizado.', filename: req.file.filename, path: filePath, webPath });
  } catch (err) {
    console.error('[disparos] upload erro:', err);
    return res.status(500).json({ ok:false, msg:'Erro no upload.' });
  }
});

/* -------------------------
  Fluxo original (mantido)
-------------------------*/

/**
 * POST /disparos/iniciar
 * body: { mensagem, lote (int), intervaloSegundos (int), cicloSegundos (int) }
 */
router.post("/iniciar", express.json(), async (req, res) => {
  const { mensagem, lote = 20, intervaloSegundos = 5, cicloSegundos = 3600 } = req.body;

  console.log("[disparos] /iniciar recebido:", { mensagem: !!mensagem, lote, intervaloSegundos, cicloSegundos });

  if (!client || !client.info) {
    console.log("[disparos] ERRO: client não conectado.");
    return res.status(400).json({ erro: true, msg: "Bot não está conectado." });
  }

  if (!mensagem || String(mensagem).trim() === "") {
    return res.status(400).json({ erro: true, msg: "Mensagem vazia." });
  }

  if (fluxoRodando) {
    return res.status(400).json({ erro: true, msg: "Já existe um fluxo em execução." });
  }

  if (Number(intervaloSegundos) < MIN_INTERVAL_MSG) {
    return res.status(400).json({ erro: true, msg: `Intervalo entre mensagens deve ser >= ${MIN_INTERVAL_MSG} segundos.` });
  }

  if (Number(cicloSegundos) < MIN_CYCLE_SECONDS) {
    return res.status(400).json({ erro: true, msg: `Intervalo entre ciclos deve ser >= ${MIN_CYCLE_SECONDS} segundos (20 minutos).` });
  }

  // configurar estado
  fluxoRodando = true;
  pausado = false;
  stopRequested = false;
  enviadosSet.clear();
  fluxoParams = {
    mensagem: String(mensagem),
    lote: Number(lote),
    intervaloSegundos: Number(intervaloSegundos),
    cicloSegundos: Number(cicloSegundos)
  };

  res.json({ ok: true, msg: "Fluxo iniciado.", params: fluxoParams });

  console.log("[disparos] Iniciando loop contínuo (modelo B). Params:", fluxoParams);

  // Loop contínuo (não retorna até encerrar)
  try {
    while (!stopRequested && fluxoRodando) {
      let chats = await client.getChats();
      console.log(`[disparos] chats obtidos: ${chats.length}`);

      let contatos = chats.filter(c => c && !c.isGroup && c.id && c.id._serialized)
                          .map(c => ({
                            id: c.id._serialized,
                            nome: c.name || c.pushname || c.formattedTitle || (c.contact && c.contact.name) || "Contato"
                          }));

      contatos = contatos.filter(c => !enviadosSet.has(c.id));

      console.log(`[disparos] contatos pendentes neste momento: ${contatos.length}`);

      if (contatos.length === 0) {
        console.log("[disparos] Nenhum contato restante. Finalizando fluxo.");
        break;
      }

      const loteAtual = contatos.slice(0, fluxoParams.lote);
      console.log(`[disparos] Iniciando envio do lote com ${loteAtual.length} contatos...`);

      for (const contato of loteAtual) {
        if (stopRequested || !fluxoRodando) {
          console.log("[disparos] stopRequested ou fluxoRodando=false detectado. Saindo do envio do lote.");
          break;
        }

        while (pausado && !stopRequested && fluxoRodando) {
          console.log("[disparos] Fluxo pausado. Aguardando retomar...");
          await sleep(1000);
        }

        if (stopRequested || !fluxoRodando) break;

        try {
          console.log(`[disparos] Enviando para ${contato.nome} (${contato.id}) ...`);
          await client.sendMessage(contato.id, fluxoParams.mensagem);
          console.log(`[disparos] ✅ Enviado para ${contato.id}`);

          enviadosSet.add(contato.id);
          historico.push({
            numero: contato.id,
            nome: contato.nome,
            hora: new Date().toISOString(),
            status: 'enviado',
            lista: null
          });
        } catch (err) {
          console.error(`[disparos] ❌ Erro ao enviar para ${contato.id}:`, err && err.message ? err.message : err);
          historico.push({
            numero: contato.id,
            nome: contato.nome,
            hora: new Date().toISOString(),
            status: 'erro',
            error: err && err.message ? err.message : String(err),
            lista: null
          });
        }

        const waitMs = Math.max(MIN_INTERVAL_MSG * 1000, fluxoParams.intervaloSegundos * 1000);
        console.log(`[disparos] aguardando ${waitMs}ms antes do próximo envio...`);
        await sleep(waitMs);
      }

      if (stopRequested || !fluxoRodando) {
        console.log("[disparos] Parada solicitada ou fluxo finalizado após lote.");
        break;
      }

      const chatsDepois = await client.getChats();
      let restantes = chatsDepois
        .filter(c => c && !c.isGroup && c.id && c.id._serialized)
        .map(c => c.id._serialized)
        .filter(id => !enviadosSet.has(id));

      if (restantes.length === 0) {
        console.log("[disparos] Não há mais contatos após este lote. Finalizando fluxo.");
        break;
      }

      console.log(`[disparos] Lote concluído. Aguardando ${fluxoParams.cicloSegundos} segundos antes do próximo lote...`);
      let elapsed = 0;
      const step = 1000;
      while (elapsed < fluxoParams.cicloSegundos * 1000 && !stopRequested && fluxoRodando) {
        if (!pausado) {
          await sleep(step);
          elapsed += step;
        } else {
          await sleep(1000);
        }
      }

      if (stopRequested || !fluxoRodando) {
        console.log("[disparos] Parada solicitada durante espera entre ciclos.");
        break;
      }

      console.log("[disparos] Iniciando próximo lote automaticamente.");
    }
  } catch (err) {
    console.error("[disparos] ERRO durante loop contínuo:", err);
  }

  fluxoRodando = false;
  pausado = false;
  stopRequested = false;
  fluxoParams = null;

  console.log("[disparos] Fluxo finalizado (loop terminou).");
});

/* -------------------------
  NOVAS ROTAS: DISPAROS POR LISTAS
-------------------------*/

/**
 * POST /disparos/listas/import
 * body: { nome: "lista-1", contatos: [ { numero, nome, mensagem? }, ... ], mensagem?, mediaUrl?, mimetype?, lote?, intervaloSegundos?, cicloSegundos? }
 * salva o arquivo em uploads/listas/<nome>.json contendo { contatos, mensagem, mediaUrl, mimetype, lote, intervaloSegundos, cicloSegundos }
 */
router.post('/listas/import', express.json(), (req, res) => {
  const { nome, contatos, mensagem = '', mediaUrl = null, mimetype = null, lote = 20, intervaloSegundos = 5, cicloSegundos = 3600 } = req.body;
  if (!nome || !Array.isArray(contatos)) {
    return res.status(400).json({ ok: false, msg: 'nome e contatos (array) são obrigatórios.' });
  }
  const payload = {
    contatos,
    mensagem: String(mensagem || ''),
    mediaUrl: mediaUrl || null,
    mimetype: mimetype || null,
    lote: Number(lote || 20),
    intervaloSegundos: Number(intervaloSegundos || 5),
    cicloSegundos: Number(cicloSegundos || 3600)
  };
  const filePath = path.join(UPLOADS_LISTAS, `${nome}.json`);
  try {
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`[disparos] lista importada: ${filePath}`);
    return res.json({ ok: true, msg: 'Importado e salvo.', path: filePath });
  } catch (err) {
    console.error('[disparos] erro ao salvar lista:', err);
    return res.status(500).json({ ok:false, msg:'Erro ao salvar arquivo.' });
  }
});

/**
 * GET /disparos/listas
 * lista arquivos disponíveis em uploads/listas
 */
router.get('/listas', (req, res) => {
  const arquivos = fs.readdirSync(UPLOADS_LISTAS).filter(f => f.endsWith('.json'));
  const nomes = arquivos.map(a => a.replace('.json',''));
  return res.json({ ok: true, listas: nomes });
});

/**
 * GET /disparos/listas/:nome
 * Retorna o conteúdo salvo (contatos + metadados)
 */
router.get('/listas/:nome', (req, res) => {
  const nome = req.params.nome;
  const arquivo = path.join(UPLOADS_LISTAS, `${nome}.json`);
  if (!fs.existsSync(arquivo)) return res.status(404).json({ ok:false, msg:'Lista não encontrada' });
  try {
    const raw = fs.readFileSync(arquivo, 'utf8');
    const data = JSON.parse(raw);
    return res.json({ ok:true, data });
  } catch (err) {
    console.error('[disparos] erro lendo lista:', err);
    return res.status(500).json({ ok:false, msg:'Erro ao ler lista.' });
  }
});

/**
 * GET /disparos/listas/:nome/download
 */
router.get('/listas/:nome/download-file', (req, res) => {
  const nome = req.params.nome;
  const arquivo = path.join(UPLOADS_LISTAS, `${nome}.json`);
  if (!fs.existsSync(arquivo)) return res.status(404).json({ ok:false, msg:'Lista não encontrada' });
  return res.download(arquivo);
});

/**
 * POST /disparos/listas/iniciar
 * body: { listas: [ { nome, contatos, mensagem, mediaUrl, mimetype, lote, intervaloSegundos, cicloSegundos } ], sequential: true/false }
 *
 * Se 'contatos' for omitido e 'nome' for fornecido, tenta ler de ./uploads/listas/<nome>.json
 */
router.post('/listas/iniciar', express.json(), async (req, res) => {
  const payload = req.body;
  if (!payload || !Array.isArray(payload.listas) || payload.listas.length === 0) {
    return res.status(400).json({ ok:false, msg: 'Envie um array "listas".' });
  }
  if (!client || !client.info) return res.status(400).json({ ok:false, msg: 'Bot não conectado.' });

  // valida e inicializa fluxos (apenas registra e inicia)
  const { listas, sequential = true } = payload;

  // resposta rápida
  res.json({ ok:true, msg:'Iniciando listas', count: listas.length });

  // Executa em background
  (async () => {
    for (const cfg of listas) {
      // cfg: nome, contatos (opt), mensagem, mediaUrl, mimetype, lote, intervaloSegundos, cicloSegundos
      const nome = cfg.nome || `lista-${Date.now()}`;
      const lote = Number(cfg.lote || 20);
      const intervaloSegundos = Number(cfg.intervaloSegundos || 5);
      const cicloSegundos = Number(cfg.cicloSegundos || 3600);

      if (intervaloSegundos < MIN_INTERVAL_MSG) {
        console.warn(`[disparos/listas] intervalo menor que minimo para ${nome}. Usando ${MIN_INTERVAL_MSG}s`);
      }
      if (cicloSegundos < MIN_CYCLE_SECONDS) {
        console.warn(`[disparos/listas] ciclo menor que minimo para ${nome}. Usando ${MIN_CYCLE_SECONDS}s`);
      }

      // carregar contatos se necessário
      let contatos = cfg.contatos;
      if ((!Array.isArray(contatos) || contatos.length===0) && cfg.nome) {
        // tenta ler arquivo salvo
        const arquivo = path.join(UPLOADS_LISTAS, `${cfg.nome}.json`);
        if (fs.existsSync(arquivo)) {
          try {
            const raw = fs.readFileSync(arquivo, 'utf8');
            const saved = JSON.parse(raw);
            contatos = saved.contatos || [];
            // allow saved metadata override only if not provided in cfg
            if (!cfg.mensagem && saved.mensagem) cfg.mensagem = saved.mensagem;
            if (!cfg.mediaUrl && saved.mediaUrl) cfg.mediaUrl = saved.mediaUrl;
            if (!cfg.mimetype && saved.mimetype) cfg.mimetype = saved.mimetype;
            if (!cfg.lote && saved.lote) cfg.lote = saved.lote;
            if (!cfg.intervaloSegundos && saved.intervaloSegundos) cfg.intervaloSegundos = saved.intervaloSegundos;
            if (!cfg.cicloSegundos && saved.cicloSegundos) cfg.cicloSegundos = saved.cicloSegundos;
          } catch (e) {
            console.warn(`[disparos/listas] falha ao ler arquivo ${arquivo}:`, e);
            contatos = [];
          }
        } else {
          contatos = [];
        }
      }

      // normalize contatos para array de objetos { numero, nome }
      contatos = (contatos||[]).map(c => {
        if (typeof c === 'string') return { numero: c };
        return { numero: c.numero || c.numeroNormalized || c.id || c.contact || '', nome: c.nome || c.pushname || '' };
      }).filter(c => c.numero);

      if (contatos.length === 0) {
        console.log(`[disparos/listas] lista ${nome} sem contatos — pulando.`);
        continue;
      }

      // configurar fluxo da lista
      listasFluxos[nome] = {
        rodando: true,
        pausado: false,
        stopRequested: false,
        enviadosSet: new Set(),
        params: {
          mensagem: cfg.mensagem || '',
          mediaUrl: cfg.mediaUrl || null,
          mimetype: cfg.mimetype || null,
          lote: Math.max(1, lote),
          intervaloSegundos: Math.max(MIN_INTERVAL_MSG, intervaloSegundos),
          cicloSegundos: Math.max(MIN_CYCLE_SECONDS, cicloSegundos)
        }
      };

      // executar lista (não await loop se sequential=false)
      const runner = runList(nome, contatos, listasFluxos[nome]);
      if (sequential) {
        await runner;
      } else {
        // dispara mas não espera
        runner.catch(err => console.error('[disparos/listas] runner erro:', err));
      }
    }
  })();

});

/**
 * runList: função que executa o envio para uma lista (fluxo isolado)
 * retorna Promise que resolve quando a lista terminar ou for parada
 */
async function runList(nome, contatos, state) {
  console.log(`[disparos/listas] runList iniciado: ${nome} (contatos=${contatos.length})`);
  const params = state.params;

  try {
    while (!state.stopRequested && state.rodando) {
      // filtrar contatos não enviados
      const pendentes = contatos.filter(c => !state.enviadosSet.has(normalizeNumberToId(c.numero)));
      if (pendentes.length === 0) {
        console.log(`[disparos/listas] ${nome} — nenhum contato pendente. finalizando lista.`);
        break;
      }

      const loteAtual = pendentes.slice(0, params.lote);
      console.log(`[disparos/listas] ${nome} — enviando lote de ${loteAtual.length}`);

      // preparar mídia se presente (baixa/usa uma vez por lote)
      let mediaObj = null;
      if (params.mediaUrl) {
        try {
          // se for caminho local absoluto ou relativo dentro uploads/media -> usar MessageMedia.fromFilePath
          const maybeLocal = String(params.mediaUrl);
          // heurística: se começar com '/' ou com drive windows 'C:\' ou caminho dentro uploads/media
          const looksLocal = maybeLocal.startsWith('/') || maybeLocal.startsWith('.') || maybeLocal.includes(UPLOADS_MEDIA) || /^[a-zA-Z]:\\/.test(maybeLocal);
          if (looksLocal && fs.existsSync(maybeLocal)) {
            // usa caminho local direto
            mediaObj = MessageMedia.fromFilePath(maybeLocal);
            console.log(`[disparos/listas] ${nome} — mídia carregada (local) ${maybeLocal}`);
          } else {
            // tenta tratar como URL
            mediaObj = await downloadMediaAsMessageMedia(maybeLocal, params.mimetype);
            console.log(`[disparos/listas] ${nome} — mídia carregada (remota) ${maybeLocal}`);
          }
        } catch (e) {
          console.warn(`[disparos/listas] ${nome} — falha ao carregar mídia, continuará com texto (erro: ${e.message||e})`);
          mediaObj = null;
        }
      }

      for (const c of loteAtual) {
        if (state.stopRequested || !state.rodando) {
          console.log(`[disparos/listas] ${nome} — stop detectado dentro do lote.`);
          break;
        }

        while (state.pausado && !state.stopRequested && state.rodando) {
          await sleep(1000);
        }

        const to = normalizeNumberToId(c.numero);
        if (!to) {
          console.warn(`[disparos/listas] ${nome} — número inválido: ${c.numero}`);
          continue;
        }

        try {
          const texto = (c.mensagem || params.mensagem || '').toString();
          if (mediaObj) {
            if (texto && texto.length>0) {
              // envia mídia com legenda (caption)
              await client.sendMessage(to, mediaObj, { caption: texto });
            } else {
              await client.sendMessage(to, mediaObj);
            }
          } else {
            if(!texto || texto.trim()==='') {
              console.warn(`[disparos/listas] ${nome} — sem texto e sem mídia para ${to}, pulando.`);
              historico.push({ lista: nome, numero: to, nome: c.nome || '', hora: new Date().toISOString(), status:'pulou_sem_conteudo' });
              state.enviadosSet.add(to);
              continue;
            }
            await client.sendMessage(to, texto);
          }

          console.log(`[disparos/listas] ${nome} -> enviado para ${to}`);
          state.enviadosSet.add(to);
          historico.push({ lista: nome, numero: to, nome: c.nome||'', hora: new Date().toISOString(), status: 'enviado' });

        } catch (err) {
          console.error(`[disparos/listas] ${nome} -> erro ao enviar ${to}:`, err && err.message ? err.message : err);
          historico.push({ lista: nome, numero: to, nome: c.nome||'', hora: new Date().toISOString(), status: 'erro', error: err && err.message ? err.message : String(err) });
        }

        const waitMs = Math.max(MIN_INTERVAL_MSG * 1000, params.intervaloSegundos * 1000);
        await sleep(waitMs);
      } // fim lote

      if (state.stopRequested || !state.rodando) {
        console.log(`[disparos/listas] ${nome} — parada solicitada após lote.`);
        break;
      }

      // verificar se ainda restam contatos
      const pend = contatos.map(c=>normalizeNumberToId(c.numero)).filter(id=>!state.enviadosSet.has(id));
      if (pend.length === 0) {
        console.log(`[disparos/listas] ${nome} — todos enviados. finalizando.`);
        break;
      }

      console.log(`[disparos/listas] ${nome} — lote concluído. aguardando ${params.cicloSegundos} segundos para próximo lote.`);
      let elapsed = 0;
      const step = 1000;
      while (elapsed < params.cicloSegundos * 1000 && !state.stopRequested && state.rodando) {
        if (!state.pausado) {
          await sleep(step);
          elapsed += step;
        } else {
          await sleep(1000);
        }
      }

      if (state.stopRequested || !state.rodando) {
        console.log(`[disparos/listas] ${nome} — stop durante espera entre ciclos.`);
        break;
      }

      console.log(`[disparos/listas] ${nome} — iniciando próximo lote.`);
    } // fim while lista
  } catch (err) {
    console.error(`[disparos/listas] ${nome} -> erro fatal no runner:`, err);
    historico.push({ lista: nome, hora: new Date().toISOString(), status:'erro_fatal', error: err && err.message ? err.message : String(err) });
  } finally {
    // marcar finalizado
    if (listasFluxos[nome]) {
      listasFluxos[nome].rodando = false;
      listasFluxos[nome].pausado = false;
      listasFluxos[nome].stopRequested = false;
    }
    console.log(`[disparos/listas] ${nome} finalizado.`);
  }
}

/* Controles por lista */
router.post('/listas/:nome/pausar', (req, res) => {
  const nome = req.params.nome;
  const st = listasFluxos[nome];
  if (!st) return res.status(404).json({ ok:false, msg:'Fluxo não encontrado' });
  st.pausado = true;
  return res.json({ ok:true, msg:'Pausado' });
});
router.post('/listas/:nome/retomar', (req, res) => {
  const nome = req.params.nome;
  const st = listasFluxos[nome];
  if (!st) return res.status(404).json({ ok:false, msg:'Fluxo não encontrado' });
  st.pausado = false;
  return res.json({ ok:true, msg:'Retomado' });
});
router.post('/listas/:nome/parar', (req, res) => {
  const nome = req.params.nome;
  const st = listasFluxos[nome];
  if (!st) return res.status(404).json({ ok:false, msg:'Fluxo não encontrado' });
  st.stopRequested = true;
  st.rodando = false;
  return res.json({ ok:true, msg:'Parada solicitada' });
});

/* Status geral das listas */
router.get('/listas/status', (req, res) => {
  const out = {};
  for (const k of Object.keys(listasFluxos)) {
    out[k] = {
      rodando: listasFluxos[k].rodando,
      pausado: listasFluxos[k].pausado,
      stopRequested: listasFluxos[k].stopRequested,
      enviados: listasFluxos[k].enviadosSet.size,
      params: listasFluxos[k].params
    };
  }
  return res.json({ ok:true, status: out, historicoTail: historico.slice(-200) });
});

/* -------------------------
  Rotas originais de controle (mantidas)
-------------------------*/
router.post("/pausar", (req, res) => {
  if (!fluxoRodando) {
    return res.json({ ok: false, msg: "Nenhum fluxo ativo para pausar." });
  }
  pausado = true;
  console.log("[disparos] /pausar chamado — pausado = true");
  return res.json({ ok: true, msg: "Fluxo pausado." });
});
router.post("/retomar", (req, res) => {
  if (!fluxoRodando && !pausado) {
    return res.json({ ok: false, msg: "Nenhum fluxo pausado para retomar." });
  }
  pausado = false;
  console.log("[disparos] /retomar chamado — pausado = false");
  return res.json({ ok: true, msg: "Fluxo retomado." });
});
router.post("/parar", (req, res) => {
  console.log("[disparos] /parar chamado — solicitando parada imediata.");
  stopRequested = true;
  return res.json({ ok: true, msg: "Parada solicitada." });
});
router.post("/limpar", (req, res) => {
  fluxoRodando = false;
  pausado = false;
  stopRequested = false;
  enviadosSet.clear();
  historico = [];
  fluxoParams = null;
  console.log("[disparos] /limpar chamado — estado completamente reiniciado.");
  return res.json({ ok: true, msg: "Fluxo e histórico limpos." });
});
router.post("/limpar-historico", (req, res) => {
  historico = [];
  console.log("[disparos] /limpar-historico chamado — histórico limpo.");
  return res.json({ ok: true, msg: "Histórico limpo." });
});
router.get("/status", (req, res) => {
  return res.json({
    fluxoRodando,
    pausado,
    stopRequested,
    enviados: enviadosSet.size,
    params: fluxoParams || {}
  });
});
router.get("/historico", (req, res) => {
  return res.json(historico.slice(-1000)); // retorna até 1000 registros recentes
});

/**
 * DELETE /disparos/listas/:nome/excluir
 * Remove o arquivo JSON da lista e limpa o fluxo da memória
 */
router.delete('/listas/:nome/excluir', (req, res) => {
  const nome = req.params.nome;
  const filePath = path.join(UPLOADS_LISTAS, `${nome}.json`);

  // 1️⃣ remove o arquivo JSON
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
      console.log(`[disparos] Lista ${nome} removida do disco.`);
    } catch (err) {
      console.error(`[disparos] Erro ao excluir arquivo da lista ${nome}:`, err);
      return res.status(500).json({ ok:false, msg:'Erro ao excluir arquivo da lista.' });
    }
  } else {
    console.log(`[disparos] Arquivo da lista ${nome} não existe.`);
  }

  // 2️⃣ remove fluxo da memória (se estiver rodando)
  if (listasFluxos[nome]) {
    listasFluxos[nome].stopRequested = true;
    listasFluxos[nome].rodando = false;
    delete listasFluxos[nome];
    console.log(`[disparos] Fluxo da lista ${nome} removido da memória.`);
  }

  return res.json({ ok:true, msg:`Lista ${nome} excluída com sucesso!` });
});

module.exports = {
  router,
  conectarCliente
};
