/* Canlı hesap kabuğu: giriş/kayıt ekranları ve API'ye bağlı ekranların ortak çerçevesi.

   Backend varsa (/api/auth/me yanıt verir) uygulama bu kabukla açılır; yoksa (statik ön izleme, GitHub Pages,
   file://) demo kabuğu (U.start, src/core.js) başlar. Canlı ekranlar kendilerini U.accounts.views'a ekler:
     { id, label, visible(user), open(user), submit?(values, user, form) }
   ve içeriklerini draw(title, html) ile çizer. Kabuk, demo arayüzüyle aynı kenar çubuğu, üst çubuk, sayfa başlığı
   ve durum çubuğunu kullanır; içerik .live kapsayıcısında demo tasarım diliyle biçimlenir (styles.css > Canlı). */
(() => {
  const U = window.UKUS;
  const app = () => document.querySelector('#app');
  const safe = U.escape;
  const icon = name => U.icon(name);
  const views = [];
  let user = null;
  let current = 'home';

  // Kenar çubuğundaki yer, simge ve ana sayfa kartındaki açıklama. Listede olmayan ekran "Diğer"e düşer.
  const META = {
    workspace: { section: 'inference', icon: 'chat', hint: 'Modellerle sohbet et; yanıt akarak gelir.' },
    models: { section: 'inference', icon: 'cube', hint: 'Yayındaki modeller, güncel ve planlanmış fiyatlar.' },
    requests: { section: 'inference', icon: 'activity', hint: 'Her isteğin tokenları, süresi ve maliyeti.' },
    projects: { section: 'access', icon: 'folder', hint: 'Projeler ve bu ayki kullanımları.' },
    keys: { section: 'access', icon: 'key', hint: 'API anahtarı oluştur, iptal et.' },
    mcp: { section: 'access', icon: 'plug', hint: 'Projelere bağlı MCP sunucuları.' },
    organization: { section: 'account', icon: 'users', hint: 'Üyeler, takımlar ve roller.' },
    billing: { section: 'account', icon: 'card', hint: 'Plan, indirimler ve aylık faturalar.' },
    balance: { section: 'account', icon: 'card', hint: 'Bakiye yükle, hareketleri izle.' },
    settings: { section: 'account', icon: 'settings', hint: 'Ad ve parola.' },
    provider: { section: 'provider', icon: 'server', hint: 'Kapasite, modeller, fiyatlar ve istatistikler.' },
    platform: { section: 'platform', icon: 'bolt', hint: 'Sağlayıcı hesapları ve geçici parolalar.' }
  };
  const SECTIONS = [
    { id: 'inference', label: 'Inference' },
    { id: 'access', label: 'Erişim' },
    { id: 'account', label: 'Hesap' },
    { id: 'provider', label: 'Sağlayıcı' },
    { id: 'platform', label: 'Platform' },
    { id: 'other', label: 'Diğer' }
  ];
  const KIND = { individual: 'Bireysel hesap', organization: 'Organizasyon', provider: 'Sağlayıcı', admin: 'Platform yöneticisi' };
  const ROLE = { admin: 'Yönetici', developer: 'Geliştirici', viewer: 'Görüntüleyici' };
  const meta = id => META[id] || { section: 'other', icon: 'cube', hint: '' };
  const initials = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toLocaleUpperCase('tr');
  const available = () => (user ? views.filter(v => v.visible(user)) : []);

  // ---- Tema (demo kabuğuyla aynı tercih anahtarı) ----------------------------------------------------------------
  const isDark = () => document.documentElement.dataset.theme === 'obsidian';
  function themeButton() {
    const label = isDark() ? 'Studio açık temaya geç' : 'Obsidian koyu temaya geç';
    return `<button type="button" class="theme-toggle" data-live-click="theme" aria-label="${label}" title="${label}">${icon(isDark() ? 'sun' : 'moon')}<span>${isDark() ? 'Obsidian' : 'Studio'}</span></button>`;
  }
  function toggleTheme() {
    const theme = isDark() ? 'light' : 'obsidian';
    document.documentElement.dataset.theme = theme;
    const color = document.querySelector('meta[name="theme-color"]');
    if (color) color.content = theme === 'obsidian' ? '#151517' : '#ffffff';
    try { localStorage.setItem('ukus-ai-theme', theme); } catch { /* Tercih isteğe bağlı. */ }
    document.querySelectorAll('[data-live-click="theme"]').forEach(b => { b.outerHTML = themeButton(); });
  }

  // ---- Çerçeve ---------------------------------------------------------------------------------------------------
  // Demo kabuğuyla aynı logo (src/core.js > sidebar).
  const brand = `<span class="brand"><img class="brand-logo" src="assets/logo-ukus.png" alt="ukuş" width="88" height="36"><span class="brand-word"><span>inference workspace</span></span></span>`;

  function sidebar() {
    const items = available();
    const nav = SECTIONS.map(section => {
      const group = items.filter(v => meta(v.id).section === section.id);
      if (!group.length) return '';
      return `<section class="side-section"><div class="section-label">${section.label}</div><nav class="nav" aria-label="${section.label}">${
        group.map(v => `<button class="nav-item ${current === v.id ? 'active' : ''}" data-live-click="${v.id}" ${current === v.id ? 'aria-current="page"' : ''}>${icon(meta(v.id).icon)}<span>${safe(v.label)}</span></button>`).join('')
      }</nav></section>`;
    }).join('');
    const subtitle = user.role ? `${KIND[user.kind]} · ${ROLE[user.role] || user.role}` : KIND[user.kind] || '';
    return [
      '<aside class="sidebar" aria-label="Ana menü">', brand,
      `<button class="workspace-switch" data-live-click="home"><span class="workspace-icon">${safe(initials(user.name))}</span><span class="grow"><strong>${safe(user.name)}</strong><small>${safe(subtitle)}</small></span>${icon('grid')}</button>`,
      `<div class="sidebar-scroll"><nav class="nav" aria-label="Genel"><button class="nav-item ${current === 'home' ? 'active' : ''}" data-live-click="home">${icon('grid')}<span>Genel bakış</span></button></nav>${nav}</div>`,
      `<div class="side-bottom"><button class="user-button" data-live-click="logout"><span class="avatar">${safe(initials(user.name))}</span><span class="grow"><strong>${safe(user.email)}</strong><small>Çıkış yap</small></span>${icon('external')}</button></div>`,
      '</aside>'
    ].join('');
  }

  function shell(title, content) {
    const crumb = user.kind === 'organization' ? 'Organizasyon' : KIND[user.kind];
    return [
      '<div class="mobile-scrim" data-live-click="close-menu"></div><div class="shell live-shell">', sidebar(), '<div class="main-shell">',
      `<header class="topbar"><div class="breadcrumbs"><button class="icon-btn mobile-toggle" data-live-click="menu" aria-label="Menüyü aç">${icon('menu')}</button><span class="org-crumb">${safe(crumb)}</span><span class="slash org-crumb">/</span><strong>${safe(title)}</strong></div>`,
      `<div class="top-actions">${themeButton()}<span class="demo-indicator live-indicator"><span class="dot"></span>Canlı · veritabanına bağlı</span></div></header>`,
      `<main id="main" class="page" tabindex="-1"><div class="page-content live"><div class="page-header"><div><h1>${safe(title)}</h1>${
        current !== 'home' && meta(current).hint ? `<p>${safe(meta(current).hint)}</p>` : ''}</div></div>`,
      `<p role="status" aria-live="polite" class="live-status"></p>${content}</div></main></div>`,
      `<footer class="statusbar"><div class="row"><span class="row gap-sm"><span class="dot"></span>Canlı</span><span class="status-extra">${icon('server')} API · MySQL</span></div><div class="row"><span>UKUŞ AI <span class="version">v0.1</span></span></div></footer></div>`
    ].join('');
  }

  // Giriş ve kayıt: kenar çubuğu olmadan, ortalanmış bir kart.
  function auth(title, content) {
    return `<main id="main" class="auth-page"><div class="auth-top">${themeButton()}</div><section class="auth-card live">${brand}<h1>${safe(title)}</h1>${content}<p role="status" aria-live="polite" class="live-status"></p></section><p class="auth-foot">UKUŞ AI · BİL 372</p></main>`;
  }

  // Tabloları yatay kaydırılabilir bir çerçeveye alır; dar ekranda sayfa taşmaz.
  function enhance(root) {
    root.querySelectorAll('.live table').forEach(table => {
      if (table.parentElement.classList.contains('table-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap live-table';
      table.replaceWith(wrap);
      wrap.appendChild(table);
    });
  }

  function draw(title, content) {
    const root = app();
    root.innerHTML = user ? shell(title, content) : auth(title, content);
    document.title = `UKUŞ AI · ${title}`;
    enhance(root);
  }
  function notice(message) {
    const status = app().querySelector('[role="status"]');
    if (status) status.textContent = message;
  }
  function input(label, name, type = 'text', attrs = '') {
    return `<label class="field">${label}<input name="${name}" type="${type}" ${attrs} required></label>`;
  }

  // ---- Ekranlar --------------------------------------------------------------------------------------------------
  function login() {
    user = null;
    current = 'home';
    draw('Giriş yap', `<p class="muted">Hesabınla devam et.</p><form data-live="login">${input('E-posta', 'email', 'email', 'autocomplete="username"')}
      ${input('Parola', 'password', 'password', 'autocomplete="current-password"')}
      <button class="btn primary">Giriş yap</button></form>
      <div class="auth-switch"><span class="muted">Hesabın yok mu?</span><button class="btn ghost" data-live-click="signup">Hesap oluştur</button></div>`);
  }
  function signup() {
    draw('Hesap oluştur', `<form data-live="signup"><label class="field">Hesap türü<select name="kind">
      <option value="individual">Bireysel</option><option value="organization">Kurumsal</option></select></label>
      ${input('Ad soyad', 'fullName', 'text', 'maxlength="160"')}
      <label class="field" hidden>Organizasyon adı<input name="organizationName" maxlength="160" disabled></label>
      ${input('E-posta', 'email', 'email')}${input('Parola (en az 10 karakter)', 'password', 'password', 'minlength="10" autocomplete="new-password"')}
      <button class="btn primary">Kaydol</button></form>
      <div class="auth-switch"><span class="muted">Zaten hesabın var mı?</span><button class="btn ghost" data-live-click="login">Girişe dön</button></div>`);
  }
  function home() {
    current = 'home';
    const cards = available().map(v => `<button class="live-card" data-live-click="${v.id}"><span class="live-card-icon">${icon(meta(v.id).icon)}</span><span class="live-card-text"><strong>${safe(v.label)}</strong><small>${safe(meta(v.id).hint)}</small></span>${icon('chevron')}</button>`).join('');
    const facts = [
      ['Hesap', KIND[user.kind] || user.kind],
      user.role ? ['Rol', ROLE[user.role] || user.role] : null,
      ['E-posta', user.email]
    ].filter(Boolean).map(([k, v]) => `<div class="stat"><div class="stat-label">${safe(k)}</div><div class="stat-value live-fact">${safe(v)}</div></div>`).join('');
    draw(user.name, `<div class="stats live-facts">${facts}</div><h2>Ekranlar</h2><div class="live-cards">${cards}</div>`);
    if (user.mustChangePassword) notice('Devam etmek için geçici parolanızı değiştirin.');
  }

  async function submit(form) {
    const values = Object.fromEntries(new FormData(form));
    if (form.dataset.live === 'login') {
      user = await U.api('/api/auth/login', { method: 'POST', body: values });
      home();
    } else if (form.dataset.live === 'signup') {
      const result = await U.api('/api/auth/signup', { method: 'POST', body: values });
      draw('Hesabınız oluşturuldu', `<p>İlk API anahtarınızı şimdi kopyalayın. Bu anahtar yalnızca bir kez gösterilir.</p>
        <code class="live-secret">${safe(result.apiKey)}</code><p><button class="btn primary" data-live-click="login">Giriş yap</button></p>`);
    } else {
      await views.find(v => v.id === form.dataset.live).submit(values, user, form);
    }
  }
  function handleError(error) {
    if (error.status === 401) login();
    notice(error.message);
  }
  function closeMenu() {
    document.querySelector('.sidebar')?.classList.remove('open');
    document.querySelector('.mobile-scrim')?.classList.remove('visible');
  }

  async function start() {
    if (!window.fetch || location.protocol === 'file:') return U.start();
    try {
      user = await U.api('/api/auth/me');
    } catch (error) {
      if (error.status === 404) return U.start();
      login();
      if (error.status !== 401) notice(error.message);
    }
    if (user) home();
    app().addEventListener('change', e => {
      if (e.target.name === 'kind') {
        const field = e.target.form.elements.organizationName;
        field.disabled = field.parentElement.hidden = e.target.value !== 'organization';
        field.required = !field.disabled;
      }
    });
    app().addEventListener('submit', async e => {
      if (!e.target.dataset.live) return;
      e.preventDefault();
      const button = e.submitter || e.target.querySelector('button');
      if (button.disabled) return;
      button.disabled = true;
      try { await submit(e.target); } catch (error) { handleError(error); } finally { button.disabled = false; }
    });
    app().addEventListener('click', async e => {
      const action = e.target.closest('[data-live-click]')?.dataset.liveClick;
      if (!action) return;
      try {
        if (action === 'theme') return toggleTheme();
        if (action === 'menu') {
          document.querySelector('.sidebar')?.classList.toggle('open');
          document.querySelector('.mobile-scrim')?.classList.toggle('visible');
          return;
        }
        if (action === 'close-menu') return closeMenu();
        if (action === 'signup') signup();
        else if (action === 'login') login();
        else if (action === 'home') home();
        else if (action === 'logout') { await U.api('/api/auth/logout', { method: 'POST' }); login(); }
        else {
          current = action;
          await views.find(v => v.id === action).open(user);
        }
      } catch (error) { handleError(error); }
    });
  }

  U.accounts = {
    start, views, draw, input, home, login, notice, safe,
    back: `<button class="btn ghost live-back" data-live-click="home">${icon('chevron')}<span>Genel bakış</span></button>`
  };
})();
