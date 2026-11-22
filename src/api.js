/* Aynı kaynaktaki FastAPI için ortak JSON istemcisi. */
window.UKUS.api = async function api(path, {method = 'GET', body} = {}) {
  const response = await fetch(path, {
    method, credentials: 'same-origin',
    headers: {'X-UKUS-Request':'1', ...(body ? {'Content-Type':'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined
  });
  if (response.status === 204) return;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || (response.status === 422 ? 'Formdaki bilgileri kontrol edin.' : 'İstek tamamlanamadı.');
    throw Object.assign(new Error(message), {status:response.status, code:data.code});
  }
  return data;
};
