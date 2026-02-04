// public/scripts/app-functions.js
window.ligarBot = async function ligarBot(){
  try{ 
    const overlay = document.getElementById('overlay');
    if (overlay) { overlay.style.display = 'flex'; document.body.style.overflow = 'hidden'; }
    await fetch('/bot/ligar',{method:'POST'});
    setTimeout(()=>{ if(overlay) { overlay.style.display = 'none'; document.body.style.overflow=''; } }, 800);
  } catch(e){ console.error(e); if(overlay) { overlay.style.display = 'none'; document.body.style.overflow=''; } }
};

window.desligarBot = async function desligarBot(){
  try{ 
    const overlay = document.getElementById('overlay');
    if (overlay) { overlay.style.display = 'flex'; document.body.style.overflow = 'hidden'; }
    await fetch('/bot/desligar',{method:'POST'});
    setTimeout(()=>{ if(overlay) { overlay.style.display = 'none'; document.body.style.overflow=''; } }, 800);
  } catch(e){ console.error(e); if(overlay) { overlay.style.display = 'none'; document.body.style.overflow=''; } }
};

window.deslogarBot = async function deslogarBot(){
  const overlay = document.getElementById('overlay');
  try {
    if (overlay) { overlay.style.display = 'flex'; document.body.style.overflow = 'hidden'; }
    
    console.log('[Logout] Iniciando logout...');
    const res = await fetch('/logout', { method: 'POST', credentials: 'include' });
    const data = await res.json();
    
    console.log('[Logout] Resposta:', data);
    
    if (data.ok) {
      console.log('[Logout] Logout bem-sucedido, redirecionando...');
      setTimeout(() => { 
        window.location.href = '/login'; 
      }, 300);
    } else {
      console.error('[Logout] Resposta negativa:', data.error);
      // Redirecionar mesmo assim
      setTimeout(() => { 
        window.location.href = '/login'; 
      }, 300);
    }
  } catch(e) { 
    console.error('[Logout] Erro na requisição:', e);
    // Redirecionar mesmo com erro
    setTimeout(() => { 
      window.location.href = '/login'; 
    }, 300);
  } finally {
    if (overlay) { overlay.style.display = 'none'; document.body.style.overflow=''; }
  }
};

window.toggleTheme = function toggleTheme(){
  const light = !document.documentElement.classList.contains('light-theme');
  document.documentElement.classList.toggle('light-theme', light);
  localStorage.setItem('rcm-light', light);
};
