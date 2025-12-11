// services/clientPool.js
// Gerencia múltiplos clients do whatsapp-web.js por "numero".
const { Client, LocalAuth } = require('whatsapp-web.js');
const puppeteer = require('puppeteer');
const EventEmitter = require('events');

const clients = {}; // numero => { client, status, emitter, sseResSet: Set<res> }

// -------------------------------------------------------
// Cria estrutura interna para um número
// -------------------------------------------------------
function _ensure(numero) {
  if (!clients[numero]) {
    clients[numero] = {
      client: null,
      status: "idle",
      emitter: new EventEmitter(),
      sseResSet: new Set()
    };
  }
  return clients[numero];
}

// -------------------------------------------------------
// CRIAR CLIENTE
// -------------------------------------------------------
async function createClient(numero) {
  if (!numero) throw new Error("numero obrigatório");

  const entry = _ensure(numero);

  // se já existe cliente, retorna
  if (entry.client) return entry.client;

  console.log(`🚀 Criando client para ${numero}...`);

  const client = new Client({
    authStrategy: new LocalAuth({ clientId: `zap-${numero}` }),
    puppeteer: {
      executablePath: puppeteer.executablePath(),
      headless: "new",
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-zygote'
      ]
    }
  });

  entry.client = client;
  entry.status = "initializing";

  // -------------------------------------------------------
  // EVENTO: QR
  // -------------------------------------------------------
  client.on("qr", (qr) => {
    console.log(`📲 QR para ${numero}`);

    entry.status = "qr";

    entry.sseResSet.forEach(res => {
      try {
        // envia como string pura (sem JSON.stringify)
        res.write(`event: qr\ndata: ${qr}\n\n`);
      } catch {}
    });
  });

  // -------------------------------------------------------
  // READY
  // -------------------------------------------------------
  client.on("ready", () => {
    console.log(`✅ Client pronto para ${numero}`);

    entry.status = "ready";

    entry.sseResSet.forEach(res => {
      try {
        res.write(`event: ready\ndata: "ready"\n\n`);
      } catch {}
    });
  });

  // -------------------------------------------------------
  // DISCONNECTED
  // -------------------------------------------------------
  client.on("disconnected", reason => {
    console.log(`⚠️ ${numero} desconectado: ${reason}`);

    entry.status = "disconnected";

    entry.sseResSet.forEach(res => {
      try {
        res.write(`event: disconnected\ndata: ${JSON.stringify(reason)}\n\n`);
      } catch {}
    });

    // não removo client automaticamente
  });

  await client.initialize();
  return client;
}

// -------------------------------------------------------
// PEGAR CLIENTE
// -------------------------------------------------------
function getClient(numero) {
  const entry = clients[numero];
  return entry ? entry.client : null;
}

// -------------------------------------------------------
// DESTRUIR CLIENTE
// -------------------------------------------------------
async function destroyClient(numero) {
  const entry = clients[numero];
  if (!entry) return;

  console.log(`🗑 Destruindo client ${numero}...`);

  try {
    if (entry.client) await entry.client.destroy();
  } catch {}

  // Fechar SSE
  entry.sseResSet.forEach(res => {
    try {
      res.write(`event: disconnected\ndata: "destroyed"\n\n`);
      res.end();
    } catch {}
  });

  delete clients[numero];
}

// -------------------------------------------------------
// STATUS
// -------------------------------------------------------
function getStatus(numero) {
  return clients[numero] ? clients[numero].status : "none";
}

// -------------------------------------------------------
// SSE para QR / status / ready
// -------------------------------------------------------
function attachSse(numero, res) {
  const entry = _ensure(numero);

  // headers SSE
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });
  res.write("\n");

  entry.sseResSet.add(res);

  // envia status atual
  res.write(`event: status\ndata: ${JSON.stringify(entry.status)}\n\n`);

  res.on("close", () => {
    try { entry.sseResSet.delete(res); } catch {}
  });
}

// -------------------------------------------------------
module.exports = {
  createClient,
  getClient,
  destroyClient,
  getStatus,
  attachSse,
  _clients: clients
};
