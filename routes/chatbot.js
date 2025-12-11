// routes/chatbot.js
const express = require('express');
const router = express.Router();

const clientPool = require('../services/clientPool');
const chatbotManager = require('../services/chatbotManager');
const chatbotRunner = require('../services/chatbotRunner');

// SALVAR fluxo (numero + nomeFluxo)
router.post('/salvar', (req, res) => {
  const { numero, nomeFluxo, blocos, inicial } = req.body;
  if (!numero || !nomeFluxo || !Array.isArray(blocos)) {
    return res.status(400).json({ ok:false, erro:'numero, nomeFluxo e blocos são obrigatórios' });
  }

  const passos = chatbotManager.blocosParaPassos(blocos);
  const valido = chatbotManager.validarFluxo(passos, inicial);
  if (!valido.ok) return res.status(400).json({ ok:false, erro:'Fluxo inválido', detalhes: valido.erros });

  chatbotManager.setFluxo(numero, nomeFluxo, { passos, inicial });
  res.json({ ok:true, mensagem:'Fluxo salvo com sucesso' });
});

// CARREGAR
router.get('/carregar', (req, res) => {
  const { numero, nomeFluxo } = req.query;
  if (!numero || !nomeFluxo) return res.status(400).json({ erro:'numero e nomeFluxo obrigatórios' });
  const fluxo = chatbotManager.getFluxo(numero, nomeFluxo);
  if (!fluxo) return res.status(404).json({ erro:'Fluxo não encontrado' });
  res.json({ fluxo });
});

// LISTAR fluxos
router.get('/listar', (req, res) => {
  const { numero } = req.query;
  if (!numero) return res.status(400).json({ erro:'numero obrigatório' });
  const lista = chatbotManager.listarFluxos(numero);
  res.json({ fluxos: lista });
});

// INICIAR
router.post('/iniciar-fluxo', async (req, res) => {
  const { numero, nomeFluxo } = req.body;
  if (!numero || !nomeFluxo) return res.status(400).json({ erro:'numero e nomeFluxo obrigatórios' });

  const fluxo = chatbotManager.getFluxo(numero, nomeFluxo);
  if (!fluxo) return res.status(404).json({ erro:'Fluxo não encontrado' });

  chatbotManager.setAtivo(numero, nomeFluxo);

  try {
    const client = await clientPool.createClient(numero);
    chatbotRunner.attachToClient(numero, client);

    return res.json({
      ok:true,
      mensagem:'Fluxo ativado. Abra o QR para conectar.'
    });

  } catch (err) {
    return res.status(500).json({ ok:false, erro: err.message });
  }
});

// PAUSAR
router.post('/pausar-fluxo', async (req, res) => {
  const { numero } = req.body;
  if (!numero) return res.status(400).json({ erro:'numero obrigatório' });

  chatbotManager.setAtivo(numero, null);
  try { await clientPool.destroyClient(numero); } catch {}

  res.json({ ok:true, mensagem:'Fluxo pausado e client desconectado.' });
});

// SSE para QR / status
router.get('/qr-code-sse/:numero', (req, res) => {
  const numero = req.params.numero;

  if (!numero) return res.status(400).end("numero obrigatório");

  // usar apenas clientPool — ELE JÁ TEM TUDO
  clientPool.attachSse(numero, res);

  // garantir que exista um client para emitir QR
  clientPool.createClient(numero).catch(err => {
    try {
      res.write(`event: error\ndata: "${err.message}"\n\n`);
    } catch {}
  });
});

// EXCLUIR fluxo
router.delete('/excluir', (req, res) => {
  const { numero, nomeFluxo } = req.body;
  if (!numero || !nomeFluxo) return res.status(400).json({ erro:'numero e nomeFluxo obrigatórios' });

  const data = chatbotManager._load(numero); // pega o arquivo
  if (!data.fluxos || !data.fluxos[nomeFluxo]) {
    return res.status(404).json({ erro:'Fluxo não encontrado' });
  }
  delete data.fluxos[nomeFluxo];
  chatbotManager._save(numero, data);

  res.json({ ok:true, mensagem:`Fluxo ${nomeFluxo} excluído` });
});

// LISTAR fluxos com conteúdo
router.get('/listar-completo', (req, res) => {
  const { numero } = req.query;
  if (!numero) return res.status(400).json({ erro:'numero obrigatório' });
  const data = chatbotManager._load(numero);
  res.json({ fluxos: data.fluxos || {} });
});



module.exports = router;
