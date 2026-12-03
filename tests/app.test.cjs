// Arayüzün API ile çalıştığı ana akışlar: giriş, hesap türüne göre sayfalar, yazma ve akışlı yanıt.
// Sunucu yerine sahte bir fetch kullanılır; her uç, gerçek backend'in döndürdüğü biçimde yanıt verir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

const INDIVIDUAL = { kind: 'individual', id: '2', customerId: '2', name: 'Deniz Kaya', email: 'deniz@example.com', role: null, mustChangePassword: false };
const PROVIDER = { kind: 'provider', id: '3', customerId: null, name: 'Açık Model Lab', email: 'lab@example.com', role: null, mustChangePassword: false };
const model = { contextLength: 2048, id: 1, name: 'Claude Sonnet', providerId: 1, providerName: 'Anthropic', servedBy: 'provider', inputPrice: '3.00000000', outputPrice: '15.00000000', cacheHitPrice: '0.30000000', priceValidFrom: '2026-10-01T00:00:00Z' };
const period = { id: 1, inputPrice: '3.00000000', outputPrice: '15.00000000', cacheHitPrice: '0.30000000', validFrom: '2026-10-01T00:00:00Z' };
const request = { id: 9, projectId: 1, projectName: 'personal-sandbox', keyId: 3, keyLabel: 'dev-key', modelId: 1, modelName: 'Claude Sonnet', providerName: 'Anthropic', servedModel: 'qwen3', status: 'success', errorCode: null, inputTokens: 100, outputTokens: 50, cacheHitTokens: 0, cost: '0.00105000', createdAt: '2026-11-20T10:00:00Z', finishedAt: '2026-11-20T10:00:01Z', durationMs: 800 };

const ROUTES = {
  'GET /api/chat/settings': { enabled: false, retentionDays: 30 },
  'GET /api/projects': [{ id: 1, name: 'personal-sandbox', teamIds: [], requests: 1, cost: '0.00105000' }],
  'GET /api/keys': [{ id: 3, label: 'dev-key', hint: 'a9f2', projectId: 1, projectName: 'personal-sandbox', ownerUserId: null, ownerName: null, createdAt: '2026-11-01T10:00:00Z', revokedAt: null }],
  'GET /api/mcp/connections': [],
  'GET /api/models': [model],
  'GET /api/models/1/prices': [period],
  'GET /api/requests': { items: [request], total: 1, page: 1, pageSize: 20 },
  'GET /api/requests/summary': [{ period: '2026-11', keyId: 3, projectId: 1, modelId: 1, modelName: 'Claude Sonnet', providerName: 'Anthropic', requests: 1, success: 1, errors: 0, cancelled: 0, inputTokens: 100, outputTokens: 50, cacheHitTokens: 0, cost: '0.00105000', lastAt: '2026-11-03T10:00:00Z' }],
  'GET /api/requests/daily': [{ day: '2026-11-03', requests: 1 }],
  'GET /api/inference/config': { beta: true, servedModel: 'qwen3', slots: 1, availableSlots: 1 },
  'GET /api/balance': { available: '4.50000000', currency: 'USD' },
  'GET /api/balance/history': [{ at: '2026-11-02T09:00:00Z', kind: 'topup', amount: '5.00000000', requests: 0 }],
  'POST /api/auth/provider-application': { id: '1', status: 'pending' },
  'POST /api/keys': { id: 4, key: 'uk_plain_secret_once', hint: 'once', projectId: 1, label: 'ci-key' },
  'GET /api/provider': { id: 3, name: 'Açık Model Lab', email: 'lab@example.com', maxInstances: 4, running: 1 },
  'GET /api/provider/models': [{ id: 5, name: 'Lab Chat', isActive: true, running: 1 }],
  'GET /api/provider/models/5/prices': [period],
  'GET /api/provider/stats': [{ modelId: 5, modelName: 'Lab Chat', isActive: true, requests: 10, success: 9, errors: 1, cancelled: 0, running: 0, successRate: '90.00', inputTokens: 1000, outputTokens: 500, cacheHitTokens: 0, revenue: '0.12000000' }]
};

// me: oturumdaki hesap (null → 401). Her çağrı calls'a yazılır.
// remote: sayfa backend'siz bir sitede (Pages), UKUŞ sunucusu 127.0.0.1:3000'de; giriş jetonu X-UKUS-Session başlığıyla döner.
function server({ me = INDIVIDUAL, down = false, stream, pages = false, remote = false, routes = {} } = {}) {
  const calls = [];
  const json = { get: name => (name.toLowerCase() === 'content-type' ? 'application/json' : null) };
  const respond = (status, data) => ({ ok: status < 400, status, headers: json, json: async () => data });
  return {
    calls,
    install(w) {
      w.TextDecoder = TextDecoder;
      w.fetch = async (url, init = {}) => {
        if (down) throw new TypeError('Failed to fetch');
        // GitHub Pages: her uç HTML 404 döner, API yoktur.
        const host = new URL(url, 'http://localhost:3000').host;
        if (pages || (remote && host !== '127.0.0.1:3000')) return { ok: false, status: 404, headers: { get: () => 'text/html' }, json: async () => { throw new SyntaxError('html'); } };
        const method = init.method || 'GET', path = new URL(url, 'http://localhost:3000').pathname;
        calls.push({ method, path, query: new URL(url, 'http://localhost:3000').searchParams, host, session: init.headers?.['X-UKUS-Session'], credentials: init.credentials, body: init.body ? JSON.parse(init.body) : undefined });
        if (path === '/api/auth/me' && remote) return calls.at(-1).session === 'tok-1' ? respond(200, INDIVIDUAL) : respond(401, { message: 'Oturum yok.' });
        if (path === '/api/auth/me') return me ? respond(200, me) : respond(401, { message: 'Oturum yok.' });
        if (path === '/api/auth/login') {
          me = INDIVIDUAL;
          const headers = { get: n => (n.toLowerCase() === 'content-type' ? 'application/json' : n.toLowerCase() === 'x-ukus-session' ? 'tok-1' : null) };
          return { ok: true, status: 200, headers, json: async () => me };
        }
        if (path === '/api/inference') return stream;
        const data = { ...ROUTES, ...routes }[`${method} ${path}`];
        return data === undefined ? respond(404, { message: `Bilinmeyen uç: ${method} ${path}` }) : respond(200, data);
      };
    }
  };
}
// Uygulamanın bekleyen isteklerinin bitmesini bekler.
const settle = async w => { for (let i = 0; i < 30; i++) await new Promise(r => w.setTimeout(r, 0)); };

test('oturum yoksa giriş kartı açılır; giriş yapınca hesabın verileriyle çalışma alanı gelir', async t => {
  const api = server({ me: null });
  const { w, q, fill, submit } = fixture(t, { before: api.install });
  await settle(w);
  assert.match(q('.auth-card h1').textContent, /Giriş yap/);
  assert.equal(w.document.querySelector('.sidebar'), null);
  fill('#field-email', 'deniz@example.com');
  fill('#field-password', 'parola-1234');
  submit('[data-form="login"]');
  await settle(w);
  assert.deepEqual(api.calls.find(c => c.path === '/api/auth/login').body, { email: 'deniz@example.com', password: 'parola-1234' });
  assert.match(q('.composer-model').textContent, /Claude Sonnet/);
  assert.match(q('[data-sidebar-usage]').textContent, /\$4\.50/);
  assert.match(q('.workspace-switch').textContent, /Deniz Kaya/);
  assert.doesNotMatch(w.document.body.textContent, /demo/i);
});

test('kaydedilen sohbet girişte listelenir ve yalnızca seçilince okunur', async t => {
  const api = server({ routes: {
    'GET /api/chat/settings': { enabled: true, retentionDays: 14 },
    'GET /api/chat/sessions': [{ id: 'saved', updatedAt: '2026-12-03T11:00:00' }],
    'GET /api/chat/sessions/saved': [{ role: 'user', content: 'Özel bir mesaj', model: '1', requestId: '2' }]
  } });
  const { w, click, q } = fixture(t, { before: api.install });
  await settle(w);
  assert.equal(q('#save-chats').checked, true);
  assert.equal(api.calls.some(c => c.path === '/api/chat/sessions/saved'), false);
  click('[data-session="saved"]');
  await settle(w);
  assert.match(q('.conversation').textContent, /Özel bir mesaj/);
});

test('bağlam dolarsa çalışma alanı mesajı sunucuya göndermez', async t => {
  const api = server();
  const { w, q, fill, submit } = fixture(t, { before: api.install });
  await settle(w);
  assert.equal(q('[role="meter"]').getAttribute('aria-valuemax'), '2048');
  fill('#prompt', 'x'.repeat(8400));
  submit('[data-form="chat"]');
  await settle(w);
  assert.equal(api.calls.some(c => c.path === '/api/inference'), false);
});

test('model sağlayıcısı giriş ekranından başvurur; kişi ve organizasyon alanları gizlenir', async t => {
  const api = server({ me: null });
  const { w, q, fill, submit, click } = fixture(t, { before: api.install });
  await settle(w);
  click('[data-action="auth-provider"]');
  assert.equal(q('#field-kind').value, 'provider');
  assert.equal(q('[data-person-field]').hidden, true);
  assert.equal(q('[data-org-field]').hidden, true);
  fill('#field-providerName', 'Açık Model Lab');
  fill('#field-email', 'ops@lab.example');
  fill('#field-password', 'lab-password-123');
  submit('[data-form="signup"]');
  await settle(w);
  assert.deepEqual(api.calls.find(c => c.path === '/api/auth/provider-application').body,
    { name: 'Açık Model Lab', email: 'ops@lab.example', password: 'lab-password-123' });
  assert.match(q('.auth-card h1').textContent, /Başvurun alındı/);
});

test('sunucuya ulaşılamazsa giriş kartı bunu söyler', async t => {
  const { w, q } = fixture(t, { before: server({ down: true }).install });
  await settle(w);
  assert.match(q('.auth-offline').textContent, /UKUŞ sunucusuna ulaşılamıyor/);
});

test('backend olmayan bir sitede (GitHub Pages) giriş kartı bunu açıkça söyler', async t => {
  const { w, q } = fixture(t, { before: server({ pages: true }).install });
  await settle(w);
  assert.match(q('.auth-offline').textContent, /yalnızca sitenin görünümünü gösteriyor.*run-local\.cmd -Sample/s);
  assert.equal(q('[data-form="login"] [type="submit"]').disabled, true);
});

test('sunucu seçimi geçici olarak işaretli; yalnızca açık sunucular seçilebilir', async t => {
  const { w, q } = fixture(t, { before: server({ pages: true }).install });
  await settle(w);
  assert.match(q('.auth-server').textContent, /GEÇİCİ/);
  assert.match(q('label[for="field-server"]').textContent, /geçici/);
  const options = [...w.document.querySelectorAll('#field-server option')].filter(o => o.value !== '__other');
  assert.ok(options.length >= 2 && options.every(o => o.disabled && /kapalı/.test(o.textContent)));
  assert.equal(q('[data-server-connect]').disabled, true);
});

test('geçici sunucu seçimi: açık sunucuya sayfa yenilenmeden bağlanır, oturum başlıkla taşınır, hiçbir şey saklanmaz', async t => {
  const api = server({ remote: true, me: null });
  const { w, q, fill, submit } = fixture(t, { before: api.install });
  await settle(w);
  assert.ok(q('.auth-offline'));
  assert.equal(q('#field-server').value, 'http://127.0.0.1:3000');   // tek açık sunucu kendiliğinden seçilir
  submit('[data-form="api-server"]');
  await settle(w);
  assert.equal(w.document.querySelector('.auth-offline'), null);    // bağlanınca açıklama kaybolur
  assert.match(q('[data-server-line]').textContent, /127\.0\.0\.1:3000.*GEÇİCİ/);
  fill('#field-email', 'deniz@example.com');
  fill('#field-password', 'parola-1234');
  submit('[data-form="login"]');
  await settle(w);
  assert.match(q('.workspace-switch').textContent, /Deniz Kaya/);
  const after = api.calls.filter(c => c.path === '/api/projects');
  assert.ok(after.length && after.every(c => c.host === '127.0.0.1:3000' && c.session === 'tok-1' && c.credentials === 'omit'));
  assert.equal(w.localStorage.length + w.sessionStorage.length, 0);  // seçim ve jeton tarayıcıda saklanmaz
});

test('bireysel hesap organizasyon ve faturalandırma yerine bakiye sayfasını görür', async t => {
  const { w, q, click } = fixture(t, { before: server().install });
  await settle(w);
  const pages = [...w.document.querySelectorAll('.nav-item')].map(b => b.dataset.page);
  assert.ok(pages.includes('balance') && !pages.includes('organization') && !pages.includes('billing') && !pages.includes('provider'));
  click('[data-page="balance"]');
  assert.match(q('[data-balance]').textContent, /\$4\.5000/);
  assert.equal(w.document.querySelectorAll('[data-balance-row="topup"]').length, 1);
});

test('istek satırları toplu indirilmez: özet sunucudan gelir, kayıt listesi sunucuda süzülüp sayfalanır (#66)', async t => {
  const api = server();
  const { w, q, click } = fixture(t, { before: api.install });
  await settle(w);
  const requests = () => api.calls.filter(c => c.path === '/api/requests');
  assert.ok(api.calls.some(c => c.path === '/api/requests/summary'));
  assert.ok(requests().every(c => Number(c.query.get('pageSize')) <= 20), 'girişte bütün kayıtlar istenmemeli');
  click('[data-page="overview"]');
  await settle(w);
  const month = q('#overview-month');
  month.value = '2026-11';
  month.dispatchEvent(new w.Event('change', { bubbles: true }));
  await settle(w);
  assert.match(q('[data-overview-stat="requests"] .stat-value').textContent, /^1$/);
  assert.ok(q('[data-project-usage="1"]'));
  assert.ok(api.calls.some(c => c.path === '/api/requests/daily' && /^\d{4}-\d{2}$/.test(c.query.get('month'))));
  click('[data-page="logs"]');
  await settle(w);
  assert.ok(q('[data-log="9"]'));
  const status = q('#log-status');
  status.value = 'error';
  status.dispatchEvent(new w.Event('change', { bubbles: true }));
  await settle(w);
  const last = requests().at(-1).query;
  assert.equal(last.get('status'), 'error');
  assert.equal(last.get('page'), '1');
});

test('yeni API anahtarı sunucuda oluşturulur ve düz hâli bir kez gösterilir', async t => {
  const api = server();
  const { w, q, fill, submit, click } = fixture(t, { before: api.install });
  await settle(w);
  click('[data-page="keys"]');
  assert.match(q('[data-key-row="3"]').textContent, /uk_••••••••a9f2/);
  click('[data-action="new-key"]');
  fill('#field-name', 'ci-key');
  submit('[data-form="key"]');
  await settle(w);
  assert.deepEqual(api.calls.find(c => c.method === 'POST' && c.path === '/api/keys').body, { projectId: 1, label: 'ci-key' });
  assert.match(q('#modal .code-block').textContent, /uk_plain_secret_once/);
});

test('mesaj /api/inference akışıyla yanıtlanır; tokenlar ve maliyet yanıtın altında görünür', async t => {
  const events = ['event: start\ndata: {"requestId": "77", "servedModel": "Anthropic · Claude Sonnet", "servedBy": "provider", "provider": "Anthropic", "fallback": false}\n\n', 'event: delta\ndata: {"text": "Merhaba!"}\n\n',
    'event: done\ndata: {"requestId": "77", "status": "success", "inputTokens": 12, "outputTokens": 3, "cacheHitTokens": 0, "cost": "0.00008100"}\n\n'];
  const chunks = events.map(e => new TextEncoder().encode(e));
  const stream = { ok: true, status: 200, body: { getReader: () => ({ read: async () => (chunks.length ? { value: chunks.shift(), done: false } : { value: undefined, done: true }) }) } };
  const api = server({ stream });
  const { w, q, fill, submit } = fixture(t, { before: api.install });
  await settle(w);
  fill('#prompt', 'Selam');
  submit('#chat-form');
  await settle(w);
  const sent = api.calls.find(c => c.path === '/api/inference').body;
  assert.equal(sent.modelId, 1);
  assert.equal(sent.projectId, 1);
  assert.deepEqual(sent.messages, [{ role: 'user', content: 'Selam' }]);
  assert.match(q('.conversation').textContent, /Merhaba!/);
  assert.match(q('.message-footer').textContent, /12 giriş.*3 çıkış/);
  assert.match([...w.document.querySelectorAll('[data-answered-by]')].at(-1).textContent, /SAĞLAYICI SUNUCUSU · Anthropic/);
});

test('sağlayıcı sunucusu yanıt sırasında koparsa yarım metin atılır, yanıt yerel yedekten gelir (#46)', async t => {
  const events = ['event: start\ndata: {"requestId": "80", "servedModel": "Anthropic · Claude Sonnet", "servedBy": "provider", "provider": "Anthropic", "fallback": false}\n\n',
    'event: delta\ndata: {"text": "Yarım cev"}\n\n',
    'event: fallback\ndata: {"requestId": "81", "previousRequestId": "80", "servedModel": "qwen3-0.6b", "servedBy": "local", "provider": null, "fallback": true, "restart": true}\n\n',
    'event: delta\ndata: {"text": "Tam yanıt."}\n\n',
    'event: done\ndata: {"requestId": "81", "status": "success", "inputTokens": 5, "outputTokens": 2, "cacheHitTokens": 0, "cost": "0.00001000"}\n\n'];
  const chunks = events.map(e => new TextEncoder().encode(e));
  const stream = { ok: true, status: 200, body: { getReader: () => ({ read: async () => (chunks.length ? { value: chunks.shift(), done: false } : { value: undefined, done: true }) }) } };
  const api = server({ stream });
  const { w, q, fill, submit } = fixture(t, { before: api.install });
  await settle(w);
  fill('#prompt', 'Selam');
  submit('#chat-form');
  await settle(w);
  const text = q('.conversation').textContent;
  assert.match(text, /Tam yanıt\./);
  assert.doesNotMatch(text, /Yarım cev/);
  assert.match([...w.document.querySelectorAll('[data-answered-by]')].at(-1).textContent, /YEREL YEDEK · qwen3-0\.6b · sağlayıcı sunucusu yanıt sırasında koptu/);
});

test('sağlayıcı hesabı yalnızca sağlayıcı panelini ve kendi istatistiklerini görür', async t => {
  const { w, q } = fixture(t, { before: server({ me: PROVIDER }).install });
  await settle(w);
  const pages = [...w.document.querySelectorAll('.nav-item')].map(b => b.dataset.page);
  assert.deepEqual(pages, ['provider']);
  assert.match(q('[data-provider-usage]').textContent, /1 \/ 4/);
  assert.match(q('[data-model-usage="5"]').textContent, /Lab Chat/);
});
