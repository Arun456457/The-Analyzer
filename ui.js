(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
  const H = (html) => {
    const d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstElementChild;
  };
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
    }[c]));

  const IC = {
    dash: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
    data: 'M3 5h18v14H3zM3 10h18M9 5v14M15 5v14',
    rec: 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z',
    bld: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6',
    sav: 'M6 4h12v17l-6-4-6 4z',
    dq: 'M9 12l2 2 4-4M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z',
    sun: 'M12 4v2M12 18v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M4 12h2M18 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41M12 8a4 4 0 100 8 4 4 0 000-8z',
    moon: 'M21 12.79A9 9 0 1111.21 3a7 7 0 009.79 9.79z',
  };

  let toastTimer = null;
  function toast(msg) {
    if (typeof document === 'undefined') return;
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.className = '';
    }, 3400);
  }

  function showModal(title, bodyNode, footNode) {
    const root = $('#modal-root');
    if (!root) return;
    $('#modal-title').textContent = title;
    const body = $('#modal-body');
    const foot = $('#modal-foot');
    body.innerHTML = '';
    foot.innerHTML = '';
    if (typeof bodyNode === 'string') body.innerHTML = bodyNode;
    else if (bodyNode) body.append(bodyNode);
    if (typeof footNode === 'string') foot.innerHTML = footNode;
    else if (footNode) foot.append(footNode);
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    const closeBtn = $('#modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    const root = $('#modal-root');
    if (!root || root.hidden) return;
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
    $('#modal-body').innerHTML = '';
    $('#modal-foot').innerHTML = '';
  }

  function bindModalEvents() {
    if (typeof document === 'undefined') return;
    const root = $('#modal-root');
    const closeBtn = $('#modal-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (root) {
      root.addEventListener('click', (e) => {
        if (e.target === root) closeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  function getResolvedTheme() {
    const saved = localStorage.getItem('da:theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  function applyTheme(theme) {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', theme);
    const btn = $('#theme-btn');
    if (btn) {
      const next = theme === 'dark' ? 'light' : 'dark';
      btn.title = `Switch to ${next} mode`;
      btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="${theme === 'dark' ? IC.sun : IC.moon}"/></svg>`;
    }
  }

  function initTheme() {
    applyTheme(getResolvedTheme());
  }

  function toggleTheme() {
    const cur = getResolvedTheme();
    const next = cur === 'dark' ? 'light' : 'dark';
    localStorage.setItem('da:theme', next);
    applyTheme(next);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
    downloadBlob(new Blob([text], { type: mime }), filename);
  }

  DA.ui = {
    $,
    $$,
    H,
    esc,
    IC,
    toast,
    showModal,
    closeModal,
    bindModalEvents,
    initTheme,
    toggleTheme,
    downloadBlob,
    downloadText,
  };
})(typeof window !== 'undefined' ? window : globalThis);

