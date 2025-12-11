// routes/links.js
const express = require('express');
const router = express.Router();

// Função para gerar link de WhatsApp
function gerarLink(numero, mensagem) {
  const numeroLimpo = numero.replace(/\D/g, ''); // remove símbolos
  const mensagemCodificada = encodeURIComponent(mensagem);
  return `https://wa.me/${numeroLimpo}?text=${mensagemCodificada}`;
}

// rota principal
router.get('/', (req, res) => {
  res.sendFile('links.html', { root: './public' }); 
});

// rota que gera o link
router.post('/gerar', (req, res) => {
  const { numero, mensagem } = req.body;

  if (!numero || !mensagem) {
    return res.status(400).json({ erro: 'Número e mensagem são obrigatórios.' });
  }

  const link = gerarLink(numero, mensagem);

  res.json({
    status: 'ok',
    link: link
  });
});

module.exports = router;
