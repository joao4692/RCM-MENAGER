// routes/bot.js
const express = require('express');

module.exports = (
  ligarBot,
  desligarBot,
  criarClient,
  getClient,
  isAtivo,
  isClientPronto,
  limparSessao
) => {

  const router = express.Router();

  // ---------------------------------------------------
  // 🔌 LIGAR O BOT MANUALMENTE
  // ---------------------------------------------------
  router.post('/ligar', async (req, res) => {
    try {
      if (isAtivo()) {
        return res.status(200).json({
          status: "O bot já está ativo."
        });
      }

      ligarBot();

      return res.status(200).json({
        status: "Bot iniciado. Aguarde o QR Code no console."
      });

    } catch (err) {
      console.error("Erro ao ligar bot:", err);
      return res.status(500).json({ error: "Erro ao ligar bot." });
    }
  });

  // ---------------------------------------------------
  // 🔌 DESLIGAR O BOT MANUALMENTE
  // ---------------------------------------------------
  router.post('/desligar', async (req, res) => {
    try {
      desligarBot();

      return res.status(200).json({
        status: "Bot desligado com sucesso."
      });

    } catch (err) {
      console.error("Erro ao desligar bot:", err);
      return res.status(500).json({ error: "Erro ao desligar bot." });
    }
  });

  // ---------------------------------------------------
  // 📡 STATUS DO BOT
  // ---------------------------------------------------
  router.get('/status', (req, res) => {
    try {
      const client = getClient();

      const status = {
        botAtivo: isAtivo(),
        clientPronto: isClientPronto(),
        conectado: client?.info?.wid ? true : false
      };

      return res.status(200).json(status);

    } catch (err) {
      console.error("Erro ao obter status:", err);
      return res.status(500).json({ error: "Erro ao obter status do bot." });
    }
  });

  // ---------------------------------------------------
  // 🚪 LOGOUT DO WHATSAPP (APAGA SESSÃO)
  // ---------------------------------------------------
  router.post('/logout', async (req, res) => {
    try {
      await limparSessao();

      return res.status(200).json({
        status: "Sessão removida. Reinicie o bot para gerar um novo QR Code."
      });

    } catch (err) {
      console.error("Erro no logout:", err);
      return res.status(500).json({ error: "Erro ao limpar sessão." });
    }
  });

  return router;
};
