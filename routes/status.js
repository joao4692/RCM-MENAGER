// routes/status.js
const express = require("express");
const router = express.Router();

module.exports = (getClient) => {
  router.get("/status", async (req, res) => {
    const client = getClient();

    if (!client) {
      return res.json({
        status: "desconectado",
        conectado: false,
        totalChats: 0,
        totalGrupos: 0,
        mensagem: "Cliente WhatsApp não iniciado"
      });
    }

    // Verificar se o cliente está realmente pronto
    const isReady = client.info && client.info.wid;
    
    if (!isReady) {
      return res.json({
        status: "carregando",
        conectado: false,
        totalChats: 0,
        totalGrupos: 0,
        mensagem: "Cliente WhatsApp carregando... Aguarde sincronização."
      });
    }

    try {
      // Validar se o cliente tem a função getChats
      if (typeof client.getChats !== 'function') {
        return res.json({
          status: "carregando",
          conectado: false,
          totalChats: 0,
          totalGrupos: 0,
          mensagem: "Cliente ainda não possui método getChats disponível"
        });
      }

      // Promise com timeout de 8 segundos
      const chatsPromise = client.getChats();
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Timeout ao buscar chats')), 8000)
      );

      const chats = await Promise.race([chatsPromise, timeoutPromise]);
      
      // Validar se chats é um array válido
      if (!Array.isArray(chats)) {
        return res.json({
          status: "carregando",
          conectado: false,
          totalChats: 0,
          totalGrupos: 0,
          mensagem: "Chats ainda estão sincronizando"
        });
      }

      const grupos = chats.filter(c => c && c.isGroup);

      res.json({
        status: "ok",
        conectado: true,
        totalChats: chats.length,
        totalGrupos: grupos.length,
        info: {
          pushname: client.info?.pushname || null,
          wid: client.info?.wid || null,
          plataforma: client.info?.platform || null
        }
      });
    } catch (err) {
      // Evitar logs repetidos de erros de inicialização
      if (!err.message?.includes('Timeout') && !err.message?.includes('detached') && !err.message?.includes('destroyed')) {
        console.error("Erro ao buscar status:", err.message);
      }
      res.json({
        status: "erro",
        conectado: false,
        totalChats: 0,
        totalGrupos: 0,
        mensagem: "Erro ao buscar informações. Cliente pode não estar pronto."
      });
    }
  });

  return router;
};
