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
      chats = await client.getChats();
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
