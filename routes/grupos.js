const express = require('express');
const router = express.Router();

module.exports = (getClient, gruposStore, isClientPronto) => {

  // ===================================================
  // 📤 LISTAR GRUPOS DO CACHE (SEGURO)
  // ===================================================
  router.get('/', (_, res) => {
    try {
      const gruposValidos = Array.isArray(gruposStore.lista)
        ? gruposStore.lista.filter(g =>
            g &&
            g.id &&
            typeof g.id._serialized === 'string' &&
            typeof g.name === 'string'
          )
        : [];

      console.log(`📤 [GRUPOS] Enviando ${gruposValidos.length} grupo(s) para o painel.`);

      return res.json(
        gruposValidos.map(g => ({
          id: g.id._serialized,
          nome: g.name
        }))
      );

    } catch (err) {
      console.error('❌ [GRUPOS] Erro ao listar grupos:', err.message);
      return res.status(500).json({ error: 'Erro ao listar grupos.' });
    }
  });

  // ===================================================
  // 🔄 ATUALIZAR GRUPOS (BLINDADO CONTRA markedUnread)
  // ===================================================
  router.get('/atualizar', async (_, res) => {
    const client = getClient();

    if (!client) {
      return res.status(400).json({ error: 'Bot não está iniciado.' });
    }

    if (!isClientPronto()) {
      return res.status(503).json({ error: 'WhatsApp ainda está carregando.' });
    }

    if (!client.pupPage) {
      return res.status(503).json({ error: 'Cliente WhatsApp ainda não está pronto (página).' });
    }

    let chats = [];

    try {
      console.log("[Grupos] Iniciando getChats() com timeout de 90s...");
      
      // Buscar chats com timeout de 90 segundos
      const chatsPromise = client.getChats();
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Timeout')), 90000)
      );
      
      chats = await Promise.race([chatsPromise, timeoutPromise]);
      
      console.log(`[Grupos] Total de chats retornados: ${chats.length}`);
      
      // Se retornar muito poucos grupos, tentar novamente após 5s
      let gruposCount = (chats?.filter(c => c?.isGroup) || []).length;
      if (gruposCount < 100 && gruposCount > 0) {
        console.warn(`⚠️ [Grupos] Apenas ${gruposCount} grupos na 1ª tentativa. Tentando novamente em 5s...`);
        
        await new Promise(resolve => setTimeout(resolve, 5000));
        
        try {
          const chatsRetry = await Promise.race([
            client.getChats(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 60000))
          ]);
          gruposCount = (chatsRetry?.filter(c => c?.isGroup) || []).length;
          console.log(`[Grupos] 2ª tentativa: ${gruposCount} grupos`);
          chats = chatsRetry; // Use the retry result
        } catch (retryErr) {
          console.warn(`⚠️ [Grupos] 2ª tentativa falhou: ${retryErr.message}`);
        }
      }
      
    } catch (err) {
      console.error('❌ [GRUPOS] Erro crítico em getChats:', err.message);

      // ⚠️ NÃO quebra o sistema — mantém cache antigo
      return res.status(200).json({
        status: 'Falha temporária ao atualizar. Cache anterior mantido.',
        total: Array.isArray(gruposStore.lista) ? gruposStore.lista.length : 0
      });
    }

    const gruposValidos = [];

    for (const chat of chats) {
      if (
        chat &&
        chat.isGroup === true &&
        typeof chat.name === 'string' &&
        chat.id &&
        typeof chat.id._serialized === 'string'
      ) {
        gruposValidos.push(chat);
      }
    }

    gruposStore.lista = gruposValidos;

    console.log(`✅ [GRUPOS] Grupos atualizados com sucesso: ${gruposValidos.length}`);

    return res.json({
      status: 'Grupos atualizados com sucesso!',
      total: gruposValidos.length
    });
  });

  // ===================================================
  // 🧭 STATUS DO CACHE
  // ===================================================
  router.get('/status', (_, res) => {
    const pronto = Array.isArray(gruposStore.lista) && gruposStore.lista.length > 0;

    console.log(`[GRUPOS] Cache ${pronto ? 'pronto' : 'ainda vazio'}.`);

    return res.json({ pronto });
  });

  return router;
};
