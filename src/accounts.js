/* Canlı hesap ekranları. Test/statik ön izlemede eski demo giriş noktası korunur. */
(() => {
  const U = window.UKUS;
  const app = () => document.querySelector('#app');
  const safe = U.escape;
  const views = [];
  let user = null;

  function input(label, name, type = 'text', attrs = '') {
    return `<label class="field">${label}<input name="${name}" type="${type}" ${attrs} required></label>`;
  }
  function draw(title, content) {
    app().innerHTML = `<main id="main" class="page"><section class="page-content"><div class="panel">
      <h1>${safe(title)}</h1>${content}<p role="status" aria-live="polite"></p></div></section></main>`;
  }
  function notice(message) {
    app().querySelector('[role="status"]').textContent = message;
  }
  function login() {
    user = null;
    draw('Giriş yap', `<form data-live="login">${input('E-posta','email','email','autocomplete="username"')}
      ${input('Parola','password','password','autocomplete="current-password"')}
      <button class="btn primary">Giriş yap</button></form>
      <button class="btn" data-live-click="signup">Hesap oluştur</button>`);
  }
  function signup() {
    draw('Hesap oluştur', `<form data-live="signup"><label class="field">Hesap türü<select name="kind">
      <option value="individual">Bireysel</option><option value="organization">Kurumsal</option></select></label>
      ${input('Ad soyad','fullName','text','maxlength="160"')}
      <label class="field" hidden>Organizasyon adı<input name="organizationName" maxlength="160" disabled></label>
      ${input('E-posta','email','email')}${input('Parola (en az 10 karakter)','password','password','minlength="10" autocomplete="new-password"')}
      <button class="btn primary">Kaydol</button></form><button class="btn" data-live-click="login">Girişe dön</button>`);
  }
  function home() {
    draw(user.name, `<p>${safe(user.email)}</p><nav>${views.filter(v=>v.visible(user)).map(v=>
      `<button class="btn" data-live-click="${v.id}">${safe(v.label)}</button>`).join('')}
      <button class="btn" data-live-click="logout">Çıkış yap</button></nav>`);
    if (user.mustChangePassword) notice('Devam etmek için geçici parolanızı değiştirin.');
  }
  async function submit(form) {
    const values = Object.fromEntries(new FormData(form));
    if (form.dataset.live === 'login') {
      user = await U.api('/api/auth/login',{method:'POST',body:values});
      home();
    } else if (form.dataset.live === 'signup') {
      const result = await U.api('/api/auth/signup',{method:'POST',body:values});
      draw('Hesabınız oluşturuldu', `<p>İlk API anahtarınızı şimdi kopyalayın. Bu anahtar yalnızca bir kez gösterilir.</p>
        <code>${safe(result.apiKey)}</code><p><button class="btn" data-live-click="login">Giriş yap</button></p>`);
    } else {
      await views.find(v=>v.id === form.dataset.live).submit(values,user,form);
    }
  }
  function handleError(error) {
    if (error.status === 401) login();
    notice(error.message);
  }
  async function start() {
    if (!window.fetch || location.protocol === 'file:') return U.start();
    try { user = await U.api('/api/auth/me'); }
    catch(error) {
      if (error.status === 404) return U.start();
      login();
      if (error.status !== 401) notice(error.message);
    }
    if (user) home();
    app().addEventListener('change',e=>{
      if(e.target.name === 'kind') {
        const field = e.target.form.elements.organizationName;
        field.disabled = field.parentElement.hidden = e.target.value !== 'organization';
        field.required = !field.disabled;
      }
    });
    app().addEventListener('submit',async e=>{
      if (!e.target.dataset.live) return;
      e.preventDefault();
      const button=e.submitter || e.target.querySelector('button');
      if(button.disabled) return;
      button.disabled=true;
      try { await submit(e.target); } catch(error) { handleError(error); }
      finally {button.disabled=false;}
    });
    app().addEventListener('click',async e=>{
      const action=e.target.closest('[data-live-click]')?.dataset.liveClick;
      if(!action) return;
      try {
        if(action === 'signup') signup();
        else if(action === 'login') login();
        else if(action === 'home') home();
        else if(action === 'logout') { await U.api('/api/auth/logout',{method:'POST'}); login(); }
        else await views.find(v=>v.id===action).open(user);
      } catch(error) {handleError(error);}
    });
  }
  U.accounts={start,views,draw,input,home,login,notice,safe,
    back:'<button class="btn" data-live-click="home">Hesaba dön</button>'};
})();
