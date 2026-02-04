// routes/bot.js
const express = require('express');

module.exports = (
  ligarBot,
  desligarBot,
  criarClient,
  getClient,
  isAtivo,
  isClientPronto,
  limparSessao,
  gruposStore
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

  // ---------------------------------------------------
  // 🔄 ATUALIZAR DADOS (FORÇAR RELOAD DE GRUPOS/CHATS)
  // ---------------------------------------------------
  router.post('/atualizar-dados', async (req, res) => {
    try {
      const client = getClient();
      
      if (!client) {
        return res.status(400).json({ 
          ok: false, 
          error: "Cliente não está conectado" 
        });
      }

      if (!isClientPronto()) {
        return res.status(400).json({ 
          ok: false, 
          error: "Cliente ainda não está pronto. Aguarde a sincronização." 
        });
      }

      console.log("[Bot] Forçando atualização de grupos/chats...");
      
      // Buscar chats com timeout de 90 segundos para garantir carregamento completo
      const chatsPromise = client.getChats();
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Timeout')), 90000)
      );

      let chats = await Promise.race([chatsPromise, timeoutPromise]);
      
      // Se retornar muito poucos grupos, tentar novamente após 5s
      let gruposCount = (chats?.filter(c => c?.isGroup) || []).length;
      if (gruposCount < 100 && gruposCount > 0) {
        console.warn(`⚠️ [Bot] Apenas ${gruposCount} grupos carregados. Tentando novamente em 5s...`);
        
        await new Promise(resolve => setTimeout(resolve, 5000));
        
        try {
          chats = await Promise.race([
            client.getChats(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 60000))
          ]);
          gruposCount = (chats?.filter(c => c?.isGroup) || []).length;
          console.log(`📊 [Bot] 2ª tentativa: ${gruposCount} grupos`);
        } catch (retryErr) {
          console.warn(`⚠️ [Bot] 2ª tentativa falhou: ${retryErr.message}`);
        }
      }
      
      if (!Array.isArray(chats)) {
        return res.status(500).json({ 
          ok: false, 
          error: "Erro ao buscar chats" 
        });
      }

      console.log(`[Bot] Total de chats retornados: ${chats.length}`);
      
      const grupos = chats.filter(c => c && c.isGroup);
      
      // Atualizar gruposStore
      if (gruposStore) {
        gruposStore.lista = grupos;
        console.log(`[Bot] gruposStore atualizado com ${grupos.length} grupos.`);
      }
      
      console.log(`[Bot] ${grupos.length} grupos atualizados.`);

      return res.status(200).json({
        ok: true,
        totalChats: chats.length,
        totalGrupos: grupos.length,
        message: "Dados atualizados com sucesso"
      });

    } catch (err) {
      console.error("Erro ao atualizar dados:", err);
      return res.status(500).json({ 
        ok: false, 
        error: "Erro ao atualizar dados: " + (err.message || 'Desconhecido') 
      });
    }
  });

  return router;
};
