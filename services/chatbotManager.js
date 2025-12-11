// services/chatbotManager.js
// Gerencia fluxos por numero (persistência simples em disco)
const fs = require('fs');
const path = require('path');

const baseDir = path.join(__dirname, '..', 'fluxos_by_numero');
if (!fs.existsSync(baseDir)) fs.mkdirSync(baseDir, { recursive: true });

function _filePath(numero){
  return path.join(baseDir, `${numero}.json`);
}

function _load(numero){
  const file = _filePath(numero);
  if (!fs.existsSync(file)) return { fluxos: {}, ativo: null };
  try {
    return JSON.parse(fs.readFileSync(file,'utf8'));
  } catch (err) {
    return { fluxos: {}, ativo: null };
  }
}

function _save(numero, data){
  const file = _filePath(numero);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

/* blocos -> passos (igual antes) */
function blocosParaPassos(blocos){
  const passos = {};
  (blocos||[]).forEach(b => {
    passos[b.id] = {
      id: b.id,
      type: b.type,
      message: b.message || '',
      buttons: b.buttons || [],
      sections: b.sections || [],
      next: b.next || null,
      start: !!b.start,
      expr: b.expr || null,
      nextTrue: b.nextTrue || null,
      nextFalse: b.nextFalse || null,
      x: b.x || 0, y: b.y || 0
    };
  });
  return passos;
}

function validarFluxo(passosObj, inicial){
  const erros = [];
  if (!passosObj || typeof passosObj !== 'object') {
    erros.push('passos inválidos');
    return { ok:false, erros };
  }
  if (!inicial || !passosObj[inicial]) {
    erros.push('bloco inicial não definido ou não existe');
  }
  for (const pId of Object.keys(passosObj)) {
    const p = passosObj[pId];
    if (p.next && !passosObj[p.next]) erros.push(`Bloco ${pId} aponta next → ${p.next} que não existe`);
    if (p.buttons) {
      p.buttons.forEach(btn => {
        if (btn.next && !passosObj[btn.next]) erros.push(`Botão '${btn.label}' do bloco ${pId} aponta → ${btn.next} que não existe`);
      });
    }
    if (p.type === 'condition'){
      if (!p.expr) erros.push(`Condicional ${pId} sem expressão`);
      if (p.nextTrue && !passosObj[p.nextTrue]) erros.push(`Condicional ${pId} nextTrue → ${p.nextTrue} não existe`);
      if (p.nextFalse && !passosObj[p.nextFalse]) erros.push(`Condicional ${pId} nextFalse → ${p.nextFalse} não existe`);
    }
  }
  return { ok: erros.length === 0, erros };
}

/* API: salvar/get/listar/setAtivo por numero */
function setFluxo(numero, nomeFluxo, { passos, inicial }){
  if (!numero) throw new Error('numero obrigatório');
  const data = _load(numero);
  data.fluxos = data.fluxos || {};
  data.fluxos[nomeFluxo] = { passos, inicial };
  _save(numero, data);
  return true;
}

function getFluxo(numero, nomeFluxo){
  const data = _load(numero);
  return (data.fluxos && data.fluxos[nomeFluxo]) || null;
}

function listarFluxos(numero){
  const data = _load(numero);
  return Object.keys(data.fluxos || {});
}

function setAtivo(numero, nomeFluxo){
  const data = _load(numero);
  data.ativo = nomeFluxo || null;
  _save(numero, data);
}

function getAtivo(numero){
  const data = _load(numero);
  return data.ativo || null;
}

module.exports = {
  blocosParaPassos,
  validarFluxo,
  setFluxo,
  getFluxo,
  listarFluxos,
  setAtivo,
  getAtivo
};
