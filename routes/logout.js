const express = require('express');
const router = express.Router();

module.exports = (desligarBot, limparSessao) => {
  router.post('/', async (req, res) => {
    try {
      console.log("[Logout] Desconectando bot...");
      if (typeof desligarBot === 'function') {
        desligarBot();
      }
      
      console.log("[Logout] Limpando sessão do WhatsApp...");
      if (typeof limparSessao === 'function') {
        await limparSessao();
      }
      
      console.log("[Logout] Destruindo sessão do usuário...");
      if (req.session) {
        req.session.destroy((err) => {
          if (err) {
            console.error("[Logout] Erro ao destruir sessão:", err);
            // Enviar resposta mesmo com erro na destruição
            return res.json({ ok: true, message: 'Logout realizado (com aviso)' });
          }
          // Sessão destruída com sucesso
          return res.json({ ok: true, message: 'Logout realizado com sucesso' });
        });
      } else {
        return res.json({ ok: true, message: 'Logout realizado com sucesso' });
      }
    } catch (err) {
      console.error("[Logout] Erro geral:", err);
      // Retornar sucesso mesmo com erro para garantir redirecionamento
      return res.json({ ok: true, message: 'Logout realizado (com erro)' });
    }
  });

  router.get('/', (req, res) => {
    res.redirect('/login');
  });

  return router;
};
