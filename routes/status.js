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
        clientPronto: false,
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
        clientPronto: false,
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
          clientPronto: false,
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
          clientPronto: false,
          totalChats: 0,
          totalGrupos: 0,
          mensagem: "Chats ainda estão sincronizando"
        });
      }

      const grupos = chats.filter(c => c && c.isGroup);

      res.json({
        status: "ok",
        conectado: true,
        clientPronto: true,
        totalChats: chats.length,
        totalGrupos: grupos.length,
        info: {
          pushname: client.info?.pushname || null,
          wid: client.info?.wid || null,
          plataforma: client.info?.platform || null
        }
      });
    } catch (err) {
      // Capturar o erro 't' genérico e outros erros de sincronização
      const errorMsg = err?.message || String(err) || 'Erro desconhecido';
      
      // Erros comuns durante inicialização/sincronização - não logar
      const ignoredErrors = ['Timeout', 'detached', 'destroyed', 't', 'Target closed', 'Execution context'];
      const shouldLog = !ignoredErrors.some(e => errorMsg.includes(e));
      
      if (shouldLog) {
        console.error("Erro ao buscar status:", errorMsg);
      }
      
      // Se for erro 't' ou similar, retornar status de carregamento
      if (errorMsg === 't' || errorMsg.includes('context') || errorMsg.includes('Target')) {
        return res.json({
          status: "carregando",
          conectado: false,
          clientPronto: false,
          totalChats: 0,
          totalGrupos: 0,
          mensagem: "WhatsApp ainda sincronizando, aguarde..."
        });
      }
      
      res.json({
        status: "erro",
        conectado: false,
        clientPronto: false,
        totalChats: 0,
        totalGrupos: 0,
        mensagem: "Erro ao buscar informações. Cliente pode não estar pronto."
      });
    }
  });

  return router;
};
