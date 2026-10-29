// Ortak — sunucunun ayakta olduğunu gösterir. Veritabanı bağlantısı henüz yok.
import { sendJson } from '../http.mjs';

export default [
  { method: 'GET', path: '/api/health', handler: (req, res) => sendJson(res, 200, { ok: true, database: 'not_configured' }) }
];
