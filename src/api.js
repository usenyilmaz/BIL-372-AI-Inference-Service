/* JSON client for the UKUŞ API.

   The API is on the same origin by default (python -m backend serves this site and the API together). A static copy
   of the site, such as GitHub Pages, points at a running server with <meta name="ukus-api" content="https://…"> in
   index.html; that server's CORS_ORIGINS must include the site, and the session cookie travels with the request. */
(() => {
  const U = window.UKUS;
  const configured = document.querySelector('meta[name="ukus-api"]')?.content?.trim() || '';
  const base = configured.replace(/\/+$/, '');

  U.apiUrl = path => base + path;
  U.apiHost = () => (base ? new URL(base).host : location.host) || 'UKUŞ API';
  U.apiInit = (init = {}) => ({ ...init, credentials: base ? 'include' : 'same-origin' });

  U.api = async function api(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetch(U.apiUrl(path), U.apiInit({
        method,
        headers: { 'X-UKUS-Request': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }));
    } catch {
      throw Object.assign(new Error(`Sunucuya ulaşılamıyor (${U.apiHost()}). UKUŞ sunucusu çalışıyor mu?`), { status: 0 });
    }
    if (response.status === 204) return;
    // Cevap UKUŞ API'sinden değilse (ör. GitHub Pages'in HTML 404/405 sayfası) bu sitede backend yoktur.
    if (!(response.headers.get('content-type') || '').includes('application/json')) {
      throw Object.assign(new Error(`Bu adreste UKUŞ sunucusu yok (${U.apiHost()}). Siteyi backend ile aç (python -m backend ya da .\\run-local.cmd) ya da index.html'deki ukus-api adresini bir sunucuya yönlendir.`), { status: 0 });
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message || (response.status === 422 ? 'Formdaki bilgileri kontrol edin.' : 'İstek tamamlanamadı.');
      throw Object.assign(new Error(message), { status: response.status, code: data.code });
    }
    return data;
  };
})();
