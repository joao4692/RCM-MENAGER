const express = require('express');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

// 🔧 Garante que a pasta uploads exista
const uploadsPath = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsPath)) {
  fs.mkdirSync(uploadsPath);
}

// 🔧 Garante que a pasta de listas exista
const listasPath = path.resolve(__dirname, '../uploads/listas');
if (!fs.existsSync(listasPath)) {
  fs.mkdirSync(listasPath, { recursive: true });
}

let palavrasChaveDinamicas = null;

module.exports = (getClient) => {
  const router = express.Router();

  // ================================================================
  // 🔍 ANÁLISE DE LEADS POR PERÍODO E CATEGORIZAÇÃO DINÂMICA
  // ================================================================
  router.get('/analisar', async (req, res) => {
    console.log('🚀 [LEADS] Rota /analisar acessada');

    const client = getClient();
    if (!client) {
      return res.status(400).json({ sucesso: false, erro: 'Bot não conectado.' });
    }

    const { dataInicio, dataFim } = req.query;
    if (!dataInicio || !dataFim) {
      return res.status(400).json({ sucesso: false, erro: 'Período inválido.' });
    }

    const inicio = new Date(dataInicio).getTime();
    const fim = new Date(dataFim).getTime() + 24 * 60 * 60 * 1000;

    let chats = [];
    try {
      chats = await client.getChats();
    } catch (err) {
      console.error('❌ Erro ao obter chats:', err.message);
      return res.status(500).json({ sucesso: false, erro: 'Falha ao obter os chats.' });
    }

    const palavras = palavrasChaveDinamicas || {};
    const resultadoFinal = {};

    // Cria estrutura inicial das categorias
    Object.keys(palavras).forEach(cat => {
      resultadoFinal[cat] = [];
    });

    // Fallback
    resultadoFinal["NÃO QUALIFICADO"] = [];

    // Processar todos os chats
    for (const chat of chats) {
      try {
        if (!chat || chat.isGroup) continue;

        const mensagens = await chat.fetchMessages({ limit: 50 });

        const recentes = mensagens.filter(msg => {
          if (!msg || !msg.timestamp || msg.fromMe) return false;
          const ts = msg.timestamp * 1000;
          return ts >= inicio && ts <= fim;
        });

        if (recentes.length === 0) continue;

        let categoria = "NÃO QUALIFICADO";
        let msgEncontrada = "";

        for (const msg of recentes) {
          const texto = msg.body.toLowerCase();

          for (const [cat, lista] of Object.entries(palavras)) {
            if (lista.some(p => texto.includes(p))) {
              categoria = cat;
              msgEncontrada = msg.body;
            }
          }
        }

        resultadoFinal[categoria].push({
          numero: chat.id.user || chat.id._serialized,
          nome: chat.name,
          mensagem: msgEncontrada || ""
        });

      } catch (e) {
        console.log("Erro ao processar chat", e.message);
      }
    }

    // 🔥 Criar listas automáticas em JSON
    for (const categoria of Object.keys(resultadoFinal)) {
      const filePath = path.join(listasPath, `${categoria}.json`);
      fs.writeFileSync(filePath, JSON.stringify(resultadoFinal[categoria], null, 2));
    }

    console.log("📂 Listas criadas automaticamente após análise.");

    res.json({ sucesso: true, listas: resultadoFinal });
  });

  // ================================================================
  // 📄 GERAR PDF DO RESULTADO
  // ================================================================
  router.post('/gerar-pdf', express.json(), async (req, res) => {
    const resultado = req.body.resultado;

    if (!Array.isArray(resultado) || resultado.length === 0) {
      return res.status(400).json({ sucesso: false, mensagem: 'Nenhum dado para gerar PDF.' });
    }

    const filePath = path.join(uploadsPath, 'relatorio.pdf');
    const doc = new PDFDocument({ margin: 30 });
    const stream = fs.createWriteStream(filePath);

    doc.pipe(stream);

    doc.fontSize(18).text('Relatório de Análise de Conversas', { align: 'center' }).moveDown();

    resultado.forEach((item, i) => {
      doc
        .fontSize(12)
        .text(`Contato #${i + 1}`, { underline: true })
        .text(`Número: ${item.numero}`)
        .text(`Nome: ${item.nome}`)
        .text(`Categoria: ${item.categoria}`)
        .text(`Mensagem: ${item.mensagem}`)
        .moveDown();
    });

    doc.end();

    stream.on('finish', () => {
      res.download(filePath, 'relatorio.pdf', err => {
        if (err) console.error('❌ Erro ao enviar PDF:', err);
        fs.unlink(filePath, () => {});
      });
    });
  });

  // ================================================================
  // 🧠 DEFINIR E REMOVER PALAVRAS-CHAVE DINÂMICAS
  // ================================================================
  router.post('/palavras-chave', express.json(), (req, res) => {
    if (typeof req.body !== 'object' || !req.body) {
      return res.status(400).json({ erro: 'Formato inválido para palavras-chave.' });
    }

    palavrasChaveDinamicas = req.body;
    console.log('📚 [LEADS] Palavras-chave atualizadas:', palavrasChaveDinamicas);
    res.sendStatus(200);
  });

  router.delete('/palavras-chave/:topico', (req, res) => {
    const topico = req.params.topico;

    if (!topico) {
      return res.status(400).json({ sucesso: false, erro: 'Tópico não informado.' });
    }

    if (!palavrasChaveDinamicas || !palavrasChaveDinamicas[topico]) {
      return res.status(404).json({ sucesso: false, erro: `O tópico "${topico}" não existe.` });
    }

    delete palavrasChaveDinamicas[topico];

    console.log(`🗑 [LEADS] Tópico removido: ${topico}`);
    res.json({ sucesso: true, topicosAtuais: palavrasChaveDinamicas });
  });

  // ================================================================
  // 📂 SISTEMA DE LISTAS — MANUAL E AUTOMÁTICO
  // ================================================================

  // Criar nova lista manual
  router.post('/lista/criar', express.json(), (req, res) => {
    const { nome, descricao } = req.body;

    if (!nome) {
      return res.status(400).json({ sucesso: false, erro: "Nome inválido." });
    }

    const arquivo = path.join(listasPath, `${nome}.json`);
    if (fs.existsSync(arquivo)) {
      return res.status(400).json({ sucesso: false, erro: "Lista já existe." });
    }

    const lista = { nome, descricao: descricao || "", contatos: [] };
    fs.writeFileSync(arquivo, JSON.stringify(lista, null, 2));

    res.json({ sucesso: true, lista });
  });

  // Adicionar contatos
  router.post('/lista/:nome/adicionar', express.json(), (req, res) => {
    const nome = req.params.nome;
    const { contatos } = req.body;

    if (!Array.isArray(contatos)) {
      return res.status(400).json({ sucesso: false, erro: "Contatos inválidos." });
    }

    const arquivo = path.join(listasPath, `${nome}.json`);
    if (!fs.existsSync(arquivo)) {
      return res.status(404).json({ sucesso: false, erro: "Lista não encontrada." });
    }

    const lista = JSON.parse(fs.readFileSync(arquivo));

    contatos.forEach(c => {
      if (c.numero && !lista.contatos.some(x => x.numero === c.numero)) {
        lista.contatos.push(c);
      }
    });

    fs.writeFileSync(arquivo, JSON.stringify(lista, null, 2));

    res.json({ sucesso: true, lista });
  });

  // Listar todas as listas
  router.get('/listas', (req, res) => {
    const arquivos = fs.readdirSync(listasPath);
    const listas = arquivos.map(a => a.replace('.json', ''));
    res.json({ sucesso: true, listas });
  });

  // Obter conteúdo da lista
  router.get('/lista/:nome', (req, res) => {
    const nome = req.params.nome;
    const arquivo = path.join(listasPath, `${nome}.json`);

    if (!fs.existsSync(arquivo)) {
      return res.status(404).json({ sucesso: false, erro: "Lista não encontrada." });
    }

    const lista = JSON.parse(fs.readFileSync(arquivo));
    res.json({ sucesso: true, lista });
  });

  // Baixar lista
  router.get('/lista/:nome/download', (req, res) => {
    const nome = req.params.nome;
    const arquivo = path.join(listasPath, `${nome}.json`);

    if (!fs.existsSync(arquivo)) {
      return res.status(404).json({ sucesso: false, erro: "Lista não encontrada." });
    }

    res.download(arquivo, `${nome}.json`);
  });

  // Excluir lista
  router.delete('/lista/:nome', (req, res) => {
    const nome = req.params.nome;
    const arquivo = path.join(listasPath, `${nome}.json`);

    if (!fs.existsSync(arquivo)) {
      return res.status(404).json({ sucesso: false, erro: "Lista não encontrada." });
    }

    fs.unlinkSync(arquivo);
    res.json({ sucesso: true, mensagem: `Lista "${nome}" removida.` });
  });

  return router;
};
