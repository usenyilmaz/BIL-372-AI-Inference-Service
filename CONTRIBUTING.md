# Paralel geliştirme rehberi

Üç kişi aynı anda çalışırken merge conflict çıkmaması için kod alanlara bölünmüştür. Her dosyanın tek bir sahibi vardır. Sahip olmadığın dosyaya yalnızca küçük ve ayrı bir PR ile, sahibine haber vererek dokun.

## Sahiplik

Dağılım, [MySQL görev dağılımı](docs/mysql-is-dagilimi.md) ile aynıdır.

| Alan | Sahip | Arayüz | Seed verisi | Test | SQL |
| --- | --- | --- | --- | --- | --- |
| Kimlik, organizasyon, takım, proje | Anıl Serdar Ünal | `src/identity.js` | `src/data/identity.js` | `tests/identity.test.cjs` | `db/00_database.sql`, `db/10_identity.sql` |
| Sağlayıcı, model, fiyat | Ural Şenyılmaz | `src/models.js` | `src/data/models.js` | `tests/models.test.cjs` | `db/20_models_access.sql` |
| API anahtarı, MCP | Ural Şenyılmaz | `src/access.js` | `src/data/access.js` | `tests/access.test.cjs` | `db/20_models_access.sql` |
| Inference isteği, kapasite, kayıtlar | Ural Şenyılmaz | `src/inference.js` | `src/data/inference.js` | `tests/inference.test.cjs` | `db/40_inference.sql`, `db/50_business_rules.sql` |
| Abonelik, indirim, fatura, ödeme | Yavuz Selim Oktar | `src/billing.js` | `src/data/billing.js` | `tests/billing.test.cjs` | `db/30_billing.sql`, `db/51_rules_billing.sql` |
| Genel bakış paneli | Yavuz Selim Oktar | `src/overview.js` | — | `tests/overview.test.cjs` | — |
| Kurulum sırası | Yavuz (koordinasyon) | — | — | — | Dosya adındaki numara sırası: `db/NN_*.sql`, sonra `seed/anil` → `seed/ural` → `seed/yavuz` |

Backend route'ları da aynı alanlara göre ayrılır: `server/routes/identity.mjs` (Anıl), `server/routes/models.mjs`, `server/routes/access.mjs`, `server/routes/inference.mjs` (Ural), `server/routes/billing.mjs` (Yavuz). Sunucu bu klasördeki her `.mjs` dosyasını kendisi yükler; yeni dosya eklemek için `serve.mjs`'yi düzenlemen gerekmez.

**Ortak dosyalar** (herkes dokunabilir, ama yalnızca ayrı ve küçük PR ile): `src/core.js`, `src/main.js`, `index.html`, `styles.css`, `tests/helpers/fixture.cjs`, `serve.mjs`, `server/http.mjs`, `package.json`, `README.md`, `CONTRIBUTING.md`.

## Arayüz modülü nasıl çalışır

Her modül bir IIFE'dir ve iki çağrı yapar:

```js
U.provide({ activeSub, sidebarUsage });     // başka modüllerin çağırabileceği fonksiyonlar
U.register({
  state:   { invoices: [] },                // bu modülün state alanları
  filters: { overviewMonth: '2026-10' },    // bu modülün filtreleri
  pages:   [{ id, section, order, icon, label, render, visible?, redirect?, badge?, workbench? }],
  sidebar: [{ order, render }],             // kenar çubuğuna eklenen bölümler
  actions: { 'new-key': fn },               // data-action="new-key"
  click:   { payInvoice: (value, button) => {} },  // data-pay-invoice="..."
  forms:   { payment: (form, values) => {} },      // <form data-form="payment">, değerler trim edilmiş
  input:   { '#log-search': el => {} },     // CSS seçicisine göre input olayı
  change:  { '#overview-month': el => {} }, // CSS seçicisine göre change olayı
  keydown: e => {},
  on:      { init, render, account, project } // yaşam döngüsü kancaları
});
```

- **Yeni ekran, buton, form veya filtre eklemek için `core.js`'yi düzenleme.** Kendi modülünde `register` ile ekle.
- Aynı sayfa id'si, action, form, `click` anahtarı, state alanı, filtre veya `provide` adı iki modülde tanımlanırsa uygulama açılırken hata verir. Böylece iki dalın aynı adı kullandığı, merge sonrası sessizce ezilmek yerine hemen görünür.
- Başka bir modülün fonksiyonunu çağırma anında `U.fonksiyon()` ile çağır (ör. `U.activeSub()`). Kendinden önce yüklenen modüllerin fonksiyonlarını dosya başında `const { cost } = U;` ile alabilirsin. Yükleme sırası `index.html`'dedir: `core` → `identity` → `models` → `access` → `inference` → `billing` → `overview` → `main`.
- Başka modülün state'ini değiştirmen gerekiyorsa o modülün sağladığı fonksiyonu kullan veya bir kanca yayınla. Örneğin proje değiştirirken `U.selectProject(id)` çağrılır; oturumu sıfırlamak inference modülünün `project` kancasının işidir.
- Uzun HTML şablonlarını tek satıra yazma. Satırları `[...].join('')` dizisine bölerek yaz. Böylece iki kişi aynı ekranın farklı bölümlerini değiştirdiğinde git satırları ayrı ayrı birleştirebilir.

## Çalışma akışı

1. `main`'den kendi dalını aç: `anil/...`, `ural/...`, `yavuz/...`.
2. Her gün `main`'i kendi dalına al (`git pull --rebase origin main` veya merge). PR'ları 1–2 günden uzun açık tutma.
3. Ortak dosyada veya ortak bir alan adında (ör. `customer_id` tipi, durum değerleri, DTO alan adları) değişiklik gerekiyorsa önce ayrı, küçük bir PR aç ve diğer iki kişiye haber ver. Kendi alanındaki PR'a karıştırma.
4. PR'dan önce `npm run check` ve `npm test` çalıştır. İkisi de geçmeden merge etme.
5. Merge sırası SQL bağımlılığını izler: Anıl (`00`, `10`, `2x` hesap dosyaları) → Ural (`20`) → Yavuz (`30`) → Ural (`40`, `50_business_rules`) → Yavuz (`51_rules_billing`). Şema dosyaları adlarındaki numara sırasıyla kurulur; yeni dosya eklerken boş bir numara seç ve bağımlı olduğu dosyalardan büyük olsun. Arayüz PR'ları bu sırayı beklemek zorunda değildir.
6. İnceleme çaprazdır: Anıl Ural'ın, Ural Yavuz'un, Yavuz Anıl'ın PR'ını gözden geçirir.

## Komutlar

```bash
npm install      # yalnızca testler için (jsdom)
npm run dev      # http://127.0.0.1:3000 — arayüz ve /api/* route'ları
npm run check    # tüm .js/.mjs dosyalarında sözdizimi kontrolü
npm test         # tests/*.test.cjs
```
