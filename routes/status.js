// routes/status.js
const express = require("express");
const router = express.Router();

module.exports = (getClient) => {
  router.get("/status", async (req, res) => {
    const client = getClient();

    if (!client) {
      return res.json({
        status: "erro",
        conectado: false,
        totalChats: 0,
        totalGrupos: 0
      });
    }

    try {
      const chats = await client.getChats();
      const grupos = chats.filter(c => c.isGroup);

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
      console.error("Erro ao buscar status:", err);
      res.json({
        status: "erro",
        conectado: false,
        totalChats: 0,
        totalGrupos: 0
      });
    }
  });

  return router;
};
