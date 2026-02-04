const express = require('express');
const path = require('path');
const router = express.Router();
const { protegerRota } = require('../middlewares'); // Importa a proteção de rota

// Rota para a página de login
router.get('/login-page', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'login.html'));
});

// Rota para a dashboard, protegida
router.get('/dashboard', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'dashboard.html'));
});

// Rota para disparos, protegida
router.get('/disparos', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'disparos.html'));
});

// Rota para chatbots, protegida
router.get('/chatbots', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'chatbots.html'));
});

// Rota para leads, protegida
router.get('/leads', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'leads.html'));
});

// Rota para links, protegida
router.get('/links', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'links.html'));
});

// Rota para grupos, protegida
router.get('/grupos', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'index.html'));
});

// Rota para menções, protegida
router.get('/mencoes', protegerRota, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'mencoes.html'));
});

module.exports = router;
