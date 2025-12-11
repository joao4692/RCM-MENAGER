const express = require('express');
const { toDataURL } = require('qrcode');
const router = express.Router();
const pool = require('../db'); // usa o pool centralizado

module.exports = (getClient, ligarBot) => {
  const clients = new Set(); // responses conectados via SSE
  let listenersInstalados = false;

  function broadcast(data) {
    for (const res of clients) {
      res.write(`data: ${data}\n\n`);
    }
  }

  // SSE: envia QR (base64) e status do bot
  router.get('/', async (req, res) => {
    const client = getClient();

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    clients.add(res);
    req.on('close', () => clients.delete(res));

    // Se não há client ainda, informa aguardando
    if (!client) {
      res.write(`data: aguardando\n\n`);
      return;
    }

    // Instala listeners uma única vez
    if (!listenersInstalados) {
      listenersInstalados = true;

      client.on('qr', async (qr) => {
        try {
          const qrImage = await toDataURL(qr);
          broadcast(qrImage); // envia imagem base64 do QR
        } catch (err) {
          console.error('Erro ao converter QR para base64:', err);
        }
      });

      client.on('ready', () => {
        broadcast('ready'); // bot conectado
      });

      client.on('disconnected', (reason) => {
        broadcast('disconnected');
        console.log('[CLIENT] Desconectado:', reason);
      });
    }

    // Estado inicial
    if (client.info) {
      res.write(`data: ready\n\n`);
    } else {
      res.write(`data: aguardando\n\n`);
    }
  });

  // Autenticação: valida no banco e liga o bot
  router.post('/auth', async (req, res) => {
    const { email, senha } = req.body;

    try {
      const result = await pool.query(
        'SELECT * FROM usuarios WHERE email = $1 AND senha_hash = $2',
        [email, senha]
      );

      if (result.rows.length > 0) {
        // Usuário válido → liga o bot para gerar QR
        ligarBot();
        return res.json({ sucesso: true, mensagem: 'Login válido!' });
      } else {
        return res.status(401).json({ sucesso: false, mensagem: 'Email ou senha inválidos.' });
      }
    } catch (err) {
      console.error('Erro no login:', err);
      return res.status(500).json({ sucesso: false, mensagem: 'Erro interno no servidor.' });
    }
  });

  return router;
};
