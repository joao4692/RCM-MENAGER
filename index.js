const express = require('express');
const app = express();
const port = 3000;

const qrcodeTerminal = require('qrcode-terminal');
const rimraf = require('rimraf');
const { Client, LocalAuth } = require('whatsapp-web.js');
const puppeteer = require('puppeteer');

require('dotenv').config();

// ==================================================================
// 🔗 BANCO DE DADOS
// ==================================================================
const pool = require('./db'); // importa o db.js

// Teste de conexão ao banco
pool.query('SELECT NOW()')
  .then(res => console.log("📦 Banco conectado:", res.rows[0]))
  .catch(err => console.error("❌ Erro ao conectar banco:", err));

// ==================================================================
// 🔧 VARIÁVEIS GLOBAIS
// ==================================================================
let client = null;
let clientPronto = false;
let botAtivo = false;
let reconectando = false;

const gruposStore = { lista: [] };

// ==================================================================
// 🔗 IMPORTAÇÃO DO DISPAROS
// ==================================================================
const disparos = require('./routes/disparos');

// ==================================================================
// 🧹 LIMPAR SESSÃO
// ==================================================================
async function limparSessao() {
  console.log("🧹 Limpando sessão...");
  if (client) {
    try { await client.destroy(); } catch {}
  }
  await new Promise((resolve, reject) => {
    rimraf('./.wwebjs_auth', err => {
      if (err) return reject(err);
      rimraf('./.wwebjs_cache', err2 => {
        if (err2) return reject(err2);
        resolve();
      });
    });
  });
  console.log("✨ Sessão apagada com sucesso.");
}

// ==================================================================
// 🚀 CRIAR CLIENTE WHATSAPP
// ==================================================================
function criarClient() {
  if (botAtivo) {
    console.log("⛔ Já existe um bot ativo.");
    return;
  }

  console.log("\n🚀 Iniciando cliente WhatsApp...\n");

  client = new Client({
    authStrategy: new LocalAuth({ clientId: "zapbot-main" }),
    puppeteer: {
      executablePath: puppeteer.executablePath(),
      headless: "new",
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-cache',
        '--disable-application-cache',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-zygote'
      ]
    }
  });

  botAtivo = true;
  clientPronto = false;

  client.on('qr', qr => {
    console.log("📲 QR Code gerado! Escaneie:");
    qrcodeTerminal.generate(qr, { small: true });
  });

  client.on('ready', async () => {
    console.log("✅ Bot conectado com sucesso!");
    clientPronto = true;
    reconectando = false;

    try {
      disparos.conectarCliente(client);
      console.log("🔗 Disparos conectado ao Client principal.");
    } catch (err) {
      console.error("❌ Erro ao conectar disparos:", err.message);
    }

    try {
      const chats = await client.getChats();
      gruposStore.lista = chats.filter(c => c?.isGroup);
      console.log(`📦 ${gruposStore.lista.length} grupo(s) carregados.`);
    } catch (err) {
      console.error("❌ Erro ao carregar grupos:", err.message);
    }
  });

  client.on('disconnected', (reason) => {
    console.log(`⚠️ Bot desconectado: ${reason}`);
    clientPronto = false;

    if (reason === "LOGOUT") {
      console.log("❌ Sessão perdida. Escaneie novamente.");
      botAtivo = false;
      client = null;
      return;
    }

    if (!reconectando) {
      reconectando = true;
      console.log("♻️ Tentando reconectar em 3 segundos...");
      setTimeout(() => {
        botAtivo = false;
        client = null;
        criarClient();
      }, 3000);
    }
  });

  client.initialize();
}

// ==================================================================
// 🔌 CONTROLES DO BOT
// ==================================================================
function ligarBot() {
  if (!botAtivo) criarClient();
}
function desligarBot() {
  if (client) {
    try { client.destroy(); } catch {}
  }
  botAtivo = false;
  clientPronto = false;
  reconectando = false;
}
function isAtivo() { return botAtivo; }
function getClient() { return client; }

// ==================================================================
// 🧩 MIDDLEWARES
// ==================================================================
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(express.static('public'));

// ==================================================================
// 📂 ROTAS
// ==================================================================
const diagnosticoRoute = require('./routes/diagnostico');
const pagesRoute = require('./routes/pages');
const loginRoute = require('./routes/login');
const botRoute = require('./routes/bot');
const linksRoute = require('./routes/links');
const gruposRoute = require('./routes/grupos');
const mensagemRoute = require('./routes/mensagens');
const leadsRoute = require('./routes/leads');
const chatbotRoute = require('./routes/chatbot');
const chatbotRunner = require("./services/chatbotRunner");
const statusRoutes = require("./routes/status")(getClient);

app.use('/disparos', disparos.router);
app.use('/chatbot', chatbotRoute);
app.use('/', diagnosticoRoute(getClient, () => clientPronto));
app.use('/', pagesRoute);
app.use("/api", statusRoutes);

// 🔑 Login recebe getClient e ligarBot
app.use('/login', loginRoute(() => client, ligarBot));

app.use('/bot', botRoute(ligarBot, desligarBot, criarClient, getClient, isAtivo, () => clientPronto, limparSessao));
app.use('/grupos', gruposRoute(getClient, gruposStore, () => clientPronto));
app.use('/mensagem', mensagemRoute(getClient, isAtivo, () => clientPronto));
app.use('/leads', leadsRoute(getClient, () => clientPronto));
app.use('/links', linksRoute);

// 🔑 Página inicial → login
app.get('/', (req, res) => {
  res.redirect('/login.html');
});

// ==================================================================
// 🟢 INICIAR SERVIDOR
// ==================================================================
app.listen(port, () => {
  console.log(`🟢 Servidor rodando em http://localhost:${port}`);
});
