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
  function card(title, intro, body, error = '') {
    document.title = `UKUŞ AI · ${title}`;
    closeModal();
    $('#app').innerHTML = `<main id="main" class="auth-page"><div class="auth-top">${U.themeButton()}</div><section class="auth-card">${brand}<h1>${escape(title)}</h1>${intro ? `<p>${intro}</p>` : ''}${body}<p class="auth-error" role="alert">${escape(error)}</p></section><p class="auth-foot">UKUŞ AI · BİL 372</p></main>`;
  }
  const showError = message => { const el = $('.auth-error'); if (el) el.textContent = message; };

  function login(error = '') {
    U.user = null;
    card('Giriş yap', 'Hesabınla devam et.', [
      '<form data-form="login">',
      field('E-posta', 'email', 'ad@ornek.com', 'email', 'autocomplete="username" maxlength="254"'),
      field('Parola', 'password', '', 'password', 'autocomplete="current-password" maxlength="256"'),
      '<button class="btn primary" type="submit">Giriş yap</button></form>',
      '<div class="auth-switch">Hesabın yok mu? <button class="link-btn" type="button" data-action="auth-signup">Hesap oluştur</button></div>'
    ].join(''), error);
  }
  function signup() {
    card('Hesap oluştur', 'Bireysel hesap ön ödemelidir (bakiye yüklenir); kurumsal hesap aylık faturalanır.', [
      '<form data-form="signup">',
      '<div class="form-field"><label for="field-kind">Hesap türü</label><select id="field-kind" name="kind"><option value="individual">Bireysel</option><option value="organization">Kurumsal</option></select></div>',
      field('Ad soyad', 'fullName', '', 'text', 'maxlength="160" autocomplete="name"'),
      '<div class="form-field" data-org-field hidden><label for="field-organizationName">Organizasyon adı</label><input id="field-organizationName" name="organizationName" maxlength="160" disabled></div>',
      field('E-posta', 'email', 'ad@ornek.com', 'email', 'maxlength="254" autocomplete="email"'),
      field('Parola (en az 10 karakter)', 'password', '', 'password', 'minlength="10" maxlength="256" autocomplete="new-password"'),
      '<button class="btn primary" type="submit">Kaydol</button></form>',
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
      user.customerId ? ['Müşteri', U.customer()?.name] : null, ['E-posta', user.email]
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
      `<div class="account-actions">${editable ? '<button class="btn danger" data-action="close-account">Hesabı kapat</button>' : ''}<button class="btn primary" data-action="logout" style="margin-left:auto">${icon('external')} Çıkış yap</button></div>`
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
    try { U.user = await U.api('/api/auth/me'); } catch (error) { return login(error.status === 401 ? '' : error.message); }
    try { await enter(); } catch (error) { login(error.status === 401 ? '' : error.message); }
  }

  U.provide({ act, fail, accounts: { start, login } });

  U.register({
    actions: {
      'account': accountModal,
      'close-account': closeAccountModal,
      'auth-signup': signup,
      'auth-login': () => login(),
      'logout': act(async () => { await U.api('/api/auth/logout', { method: 'POST' }); history.replaceState(null, '', location.pathname); login(); })
    },
    forms: {
      login: async (f, v) => {
        try { await signIn(v.email, f.elements.password.value); await enter(); }
        catch (error) { showError(error.message); }
      },
      signup: async (f, v) => {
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
      '#field-kind': el => {
        const box = $('[data-org-field]'), input = box.querySelector('input'), org = el.value === 'organization';
        box.hidden = !org; input.disabled = !org; input.required = org;
      }
    }
  });
})();
