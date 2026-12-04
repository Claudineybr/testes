    (() => {
      const alvo = document.getElementById('endereco');
      if (alvo) alvo.textContent = decodeURIComponent(location.pathname.slice(0, 120)) || '/';
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    })();
  
