/* Oturum: giriş, kayıt, ilk parola, hesap penceresi ve hangi hesabın hangi sayfaları açabileceği — sahibi: Anıl Serdar Ünal.
   Uçlar: /api/auth/{login,signup,logout,me}, /api/account, /api/account/password.

   Açılışta /api/auth/me sorulur. Oturum varsa src/store.js hesabın verilerini yükler (U.load) ve kabuk ilk sayfayı
   çizer (U.enter); yoksa giriş kartı gösterilir. Sunucuya ulaşılamazsa (ör. API adresi tanımlanmamış statik kopya)
   giriş kartı bunu söyler. Modüller API çağrılarını U.act ile sarar: hata bildirimle gösterilir, oturum düşmüşse
   giriş ekranına dönülür. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { $, escape, icon, field, openModal, closeModal, toast, render, KIND, ROLE } = U;

  // Hesap türüne göre açılabilen sayfalar. Kurumsal görüntüleyici aynı sayfaları görür; yazmaları API reddeder.
  const PAGES = {
    individual: ['playground', 'overview', 'models', 'logs', 'keys', 'mcp', 'projects', 'balance'],
    organization: ['playground', 'overview', 'models', 'logs', 'keys', 'mcp', 'projects', 'organization', 'billing'],
    provider: ['provider'],
    admin: ['platform', 'models']
  };
  U.canSee = id => Boolean(U.user && !U.user.mustChangePassword && PAGES[U.user.kind]?.includes(id));

  // ---- Hata ve oturum ------------------------------------------------------------------------------------------
  function fail(error) {
    if (error.status === 401) { login('Oturumun sona erdi. Yeniden giriş yap.'); return; }
    toast(error.message || 'İşlem tamamlanamadı.');
  }
  // Bir işleyiciyi sarar: form gönderilirken düğmesi kilitlenir (çift gönderim olmaz), hata bildirimle gösterilir.
  const act = fn => async (...args) => {
    const button = args[0] instanceof Element ? args[0].querySelector('[type="submit"]') : null;
    if (button) button.disabled = true;
    try { return await fn(...args); } catch (error) { fail(error); } finally { if (button) button.disabled = false; }
  };

  // ---- Giriş kartları ------------------------------------------------------------------------------------------
  const brand = '<span class="brand"><img class="brand-logo" src="assets/logo-ukus.png" alt="ukuş" width="88" height="36"><span class="brand-word"><span>inference workspace</span></span></span>';
  // Açılışta sunucu bulunamadıysa (ör. GitHub Pages: yalnızca statik dosyalar) her kart bunu baştan açıklar ve
  // formlar gönderilemez; kullanıcı formu doldurup ancak sonra hata görmez.
  let offline = null;
  function offlineBox() {
    if (!offline) return '';
    const local = 'Kendi bilgisayarında denemek için depo klasöründe <span class="mono">.\\run-local.cmd -Sample</span> çalıştır, sonra <span class="mono">http://127.0.0.1:3000</span> adresini aç (örnek hesaplar: <span class="mono">docs/ornek-hesaplar.md</span>).';
    const text = offline === 'no_backend'
      ? `<strong>Bu sayfa yalnızca sitenin görünümünü gösteriyor.</strong> Giriş, kayıt ve bütün veriler UKUŞ sunucusundan gelir; bu adreste (${escape(U.apiHost())}) çalışan bir sunucu yok, bu yüzden şu an giriş yapılamaz. ${local}`
      : `<strong>UKUŞ sunucusuna ulaşılamıyor</strong> (${escape(U.apiHost())}). Sunucu kapalı olabilir. Sunucu açıksa sayfayı yenile; değilse ${local.charAt(0).toLocaleLowerCase('tr')}${local.slice(1)}`;
    return `<div class="notice auth-offline" role="status">${icon('info')}<span>${text}</span></div>${serverForm()}`;
  }
  // GEÇİCİ: başka bir UKUŞ sunucusuna bağlanma (tünel adresi ya da kendi bilgisayarın). Kalıcı sunucu (barındırma)
  // kurulana kadar vardır; o zaman UKUS_API_URL sabitlenir ve bu form, serverLine ve change-server/reset-server kaldırılır.
  // Takip: GitHub issue #48.
  // Seçilebilecek sunucular: bu siteyi sunan, paylaşılan (UKUS_API_URL), bu bilgisayar, kaydedilmiş başka bir adres.
  const LOCAL = 'http://127.0.0.1:3000';
  function serverChoices() {
    const { base, published, chosen } = U.apiServer(), list = [];
    const add = (value, label) => { if (!list.some(c => c.value === value)) list.push({ value, label }); };
    add('same', `Bu siteyi sunan sunucu (${location.host || 'bu adres'})`);
    if (published) add(published, `Paylaşılan sunucu (${new URL(published).host})`);
    if (location.origin !== LOCAL) add(LOCAL, 'Bu bilgisayar (127.0.0.1:3000)');
    if (chosen && chosen !== 'same') add(chosen, `Girdiğin adres (${new URL(chosen).host})`);
    const current = chosen === 'same' || !base ? 'same' : base;
    return { list, current };
  }
  function serverForm() {
    const { list, current } = serverChoices();
    return [
      '<form data-form="api-server" class="auth-server">',
      '<p class="muted small" style="margin:0 0 10px"><span class="tag mono">GEÇİCİ</span> Kalıcı sunucu kurulana kadar bu site başka bir UKUŞ sunucusuna bağlanabilir. Yalnızca açık sunucular seçilebilir. Seçim saklanmaz; sayfa yenilenince varsayılan sunucuya dönülür.</p>',
      `<div class="form-field"><label for="field-server">Sunucu (geçici)</label><select id="field-server" name="server">${
        list.map(c => `<option value="${escape(c.value)}" data-label="${escape(c.label)}" ${c.value === current ? 'selected' : ''}>${escape(c.label)} · denetleniyor…</option>`).join('')
      }<option value="__other">Başka adres…</option></select></div>`,
      '<div class="form-field" data-server-other hidden><label for="field-serverUrl">Sunucu adresi</label><input id="field-serverUrl" name="serverUrl" type="url" maxlength="300" placeholder="https://ornek.ngrok-free.app" disabled></div>',
      '<div class="row gap-sm"><button class="btn" type="submit" data-server-connect disabled>Bağlan</button><span class="muted small" data-server-state></span></div>',
      '</form>'
    ].join('');
  }
  // Listedeki her sunucuyu yoklar; kapalı olanlar seçilemez. Bağlan yalnızca açık bir seçimde çalışır.
  async function checkServers() {
    const select = $('#field-server'); if (!select) return;
    await Promise.all([...select.options].filter(o => o.value !== '__other').map(async option => {
      const up = await U.apiProbe(option.value === 'same' ? '' : option.value);
      option.disabled = !up; option.dataset.up = up ? '1' : '';
      option.textContent = `${option.dataset.label} · ${up ? 'açık' : 'kapalı'}`;
    }));
    if (select.selectedOptions[0]?.disabled) {
      const open = [...select.options].find(o => !o.disabled && o.value !== '__other');
      if (open) select.value = open.value;
    }
    updateServerForm();
  }
  function updateServerForm() {
    const select = $('#field-server'); if (!select) return;
    const other = select.value === '__other', box = $('[data-server-other]'), input = box.querySelector('input');
    box.hidden = !other; input.disabled = !other; input.required = other;
    const chosen = select.selectedOptions[0];
    $('[data-server-connect]').disabled = !(other || chosen?.dataset.up);
    $('[data-server-state]').textContent = other ? 'Adres bağlanmadan önce yoklanır.' : chosen?.dataset.up ? '' : 'Açık sunucu yok.';
  }
  const serverLine = () => offline ? '' :
    `<p class="auth-foot" data-server-line>Sunucu: <span class="mono">${escape(U.apiHost())}</span> <span class="tag mono">GEÇİCİ</span> · <button class="link-btn" type="button" data-action="change-server">Değiştir</button></p>`;
  function card(title, intro, body, error = '') {
    document.title = `UKUŞ AI · ${title}`;
    closeModal();
    $('#app').innerHTML = `<main id="main" class="auth-page"><div class="auth-top">${U.themeButton()}</div><section class="auth-card">${brand}<h1>${escape(title)}</h1>${offlineBox()}${intro ? `<p>${intro}</p>` : ''}${body}<p class="auth-error" role="alert">${escape(error)}</p></section><p class="auth-foot">UKUŞ AI · BİL 372</p>${serverLine()}</main>`;
    if (offline) document.querySelectorAll('.auth-card form:not([data-form="api-server"]) [type="submit"]').forEach(b => { b.disabled = true; b.title = 'Sunucu olmadan gönderilemez'; });
    checkServers();
  }
  const showError = message => { const el = $('.auth-error'); if (el) el.textContent = message; };

  function login(error = '') {
    U.clearChatState?.();
    U.user = null;
    card('Giriş yap', 'Hesabınla devam et.', [
      '<form data-form="login">',
      field('E-posta', 'email', 'ad@ornek.com', 'email', 'autocomplete="username" maxlength="254"'),
      field('Parola', 'password', '', 'password', 'autocomplete="current-password" maxlength="256"'),
      '<button class="btn primary" type="submit">Giriş yap</button></form>',
      '<div class="auth-switch">Hesabın yok mu? <button class="link-btn" type="button" data-action="auth-signup">Hesap oluştur</button></div>',
      '<div class="auth-switch">Model sağlayıcısı mısın? <button class="link-btn" type="button" data-action="auth-provider">Sağlayıcı olarak başvur</button></div>'
    ].join(''), error);
  }
  // Hesap türüne göre alanlar: bireysel/kurumsal hesap hemen açılır; sağlayıcı başvurusu yönetici onayını bekler.
  const KIND_INTRO = {
    individual: 'Bireysel hesap ön ödemelidir: bakiye yüklersin, her istek bakiyeden düşer.',
    organization: 'Kurumsal hesap aylık faturalanır; takımlar, üyeler ve projeler yönetilir.',
    provider: 'Modellerini platformda sunarsın. Başvurunu platform yöneticisi onaylayınca bu e-posta ve parolayla girersin; model sunucunu, kapasiteni ve modellerini panelinden ayarlarsın.'
  };
  const optionalField = (attr, label, name, extra = '') =>
    `<div class="form-field" ${attr} hidden><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" ${/type=/.test(extra) ? '' : 'type="text"'} ${extra} disabled></div>`;
  function signup(kind = 'individual') {
    card('Hesap oluştur', `<span data-kind-intro>${KIND_INTRO[kind]}</span>`, [
      '<form data-form="signup">',
      `<div class="form-field"><label for="field-kind">Hesap türü</label><select id="field-kind" name="kind">${[['individual', 'Bireysel'], ['organization', 'Kurumsal'], ['provider', 'Model sağlayıcısı (başvuru)']].map(([k, l]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`,
      '<div class="form-field" data-person-field><label for="field-fullName">Ad soyad</label><input id="field-fullName" name="fullName" type="text" maxlength="160" autocomplete="name" required></div>',
      optionalField('data-org-field', 'Organizasyon adı', 'organizationName', 'maxlength="160"'),
      optionalField('data-provider-field', 'Sağlayıcı adı', 'providerName', 'maxlength="120" placeholder="ör. Açık Model Lab"'),
      field('E-posta', 'email', 'ad@ornek.com', 'email', 'maxlength="254" autocomplete="email"'),
      field('Parola (en az 10 karakter)', 'password', '', 'password', 'minlength="10" maxlength="256" autocomplete="new-password"'),
      optionalField('data-provider-field', 'Yöneticiye not (isteğe bağlı)', 'note', 'maxlength="500" placeholder="Hangi modelleri sunacaksın?"'),
      '<button class="btn primary" type="submit" data-signup-submit>Kaydol</button></form>',
      '<div class="auth-switch">Zaten hesabın var mı? <button class="link-btn" type="button" data-action="auth-login">Giriş yap</button></div>'
    ].join(''));
  }
  // Kurum yöneticisinin geçici parolayla eklediği üye ilk girişte parolasını değiştirir.
  function firstPassword(error = '') {
    card('Parolanı belirle', `${escape(U.user.email)} · Yöneticinin verdiği geçici parolayı yenisiyle değiştir.`, [
      '<form data-form="first-password">',
      field('Geçici parola', 'currentPassword', '', 'password', 'autocomplete="current-password" maxlength="256"'),
      field('Yeni parola (en az 10 karakter)', 'newPassword', '', 'password', 'minlength="10" maxlength="256" autocomplete="new-password"'),
      '<button class="btn primary" type="submit">Kaydet ve devam et</button></form>',
      '<div class="auth-switch"><button class="link-btn" type="button" data-action="logout">Çıkış yap</button></div>'
    ].join(''), error);
  }

  // Seçilen hesap türüne göre alanları gösterir/gizler; gizli alan gönderilmez ve zorunlu değildir.
  function applyKind(kind) {
    const show = (selector, on, required = []) => document.querySelectorAll(selector).forEach(box => {
      const input = box.querySelector('input'); box.hidden = !on; input.disabled = !on; input.required = on && required.includes(input.name);
    });
    show('[data-person-field]', kind !== 'provider', ['fullName']);
    show('[data-org-field]', kind === 'organization', ['organizationName']);
    show('[data-provider-field]', kind === 'provider', ['providerName']);
    const intro = $('[data-kind-intro]'); if (intro) intro.textContent = KIND_INTRO[kind];
    const submit = $('[data-signup-submit]'); if (submit) submit.textContent = kind === 'provider' ? 'Başvuruyu gönder' : 'Kaydol';
  }
  function applied(email) {
    card('Başvurun alındı', `Platform yöneticisi başvurunu inceleyecek. Onaylanınca <strong>${escape(email)}</strong> ve seçtiğin parolayla giriş yapıp sağlayıcı panelinden sunucunu bağlayabilir, modellerini ekleyebilirsin.`,
      '<button class="btn primary" type="button" data-action="auth-login" style="width:100%;justify-content:center">Giriş ekranına dön</button>');
  }

  async function enter() {
    if (U.user.mustChangePassword) return firstPassword();
    card('Yükleniyor', 'Hesabının verileri getiriliyor…', '');
    await U.load();
    U.enter();
  }
  const signIn = async (email, password) => { U.user = await U.api('/api/auth/login', { method: 'POST', body: { email, password } }); };

  // ---- Hesap penceresi -----------------------------------------------------------------------------------------
  function accountModal() {
    const user = U.user, editable = user.kind !== 'admin';
    const facts = [
      ['Hesap', KIND[user.kind]], user.role ? ['Rol', ROLE[user.role]] : null,
      user.customerId ? ['Müşteri', U.customer()?.name] : null, ['E-posta', user.email],
      U.apiServer().crossOrigin ? ['Sunucu', U.apiHost()] : null
    ].filter(Boolean);
    openModal('Hesabın', [
      `<dl class="detail-list">${facts.map(([k, v]) => `<div class="detail-row"><dt>${k}</dt><dd>${escape(v || '—')}</dd></div>`).join('')}</dl>`,
      editable ? [
        '<div class="divider"></div><form data-form="account-name">',
        field(user.kind === 'provider' ? 'Sağlayıcı adı' : 'Görünen ad', 'name', '', 'text', `value="${escape(user.name)}" maxlength="120"`),
        '<div class="modal-actions"><button class="btn" type="submit">Adı kaydet</button></div></form>',
        '<div class="divider"></div><form data-form="account-password">',
        field('Mevcut parola', 'currentPassword', '', 'password', 'autocomplete="current-password" maxlength="256"'),
        field('Yeni parola (en az 10 karakter)', 'newPassword', '', 'password', 'minlength="10" maxlength="256" autocomplete="new-password"'),
        '<div class="modal-actions"><button class="btn" type="submit">Parolayı değiştir</button></div></form>'
      ].join('') : '<p class="muted small">Platform yöneticisi hesabı sunucu yapılandırmasından (.env) yönetilir.</p>',
      `<div class="account-actions">${editable ? '<button class="btn danger" data-action="close-account">Hesabı kapat</button>' : ''}<button class="btn" data-action="change-server">${icon('server')} Sunucuyu değiştir <span class="tag mono">GEÇİCİ</span></button><button class="btn primary" data-action="logout" style="margin-left:auto">${icon('external')} Çıkış yap</button></div>`
    ].join(''));
  }
  function closeAccountModal() {
    openModal('Hesabı kapat', [
      `<p>${U.user.kind === 'organization' ? 'Organizasyon üyeliğin kapatılır; organizasyonun verileri kalır. Son yönetici hesabını kapatamaz.' : 'Hesabın kapatılır ve bir daha giriş yapılamaz. Geçmiş kayıtlar silinmez.'}</p>`,
      '<form data-form="close-account">',
      field('Onay için parolan', 'currentPassword', '', 'password', 'autocomplete="current-password" maxlength="256"'),
      '<div class="modal-actions"><button class="btn ghost" type="button" data-action="close-modal">Vazgeç</button><button class="btn danger" type="submit">Hesabı kapat</button></div></form>'
    ].join(''));
  }

  async function start() {
    U.boot();
    await connect();
  }
  // Seçili sunucuya bağlanır: oturum varsa uygulama açılır, yoksa giriş kartı (sunucu yoksa açıklamasıyla).
  async function connect() {
    offline = null;
    try { U.user = await U.api('/api/auth/me'); } catch (error) {
      if (error.status === 0) offline = error.code;   // sunucu yok ya da ulaşılamıyor: kartlar bunu baştan anlatır
      return login(error.status === 401 || error.status === 0 ? '' : error.message);
    }
    try { await enter(); } catch (error) { login(error.status === 401 ? '' : error.message); }
  }

  U.provide({ act, fail, accounts: { start, login } });

  U.register({
    actions: {
      'account': accountModal,
      'close-account': closeAccountModal,
      'auth-signup': () => { signup(); applyKind('individual'); },
      'auth-provider': () => { signup('provider'); applyKind('provider'); },
      'auth-login': () => login(),
      'logout': act(async () => { await U.api('/api/auth/logout', { method: 'POST' }); U.apiForget(); history.replaceState(null, '', location.pathname); login(); }),
      'change-server': () => { openModal('Sunucuyu değiştir (geçici)', serverForm()); checkServers(); }
    },
    forms: {
      'api-server': async (f, v) => {
        const say = message => { const state = f.querySelector('[data-server-state]'); if (state) state.textContent = message; showError(message); };
        const use = async server => { U.setApiServer(server); closeModal(); history.replaceState(null, '', location.pathname); await connect(); };
        if (v.server !== '__other') { await use(v.server); return; }
        const url = (v.serverUrl || '').trim().replace(/\/+$/, '');
        if (!/^https?:\/\/[^/\s]+/.test(url)) { say('Geçerli bir adres gir: https://… ya da http://127.0.0.1:3000'); return; }
        if (!(await U.apiProbe(url))) { say(`Bu adreste açık bir UKUŞ sunucusu yok ya da bu siteye izin vermiyor (${url}). Sunucu açık mı, .env'deki CORS_ORIGINS bu siteyi içeriyor mu?`); return; }
        await use(url);
      },
      login: async (f, v) => {
        try { await signIn(v.email, f.elements.password.value); await enter(); }
        catch (error) { showError(error.message); }
      },
      signup: async (f, v) => {
        if (v.kind === 'provider') {
          const application = { name: v.providerName, email: v.email, password: f.elements.password.value };
          if (v.note) application.note = v.note;
          try { await U.api('/api/auth/provider-application', { method: 'POST', body: application }); applied(v.email); }
          catch (error) { showError(error.message); }
          return;
        }
        const body = { kind: v.kind, fullName: v.fullName, email: v.email, password: f.elements.password.value };
        if (v.kind === 'organization') body.organizationName = v.organizationName;
        try {
          const created = await U.api('/api/auth/signup', { method: 'POST', body });
          await signIn(body.email, body.password);
          await enter();
          openModal('İlk API anahtarın', `<p>Hesabın ve ilk projen hazır. Bu anahtar yalnızca şimdi gösterilir; güvenli bir yere kopyala.</p><pre class="code-block">${escape(created.apiKey)}</pre><div class="modal-actions"><button class="btn primary" data-copy-text="${escape(created.apiKey)}">${icon('copy')} Kopyala</button><button class="btn" data-action="close-modal">Tamam</button></div>`);
        } catch (error) { showError(error.message); }
      },
      'first-password': async (f) => {
        try {
          U.user = await U.api('/api/account/password', { method: 'POST', body: { currentPassword: f.elements.currentPassword.value, newPassword: f.elements.newPassword.value } });
          await enter();
        } catch (error) { if (error.status === 401) login(); else showError(error.message); }
      },
      'account-name': act(async (f, v) => {
        U.user = await U.api('/api/account', { method: 'PATCH', body: { name: v.name } });
        await U.reload();
        closeModal(); toast('Ad güncellendi.');
      }),
      'account-password': act(async (f) => {
        U.user = await U.api('/api/account/password', { method: 'POST', body: { currentPassword: f.elements.currentPassword.value, newPassword: f.elements.newPassword.value } });
        closeModal(); toast('Parola değiştirildi.');
      }),
      'close-account': act(async (f) => {
        await U.api('/api/account', { method: 'DELETE', body: { currentPassword: f.elements.currentPassword.value } });
        login('Hesabın kapatıldı.');
      })
    },
    click: { copyText: text => U.copy(text) },
    change: {
      '#field-server': updateServerForm,
      '#field-kind': el => { if (el.closest('[data-form="signup"]')) applyKind(el.value); }
    }
  });
})();
