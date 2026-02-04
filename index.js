const express = require('express');
const session = require('express-session');
const app = express();
const port = 3000;

const qrcodeTerminal = require('qrcode-terminal');
const rimraf = require('rimraf');
const { Client, LocalAuth } = require('whatsapp-web.js');
const puppeteer = require('puppeteer');
require('dotenv').config();
const path = require('path');

// 🔒 Middleware de proteção
const { protegerRota } = require('./middlewares');

// ==================================================================
// 🔗 BANCO DE DADOS
// ==================================================================
const pool = require('./db');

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
  if (botAtivo) return console.log("⛔ Já existe um bot ativo.");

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

  // ===================================================
  // 📲 QR CODE
  // ===================================================
  client.on('qr', qr => {
    console.log("📲 QR Code gerado! Escaneie:");
    qrcodeTerminal.generate(qr, { small: true });
  });

  // ===================================================
  // 🔄 LOADING SCREEN (QR escaneado, sincronizando)
  // ===================================================
  client.on('loading_screen', (percent, message) => {
    console.log(`🔄 Carregando: ${percent}% - ${message}`);
  });

  // ===================================================
  // 🔐 AUTHENTICATED (QR foi escaneado com sucesso)
  // ===================================================
  client.on('authenticated', () => {
    console.log("🔐 Autenticado! Aguardando sincronização...");
  });

  // ===================================================
  // ✅ READY (PATCH CRÍTICO AQUI)
  // ===================================================
  client.on('ready', async () => {
    console.log("✅ Bot conectado com sucesso!");
    clientPronto = true;
    reconectando = false;

    // Aguardar um pouco para garantir que o cliente está totalmente pronto
    await new Promise(resolve => setTimeout(resolve, 1000));

    // 🔥 PATCH DEFINITIVO CONTRA markedUnread
    try {
      const page = client.pupPage;

      await page.evaluate(() => {
        if (window.WWebJS && window.WWebJS.sendSeen) {
          window.WWebJS.sendSeen = async () => {};
        }
      });

      console.log("🛡️ Patch sendSeen aplicado com sucesso");
    } catch (err) {
      const errorMsg = err?.message || err?.toString() || 'Erro desconhecido ao aplicar patch';
      console.error("❌ Erro ao aplicar patch sendSeen:", errorMsg);
    }

    // 🔗 CONECTAR DISPAROS
    try {
      disparos.conectarCliente(client);
      console.log("🔗 Disparos conectado ao Client principal.");
    } catch (err) {
      const errorMsg = err?.message || err?.toString() || 'Erro desconhecido ao conectar disparos';
      console.error("❌ Erro ao conectar disparos:", errorMsg);
    }

    // 📦 CARREGAR GRUPOS (com timeout e melhor tratamento de erro)
    // Aguardar 10 segundos antes de tentar carregar grupos (WhatsApp precisa sincronizar)
    setTimeout(async () => {
      if (client && typeof client.getChats === 'function') {
        const chatsTimeout = setTimeout(() => {
          console.warn("⚠️ Timeout ao carregar chats (60s). Pulando carregamento de grupos.");
          gruposStore.lista = [];
        }, 60000);

        try {
          console.log("[Carregamento] Iniciando getChats() com timeout de 60s...");
          const chats = await Promise.race([
            client.getChats(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 60000))
          ]);
          
          clearTimeout(chatsTimeout);
          
          if (chats && Array.isArray(chats)) {
            console.log(`📊 Total de chats carregados: ${chats.length}`);
            
            // Debug: mostrar tipos de chat
            let dms = 0, grupos = 0;
            chats.forEach(c => {
              if (c?.isGroup) grupos++;
              else dms++;
            });
            console.log(`  └─ DMs: ${dms}, Grupos: ${grupos}`);
            
            const gruposFiltered = chats.filter(c => c?.isGroup);
            gruposStore.lista = gruposFiltered;
            console.log(`📦 ${gruposStore.lista.length} grupo(s) carregados com sucesso.`);
          } else {
            gruposStore.lista = [];
            console.warn("⚠️ getChats retornou dados inválidos:", typeof chats, Array.isArray(chats));
          }
        } catch (err) {
          clearTimeout(chatsTimeout);
          const errorMsg = err?.message || err?.toString() || 'Erro desconhecido';
          console.error(`❌ Erro ao carregar chats: ${errorMsg}`);
          
          // Se for erro 't', tentar novamente após 5 segundos
          if (errorMsg === 't') {
            console.warn("⚠️ WhatsApp ainda sincronizando (erro 't'). Tentando novamente em 5s...");
            setTimeout(async () => {
              if (client && typeof client.getChats === 'function') {
                try {
                  const chats = await client.getChats();
                  if (chats && Array.isArray(chats)) {
                    console.log(`📊 Total de chats (2ª tentativa): ${chats.length}`);
                    gruposStore.lista = chats.filter(c => c?.isGroup);
                    console.log(`📦 ${gruposStore.lista.length} grupo(s) carregados com sucesso (2ª tentativa).`);
                  }
                } catch (err2) {
                  console.warn("⚠️ Grupos não disponíveis ainda. Use 'Ligar Bot' para recarregar.");
                  gruposStore.lista = [];
                }
              }
            }, 5000);
          } else {
            console.error("❌ Erro ao carregar grupos:", errorMsg);
            gruposStore.lista = [];
          }
        }
      }
    }, 10000); // Delay de 10 segundos
  });

  // ===================================================
  // 🔌 DISCONNECTED
  // ===================================================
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
  if (!botAtivo) {
    // Se já existe um cliente, apenas reativar
    if (client) {
      console.log("[Bot] Reativando bot com cliente existente...");
      botAtivo = true;
      clientPronto = true;
      
      // Recarregar grupos ao reativar
      if (client && typeof client.getChats === 'function') {
        const chatsTimeout = setTimeout(() => {
          console.warn("⚠️ Timeout ao recarregar grupos (60s).");
          gruposStore.lista = [];
        }, 60000);

        client.getChats()
          .then(chats => {
            clearTimeout(chatsTimeout);
            if (chats && Array.isArray(chats)) {
              const grupos = chats.filter(c => c?.isGroup);
              gruposStore.lista = grupos;
              console.log(`📦 ${gruposStore.lista.length} grupo(s) recarregados com sucesso.`);
            } else {
              gruposStore.lista = [];
              console.warn("⚠️ getChats retornou dados inválidos ao recarregar");
            }
          })
          .catch(err => {
            clearTimeout(chatsTimeout);
            const errorMsg = err?.message || err?.toString() || 'Erro desconhecido';
            console.error("❌ Erro ao recarregar grupos:", errorMsg);
            gruposStore.lista = [];
          });
      }
    } else {
      // Criar novo cliente
      criarClient();
    }
  }
}

function desligarBot() {
  console.log("[Bot] Desligando bot...");
  // Apenas marcar como desligado, sem destruir o cliente
  botAtivo = false;
  clientPronto = false;
  reconectando = false;
  console.log("[Bot] Bot desligado (cliente mantido para reconexão)");
}

function isAtivo() {
  return botAtivo;
}

function getClient() {
  return client;
}

// Função para destruir completamente o cliente (usado apenas no logout)
function destruirClienteCompleto() {
  console.log("[Bot] Destruindo cliente completamente...");
  if (client) {
    try { 
      client.destroy(); 
      console.log("[Bot] Cliente destruído");
    } catch (err) { 
      console.error("[Bot] Erro ao destruir cliente:", err.message);
    }
  }
  botAtivo = false;
  clientPronto = false;
  reconectando = false;
  client = null;
  console.log("[Bot] Cliente destruído e limpo com sucesso");
}

// ==================================================================
// 🧩 MIDDLEWARES
// ==================================================================
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(express.static('public'));

app.use(session({
  secret: process.env.SESSION_SECRET || 'supersecret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000, // 24 horas
    httpOnly: true,
    secure: false // true apenas se usar HTTPS
  }
}));

// REMOVER CSP
app.use((req, res, next) => {
  res.removeHeader("Content-Security-Policy");
  next();
});

// ==================================================================
// 🔒 ROTAS PROTEGIDAS (VIEWS)
// ==================================================================
app.get('/dashboard', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'dashboard.html'))
);

app.get('/disparos', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'disparos.html'))
);

app.get('/chatbots', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'chatbots.html'))
);

app.get('/leads', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'leads.html'))
);

app.get('/links', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'links.html'))
);

app.get('/grupos-ui', protegerRota, (_, res) =>
  res.sendFile(path.join(__dirname, 'views', 'index.html'))
);

// ==================================================================
// 📂 ROTAS BACKEND
// ==================================================================
const diagnosticoRoute = require('./routes/diagnostico');
const loginRoute = require('./routes/login');
const botRoute = require('./routes/bot');
const linksRoute = require('./routes/links');
const gruposRoute = require('./routes/grupos');
const mensagemRoute = require('./routes/mensagens');
const leadsRoute = require('./routes/leads');
const chatbotRoute = require('./routes/chatbot');
const statusRoutes = require("./routes/status")(getClient);
const logoutRoute = require('./routes/logout');

app.use('/disparos', disparos.router);
app.use('/chatbot', chatbotRoute);
app.use('/', diagnosticoRoute(getClient, () => clientPronto));
app.use("/api", statusRoutes);

app.use('/login', loginRoute(getClient, ligarBot));

app.use('/bot', botRoute(
  ligarBot,
  desligarBot,
  criarClient,
  getClient,
  isAtivo,
  () => clientPronto,
  limparSessao,
  gruposStore
));

app.use('/api/grupos', gruposRoute(getClient, gruposStore, () => clientPronto));
app.use('/mensagem', mensagemRoute(getClient, isAtivo, () => clientPronto));
app.use('/leads', leadsRoute(getClient, () => clientPronto));
app.use('/links', linksRoute);

app.use('/logout', logoutRoute(destruirClienteCompleto, limparSessao));

app.get('/', (req, res) => res.redirect('/login'));

// ==================================================================
// 🟢 INICIAR SERVIDOR
// ==================================================================
app.listen(port, () => {
  console.log(`🟢 Servidor rodando em http://localhost:${port}`);
  
  // 🚀 Iniciar bot automaticamente ao subir o servidor
  console.log("🚀 Iniciando bot automaticamente...");
  setTimeout(() => {
    ligarBot();
  }, 2000);
});
