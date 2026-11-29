// Prevent light-mode flash before React mounts (E5). Loaded as an external file so the
// Content-Security-Policy can forbid inline scripts.
(function () {
  try {
    var saved = localStorage.getItem('sg-ins-theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (saved === 'dark' || (!saved && prefersDark)) {
      document.documentElement.classList.add('dark');
    }
  } catch (e) {
    // Storage unavailable — fall back to the light theme.
  }
})();
