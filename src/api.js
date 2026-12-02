/* JSON client for the UKUŞ API.

   Which server: the one chosen on the sign-in card ("Sunucu (geçici)"), else the one written into <meta name="ukus-api">
   (GitHub Pages fills it from the repository variable UKUS_API_URL at deploy time), else the same origin
   (python -m backend serves the site and the API together). The choice lives only in this page's memory: nothing is
   stored in the browser, and a reload returns to the default.

   On the same origin the session is the httpOnly cookie. Against another origin, browsers block third-party cookies,
   so the server returns the session token in the X-UKUS-Session header and the client sends it back as a header; the
   token is also kept only in memory. The server must list this site in CORS_ORIGINS.

   GEÇİCİ: Sunucu seçimi, kalıcı bir sunucu (barındırma) kurulana kadar GitHub Pages sitesini bir tünele ya da bir
   geliştiricinin bilgisayarındaki sunucuya bağlamak içindir. Kalıcı sunucu gelince UKUS_API_URL sabitlenir ve seçim
   kaldırılır. Takip: #48. */
(() => {
  const U = window.UKUS;
  const clean = url => (url || '').trim().replace(/\/+$/, '');
  const published = clean(document.querySelector('meta[name="ukus-api"]')?.content);
  let chosen = null;        // null: varsayılan (yayındaki adres ya da bu site); 'same': bu siteyi sunan sunucu; yoksa adres
  let token = '';           // başka kökende oturum jetonu (yalnızca bellekte)
  const base = () => (chosen === 'same' ? '' : chosen || published);
  const crossOrigin = () => Boolean(base()) && new URL(base(), location.href).origin !== location.origin;

  U.apiUrl = path => base() + path;
  U.apiHost = () => (base() ? new URL(base(), location.href).host : location.host) || 'UKUŞ API';
  U.apiServer = () => ({ base: base(), published, chosen, crossOrigin: crossOrigin() });
  U.apiInit = (init = {}) => {
    const away = crossOrigin();
    // ngrok'un ücretsiz alan adı tarayıcı isteklerine önce bir uyarı sayfası gösterir; bu başlık onu atlar.
    const headers = { ...(init.headers || {}), ...(away && token ? { 'X-UKUS-Session': token } : {}), ...(away ? { 'ngrok-skip-browser-warning': '1' } : {}) };
    return { ...init, headers, credentials: away ? 'omit' : 'same-origin' };
  };
  // Sunucunun verdiği yeni oturum jetonunu tutar (giriş, parola değişikliği).
  U.apiRemember = response => { const next = response.headers.get('X-UKUS-Session'); if (crossOrigin() && next) token = next; };
  U.apiForget = () => { token = ''; };
  // Bir sunucu açık mı: /api/health JSON dönüyorsa (3 sn). '' bu siteyi sunan sunucudur.
  U.apiProbe = async url => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 3000);
    try {
      const r = await fetch(`${clean(url)}/api/health`, { signal: ctl.signal, headers: { 'ngrok-skip-browser-warning': '1' } });
      return (r.headers.get('content-type') || '').includes('application/json');
    } catch { return false; } finally { clearTimeout(timer); }
  };
  // GEÇİCİ (kalıcı sunucu gelince kaldırılacak): sunucuyu değiştirir; sayfa yenilenmez, oturum sıfırlanır.
  U.setApiServer = url => { chosen = url === 'same' ? 'same' : clean(url) || null; token = ''; };

  U.api = async function api(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetch(U.apiUrl(path), U.apiInit({
        method,
        headers: { 'X-UKUS-Request': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }));
    } catch {
      throw Object.assign(new Error(`Sunucuya ulaşılamıyor (${U.apiHost()}). UKUŞ sunucusu çalışıyor mu?`), { status: 0, code: 'unreachable' });
    }
    U.apiRemember(response);
    if (response.status === 204) return;
    // Cevap UKUŞ API'sinden değilse (ör. GitHub Pages'in HTML 404/405 sayfası) bu adreste backend yoktur.
    if (!(response.headers.get('content-type') || '').includes('application/json')) {
      throw Object.assign(new Error(`Bu adreste UKUŞ sunucusu yok (${U.apiHost()}).`), { status: 0, code: 'no_backend' });
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message || (response.status === 422 ? 'Formdaki bilgileri kontrol edin.' : 'İstek tamamlanamadı.');
      throw Object.assign(new Error(message), { status: response.status, code: data.code });
    }
    return data;
  };
})();
