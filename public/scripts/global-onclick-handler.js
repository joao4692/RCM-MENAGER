// public/scripts/global-onclick-handler.js
// Delegation: usa data-action (preferível) ou onclick (fallback), compatível com CSP.
(function () {
  'use strict';

  function parseArg(token, el) {
    token = token.trim();
    if (token === '') return undefined;
    if (token === 'this') return el;
    if (/^-?\d+(\.\d+)?$/.test(token)) return Number(token);
    if (/^null$/i.test(token)) return null;
    if (/^undefined$/i.test(token)) return undefined;
    if (/^true$/i.test(token)) return true;
    if (/^false$/i.test(token)) return false;
    const m = token.match(/^(['"])(.*)\1$/s);
    if (m) return m[2];
    return token;
  }

  function parseSimpleCall(code) {
    code = code.trim().replace(/;$/, '').trim();
    const re = /^([A-Za-z_$][\w$]*)\s*\(\s*([\s\S]*)\s*\)\s*$/;
    const match = code.match(re);
    if (!match) return null;
    const fnName = match[1];
    const argsRaw = match[2].trim();
    if (argsRaw === '') return { fnName, argsRawParts: [] };

    const parts = [];
    let current = '';
    let inSingle = false;
    let inDouble = false;
    let parenDepth = 0;
    for (let i = 0; i < argsRaw.length; i++) {
      const ch = argsRaw[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (!inSingle && !inDouble) {
        if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
        else if (ch === ',' && parenDepth === 0) {
          parts.push(current);
          current = '';
          continue;
        }
      }
      current += ch;
    }
    if (current !== '') parts.push(current);
    return { fnName, argsRawParts: parts };
  }

  function execActionString(code, el) {
    if (!code || !code.trim()) return false;

    // Try simple call pattern
    const parsed = parseSimpleCall(code);
    if (!parsed) {
      console.warn('[global-onclick-handler] ação muito complexa, migrar manualmente:', code, el);
      return false;
    }

    const fn = window[parsed.fnName];
    if (typeof fn !== 'function') {
      console.warn('[global-onclick-handler] função não encontrada em window:', parsed.fnName, code, el);
      return false;
    }

    const args = (parsed.argsRawParts || []).map(p => parseArg(p, el));
    try {
      fn.apply(el, args);
      return true;
    } catch (err) {
      console.error('[global-onclick-handler] erro executando ação', parsed.fnName, err);
      return false;
    }
  }

  function handleClick(e) {
    // prefer data-action (converted), fallback to onclick attr (if present)
    const el = e.target.closest && e.target.closest('[data-action], [onclick]');
    if (!el) return;

    // get action string from data-action first
    const action = el.getAttribute('data-action') || el.getAttribute('onclick');
    if (!action) return;

    const ok = execActionString(action, el);
    if (ok) {
      e.preventDefault();
      e.stopPropagation();
    } else {
      // allow default if not handled
    }
  }

  document.addEventListener('click', handleClick, true);

  document.addEventListener('DOMContentLoaded', function () {
    try {
      const els = document.querySelectorAll('[data-action], [onclick]');
      if (els && els.length) {
        console.info('[global-onclick-handler] elementos com ação detectados:', els.length);
      }
    } catch (err) {}
  });

})();
