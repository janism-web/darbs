'use strict';

(function initPortal() {
  const ALLOWED_MODULES = new Set(['atskaites', 'rekini']);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const themeBtn = document.getElementById('themeToggleBtn');
    if (themeBtn && typeof toggleM3Theme === 'function') {
      themeBtn.addEventListener('click', toggleM3Theme);
    }

    try {
      const last = window.localStorage.getItem('m3-last-module');
      if (last && ALLOWED_MODULES.has(last)) {
        const pill = document.getElementById('recent-' + last);
        if (pill) pill.classList.add('visible');
      }
    } catch {
      // Ignorē localStorage piekļuves ierobežojumus
    }

    document.querySelectorAll('.m3-tool-link').forEach((link) => {
      link.addEventListener('click', () => {
        if (typeof m3Haptic === 'function') m3Haptic(10);
        const mod = link.getAttribute('data-module');
        if (mod && ALLOWED_MODULES.has(mod)) {
          try {
            window.localStorage.setItem('m3-last-module', mod);
          } catch {
            // Ignorē
          }
        }
      });
    });
  });
})();
