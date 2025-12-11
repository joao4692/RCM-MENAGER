// services/chatbotRunner.js
// Controla a execução dos fluxos por número e usuário,
// usando os dados salvos pelo chatbotManager.

const chatbotManager = require('./chatbotManager');

// Estado: por número e por usuário (from)
const userStatePerNumero = {}; // { [numero]: { [from]: { blocoAtual: number | null } } }

// Garante que existe um map de estado pro número
function ensureUserState(numero) {
  if (!userStatePerNumero[numero]) {
    userStatePerNumero[numero] = {};
  }
  return userStatePerNumero[numero];
}

// Envia UM bloco e retorna o ID do próximo bloco (next)
// NÃO decide condição aqui, isso é feito em processarMensagem.
async function enviarBloco(client, to, bloco) {
  if (!bloco) return null;

  const type = bloco.type || 'text';
  const texto = bloco.message || '';

  // delay: apenas espera e segue
  if (type === 'delay') {
    const ms = (bloco.delaySeconds || 5) * 1000;
    await new Promise((resolve) => setTimeout(resolve, ms));
    return bloco.next || null;
  }

  // link: envia o texto normalmente (você pode customizar depois)
  if (type === 'link') {
    if (texto) {
      await client.sendMessage(to, texto);
    }
    return bloco.next || null;
  }

  // text / buttons / list → por enquanto tudo como texto simples
  if (type === 'text' || type === 'buttons' || type === 'list') {
    if (texto) {
      await client.sendMessage(to, texto);
    }
    return bloco.next || null;
  }

  // condition não é enviada aqui
  if (type === 'condition') {
    return bloco.next || null;
  }

  // Qualquer outro tipo
  return bloco.next || null;
}

/**
 * Executa uma cadeia de blocos a partir de startId:
 * - Envia tudo que NÃO é condition (text, delay, link, etc)
 * - Para quando encontra um bloco condition (esperar resposta)
 * - Ou quando não existe próximo
 *
 * Retorna:
 *   - ID do bloco condition onde deve parar, ou
 *   - null se fluxo terminou.
 */
async function executarCadeia(numero, client, from, passos, startId) {
  let currentId = startId;

  while (currentId && passos[currentId]) {
    const bloco = passos[currentId];

    if (bloco.type === 'condition') {
      // Para na condition pra esperar a resposta do usuário
      return currentId;
    }

    const nextId = await enviarBloco(client, from, bloco);

    if (!nextId || !passos[nextId]) {
      // acabou o fluxo
      return null;
    }

    currentId = nextId;
  }

  return null;
}

/**
 * Função principal: chamada sempre que chega mensagem no WhatsApp.
 */
async function processarMensagem(numero, client, msg) {
  const from = msg.from;

  // Se quiser ignorar grupos:
  // if (from.endsWith('@g.us')) return;

  // 1) Descobre qual fluxo está ativo pra esse número
  const nomeFluxoAtivo = chatbotManager.getAtivo(numero);
  if (!nomeFluxoAtivo) {
    // Nenhum fluxo ativo
    return;
  }

  const fluxo = chatbotManager.getFluxo(numero, nomeFluxoAtivo);
  if (!fluxo || !fluxo.passos) {
    return;
  }

  const { passos, inicial } = fluxo;
  if (!inicial || !passos[inicial]) {
    return;
  }

  const userState = ensureUserState(numero);
  if (!userState[from]) {
    userState[from] = { blocoAtual: null };
  }

  const estado = userState[from];

  // 2) Se ainda não temos blocoAtual, começamos a partir do inicial
  if (!estado.blocoAtual) {
    const paradaId = await executarCadeia(numero, client, from, passos, inicial);
    estado.blocoAtual = paradaId; // pode ser null (acabou) ou ID de condition
    return;
  }

  // 3) Já temos um blocoAtual
  const blocoAtual = passos[estado.blocoAtual];
  if (!blocoAtual) {
    // Algo ficou inconsistente. Zera e começa de novo no próximo input.
    estado.blocoAtual = null;
    return;
  }

  // 3.1) Se o bloco atual é uma condition → usar a resposta do usuário
  if (blocoAtual.type === 'condition') {
    const textoUsuario = (msg.body || '').trim();
    const expr = (blocoAtual.expr || '').trim();

    let proximoId = null;

    if (!expr) {
      // Sem expressão: tenta usar nextTrue/nextFalse/next em cascata
      proximoId =
        blocoAtual.nextTrue ||
        blocoAtual.nextFalse ||
        blocoAtual.next ||
        null;
    } else {
      // Regra simples:
      // - se textoUsuario === expr → nextTrue (ou next)
      // - senão → nextFalse (ou next)
      if (textoUsuario === expr) {
        proximoId = blocoAtual.nextTrue || blocoAtual.next || null;
      } else {
        proximoId = blocoAtual.nextFalse || blocoAtual.next || null;
      }
    }

    if (!proximoId || !passos[proximoId]) {
      // não tem próximo válido, encerra fluxo pra esse usuário
      estado.blocoAtual = null;
      return;
    }

    // Continua a partir do próximo bloco
    const paradaId = await executarCadeia(numero, client, from, passos, proximoId);
    estado.blocoAtual = paradaId; // pode ser null ou outro condition
    return;
  }

  // 3.2) Se o blocoAtual NÃO é condition, e o usuário mandou algo,
  // consideramos que ele "reiniciou" a conversa → começa do início de novo.
  const parada = await executarCadeia(numero, client, from, passos, inicial);
  estado.blocoAtual = parada;
}

/**
 * Função chamada pelo clientPool / rotas para conectar o runner ao client.
 */
function attachToClient(numero, client) {
  console.log(`[chatbotRunner] Anexando ao client do número ${numero}`);

  const eventName = 'message';
  const listeners = client.listeners(eventName) || [];
  const jaTem = listeners.some(fn => fn._isChatbotRunnerHandler);

  if (!jaTem) {
    const handler = (msg) => {
      processarMensagem(numero, client, msg)
        .catch(err => console.error('[chatbotRunner] Erro em processarMensagem:', err));
    };
    handler._isChatbotRunnerHandler = true;

    client.on(eventName, handler);
  }
}

module.exports = {
  attachToClient
};
