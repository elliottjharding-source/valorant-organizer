// Overlay helpers: each overlay defines window.render(state) before loading this file's HD.on call.
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.$ = s => document.querySelector(s);
addEventListener('DOMContentLoaded', () => HD.on(s => {
  document.documentElement.style.setProperty('--water', s.brand.water);
  document.documentElement.style.setProperty('--accent', s.brand.accent);
  window.render && window.render(s);
}));
