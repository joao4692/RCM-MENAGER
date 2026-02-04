// public/scripts/convert-onclick-runtime.js
// Move atributos onclick -> data-action e remove onclick para evitar execução inline
// Também observa o DOM e converte novos elementos adicionados dinamicamente.
(function () {
  'use strict';

  function convertElement(el) {
    if (!el || el.nodeType !== 1) return;
    try {
      if (el.hasAttribute && el.hasAttribute('onclick')) {
        const value = el.getAttribute('onclick');
        if (value !== null && value.trim() !== '') {
          // preserve only non-empty values
          el.setAttribute('data-action', value);
        }
        // remove the inline attribute so CSP won't attempt to execute it
        el.removeAttribute('onclick');
        // optional: mark converted for debugging
        el.dataset._onclickConverted = '1';
      }
    } catch (err) {
      // ignore
    }
  }

  function convertTree(root) {
    if (!root) return;
    // convert root itself
    convertElement(root);
    // convert any descendants with onclick
    try {
      const els = root.querySelectorAll && root.querySelectorAll('[onclick]');
      if (els && els.length) {
        els.forEach(e => convertElement(e));
      }
    } catch (err) {}
  }

  // initial conversion on DOMContentLoaded
  function init() {
    convertTree(document);

    // observe for future nodes/attribute changes (handles innerHTML or nodes added later)
    const obs = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        if (mut.type === 'childList') {
          mut.addedNodes.forEach(node => {
            if (node.nodeType !== 1) return;
            convertTree(node);
          });
        } else if (mut.type === 'attributes' && mut.attributeName === 'onclick') {
          convertElement(mut.target);
        }
      }
    });

    obs.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['onclick']
    });

    // helpful log
    try {
      const remaining = document.querySelectorAll('[onclick]').length;
      if (remaining === 0) {
        console.info('[convert-onclick-runtime] onclicks convertidos (0 restantes).');
      } else {
        console.info('[convert-onclick-runtime] onclick convertidos inicialmente; restantes:', remaining);
      }
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
