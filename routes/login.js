const express = require('express');
const { toDataURL } = require('qrcode');
const router = express.Router();
const pool = require('../db');
const bcrypt = require('bcrypt');
const path = require("path");

module.exports = (getClient, ligarBot) => {
  const clients = new Set();
  let listenersInstalados = false;
  let clientAtualSSE = null;

  // ===============================================
  // Página de Login (GET /login)
  // ===============================================
  router.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "..", "views", "login.html"));
  });

  function broadcast(data) {
    for (const res of clients) {
      try { res.write(`data: ${data}\n\n`); } catch {}
    }
  }

  function installListenersFor(client) {
    if (!client) return;
    
    // Se já temos listeners instalados para este cliente, não reinstalar
    if (listenersInstalados && clientAtualSSE === client) return;
    
    // Reset do flag se for um cliente diferente
    if (clientAtualSSE !== client) {
      listenersInstalados = false;
    }

    listenersInstalados = true;
    clientAtualSSE = client;

    // Remover listeners antigos para evitar duplicação
    client.removeAllListeners('qr');
    client.removeAllListeners('authenticated');
    client.removeAllListeners('loading_screen');
    client.removeAllListeners('ready');
    client.removeAllListeners('disconnected');

    client.on('qr', async (qr) => {
      try { 
        const qrImage = await toDataURL(qr);
        console.log("[SSE] Enviando QR para clientes...");
        broadcast(qrImage);
      } catch (err) { console.error(err); }
    });

    client.on('authenticated', () => {
      console.log("[SSE] Autenticado! Enviando evento 'authenticated' aos clientes...");
      broadcast('authenticated');
    });

    client.on('loading_screen', (percent, message) => {
      console.log(`[SSE] Carregando: ${percent}% - ${message}`);
      broadcast(`loading:${percent}:${message}`);
    });

    client.on('ready', () => {
      console.log("[SSE] Bot pronto! Enviando evento 'ready' aos clientes...");
      broadcast('ready');
    });

    client.on('disconnected', () => {
      console.log("[SSE] Bot desconectado! Enviando evento 'disconnected' aos clientes...");
      broadcast('disconnected');
      // Reset para permitir reinstalação de listeners no próximo login
      listenersInstalados = false;
      clientAtualSSE = null;
    });
  }

  // ===============================================
  // 🔥 LOGIN (POST para autenticação)
  // ===============================================
  router.post('/', express.json(), async (req, res) => {
    const { email, senha } = req.body;

    if (!email || !senha)
      return res.status(400).json({ ok:false, error: 'Email e senha obrigatórios.' });

    try {
      const result = await pool.query(
        'SELECT id, email, senha_hash FROM usuarios WHERE lower(email) = $1 LIMIT 1',
        [email.toLowerCase()]
      );

      const user = result.rows[0];
      if (!user)
        return res.status(401).json({ ok:false, error:'Email ou senha inválidos.' });

      const match = await bcrypt.compare(senha, user.senha_hash);
      if (!match)
        return res.status(401).json({ ok:false, error:'Email ou senha inválidos.' });

      req.session.userId = user.id;
      req.session.username = user.email;

      // Salvar sessão explicitamente antes de responder
      req.session.save((err) => {
        if (err) {
          console.error("[Login] Erro ao salvar sessão:", err);
        }
      });

      // Reset dos listeners para nova tentativa de conexão
      listenersInstalados = false;
      clientAtualSSE = null;

      console.log(`[Login] Usuário ${email} autenticado. Iniciando bot...`);

      if (typeof ligarBot === 'function') ligarBot();

      return res.json({ ok:true, user:{ id:user.id, email:user.email } });

    } catch (err) {
      console.error("Erro no login:", err);
      return res.status(500).json({ ok:false, error:'Erro interno.' });
    }
  });

  // ===============================================
  // 🔥 ROTA SSE (QR CODE)
  // ===============================================
  router.get('/sse', (req, res) => {
    console.log("[SSE] Nova conexão SSE recebida");
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (res.flushHeaders) res.flushHeaders();

    clients.add(res);
    
    // Heartbeat para manter conexão viva (a cada 30 segundos)
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat\n\n`);
    }, 30000);
    
    req.on('close', () => {
      console.log("[SSE] Conexão SSE encerrada (cliente desconectou)");
      clearInterval(heartbeat);
      clearInterval(interval);
      clients.delete(res);
    });
    
    res.write(`data: aguardando\n\n`);

    let client = getClient();
    if (client) {
      clientAtualSSE = client;
      console.log("[SSE] Cliente obtido. Instalando listeners...");
      if (!listenersInstalados) installListenersFor(client);
    }

    const interval = setInterval(() => {
      client = getClient();
      if (client && clientAtualSSE !== client) {
        clientAtualSSE = client;
        listenersInstalados = false;
        console.log("[SSE] Novo cliente detectado. Reinstalando listeners...");
        installListenersFor(client);
      }
    }, 500);
  });

  // ===============================================
  // Sessão atual
  // ===============================================
  router.get('/me', (req, res) => {
    if (req.session && req.session.userId)
      return res.json({
        ok:true,
        user:{
          id:req.session.userId,
          username:req.session.username
        }
      });

    return res.status(401).json({ ok:false });
  });

  return router;
};
