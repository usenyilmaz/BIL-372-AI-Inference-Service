// run_ural.mjs — sahibi: Ural Şenyılmaz.
// Atılabilir bir veritabanı kurar, db/ dosyalarını sırayla uygular, ural_tests.sql ve eşzamanlılık senaryolarını çalıştırır.
// Bağımlılık yok; mysql istemcisini kullanır. npm test'e dahil değildir, çalışan bir MySQL ister.
//
//   MYSQL_BIN=... MYSQL_PORT=3306 MYSQL_USER=root MYSQL_PWD=... node db/tests/run_ural.mjs
//
// Dikkat: UKUS_TEST_DB (varsayılan ukus_ural_test) silinip yeniden oluşturulur.
// Test bitince (geçse de kalsa da) bu veritabanı silinir; incelemek için UKUS_TEST_KEEP=1 ile bırakılabilir.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const here = dirname(fileURLToPath(import.meta.url));
const dbDir = join(here, '..');
const BIN = process.env.MYSQL_BIN || 'mysql';
const DB = process.env.UKUS_TEST_DB || 'ukus_ural_test';
const CONN = [
  '--protocol=tcp', `--host=${process.env.MYSQL_HOST || '127.0.0.1'}`, `--port=${process.env.MYSQL_PORT || '3306'}`,
  `--user=${process.env.MYSQL_USER || 'root'}`, '--default-character-set=utf8mb4', '--batch', '--skip-column-names', '--unbuffered',
];

let passed = 0, failed = 0;
const check = (name, actual, expected) => {
  if (String(actual) === String(expected)) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}: gerçek=${actual} beklenen=${expected}`); }
};

function client(database = DB) {
  return spawn(BIN, [...CONN, ...(database ? [database] : [])], { stdio: ['pipe', 'pipe', 'pipe'] });
}

function run(sql, database = DB) {
  return new Promise((resolve, reject) => {
    const child = client(database);
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, out: out.trim(), err: err.trim() }));
    child.stdin.end(sql);
  });
}

async function must(sql, label, database = DB) {
  const r = await run(sql, database);
  if (r.code !== 0) throw new Error(`${label} başarısız:\n${r.err}`);
  return r.out;
}

const scalar = async sql => must(sql, sql.slice(0, 60));
const applyFile = (rel, base = dbDir) => must(readFileSync(join(base, rel), 'utf8'), rel);
const tableExists = async name => (await scalar(
  `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '${name}'`)) === '1';

const reserveSql = (key, model, idem) =>
  `CALL sp_inference_reserve(${key}, ${model}, '${idem}', 'local', 'qwen3-0.6b', @id, @st, @rep); SELECT CONCAT_WS('|', @id, @st, @rep);`;
const errno = r => (/ERROR (\d+)/.exec(r.err) || [])[1] || (r.code === 0 ? 'ok' : `exit${r.code}`);
const running = provider => scalar(`SELECT COUNT(*) FROM inference_request r
  JOIN model_price p ON p.price_id = r.price_id JOIN ai_model m ON m.model_id = p.model_id
  WHERE r.status = 'running' AND m.provider_id = ${provider}`);
const finishAllRunning = async () => {
  const ids = (await scalar(`SELECT request_id FROM inference_request WHERE status = 'running'`)).split(/\s+/).filter(Boolean);
  for (const id of ids) await must(`CALL sp_inference_finish(${id}, 'cancelled', 0, 0, 0, NULL, @a, @b, @c);`, 'temizlik');
};

// Sağlayıcı satırını başka bir bağlantıda kilitli tutar; böylece yarışan çağrıların gerçekten aynı anda
// kilit beklediği sayılarak kanıtlanır, zamanlama şansına bırakılmaz.
async function withProviderHeld(provider, starters) {
  return withRowHeld(`SELECT provider_id FROM provider WHERE provider_id = ${provider} FOR UPDATE`, starters);
}

async function withRowHeld(lockSql, starters) {
  const holder = client();
  let holderOut = '';
  holder.stdout.on('data', d => { holderOut += d; });
  holder.stdin.write(`START TRANSACTION; ${lockSql}; SELECT 'held';\n`);
  for (let i = 0; i < 100 && !holderOut.includes('held'); i++) await sleep(50);
  if (!holderOut.includes('held')) throw new Error('kilit alınamadı');

  const pending = starters.map(start => start());
  let waiting = 0;
  for (let i = 0; i < 200; i++) {
    // performance_schema.data_lock_waits anlıktır. information_schema.innodb_trx bir önbellekten okunur ve ancak
    // 0,1 sn hiç okunmadığında tazelenir; bu döngü ondan sık okuduğunda (CI'da) eski görüntüde takılı kalıyordu.
    waiting = Number(await scalar('SELECT COUNT(DISTINCT REQUESTING_ENGINE_TRANSACTION_ID) FROM performance_schema.data_lock_waits'));
    if (waiting >= starters.length) break;
    await sleep(50);
  }
  holder.stdin.end('ROLLBACK;\n');
  return { waiting, results: await Promise.all(pending) };
}

async function concurrency() {
  // 1) Plandaki senaryo: limit 1, aynı sağlayıcının farklı modelleri, iki ayrı bağlantı. 10 tur.
  await must('CALL sp_provider_set_limit(1, 1);', 'limit');
  let okTotal = 0, fullTotal = 0, overlapped = 0;
  const rounds = 10;
  for (let i = 0; i < rounds; i++) {
    const { waiting, results } = await withProviderHeld(1, [
      () => run(reserveSql(1, 1, `race-${i}-a`)),
      () => run(reserveSql(2, 2, `race-${i}-b`)),
    ]);
    if (waiting >= 2) overlapped++;
    okTotal += results.filter(r => r.code === 0).length;
    fullTotal += results.filter(r => errno(r) === '45101').length;
    if (Number(await running(1)) > 1) check(`limit 1 tur ${i}: running en fazla 1`, await running(1), '<=1');
    await finishAllRunning();
  }
  check('limit 1: her turda iki çağrı da kilitte birlikte bekledi', overlapped, rounds);
  check('limit 1: her turda tam bir istek başladı', okTotal, rounds);
  check('limit 1: her turda diğeri CAPACITY_FULL aldı', fullTotal, rounds);

  // 2) Sağlayıcı 1 kilitliyken sağlayıcı 2 beklemeden çalışır.
  {
    const holder = client();
    let out = '';
    holder.stdout.on('data', d => { out += d; });
    holder.stdin.write(`START TRANSACTION; SELECT provider_id FROM provider WHERE provider_id = 1 FOR UPDATE; SELECT 'held';\n`);
    for (let i = 0; i < 100 && !out.includes('held'); i++) await sleep(50);
    await must('CALL sp_provider_set_limit(2, 1);', 'limit 2');
    const r = await run(reserveSql(2, 3, 'other-provider'));
    holder.stdin.end('ROLLBACK;\n');
    check('başka sağlayıcı kilitten etkilenmez', errno(r), 'ok');
    await finishAllRunning();
  }

  // 3) Aynı idempotency anahtarı eşzamanlı: tek kayıt, tek slot, aynı kimlik.
  {
    await must('CALL sp_provider_set_limit(1, 3);', 'limit');
    const { results } = await withProviderHeld(1, [
      () => run(reserveSql(1, 1, 'same-idem')),
      () => run(reserveSql(1, 1, 'same-idem')),
    ]);
    const ids = results.map(r => r.out.split('|')[0]);
    check('aynı idempotency: iki çağrı da başarılı', results.filter(r => r.code === 0).length, 2);
    check('aynı idempotency: aynı kimlik', ids[0], ids[1]);
    check('aynı idempotency: tek slot', await running(1), 1);

    // 4) Aynı isteği eşzamanlı bitirme: bir kez ücret, slot bir kez.
    const finish = () => run(`CALL sp_inference_finish(${ids[0]}, 'success', 1000000, 0, 0, NULL, @o, @s, @c); SELECT @o;`);
    const { results: fin } = await withProviderHeld(1, [finish, finish]);
    check('eşzamanlı bitirme: bir finished, bir already_finished',
      fin.map(r => r.out).sort().join(','), 'already_finished,finished');
    // ural_tests.sql model 1 için 30 USD / 1M giriş dönemi açar; 1M token bir kez ücretlenir.
    check('eşzamanlı bitirme: ücret bir kez',
      await scalar(`SELECT cost FROM inference_request WHERE request_id = ${ids[0]}`), '30.00000000');
    check('eşzamanlı bitirme: slot boş', await running(1), 0);
  }

  // 5) Yük: limit 3, 12 bağlantı. Kilit tutulmadan da aşım olmaz.
  {
    await must('CALL sp_provider_set_limit(1, 3);', 'limit');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => run(reserveSql(1 + (i % 2), 1 + (i % 2), `load-${i}`))));
    check('yük: tam limit kadar başladı', results.filter(r => r.code === 0).length, 3);
    check('yük: kalanı CAPACITY_FULL', results.filter(r => errno(r) === '45101').length, 9);
    check('yük: running = limit', await running(1), 3);
    check('yük: deadlock/lock timeout yok', results.filter(r => !['ok', '45101'].includes(errno(r))).length, 0);

    // 6) Eşzamanlı limit düşürme ve ayırma: limit aktifin altına inmez.
    const lowered = await run('CALL sp_provider_set_limit(1, 2);');
    check('limit 3 aktifken 2 yapılamaz', errno(lowered), '45110');
    await finishAllRunning();
  }

  // 7) Süreç çökmesi: istemci ayırıp kaybolur, heartbeat kesilince slot geri gelir.
  {
    await must('CALL sp_provider_set_limit(1, 1);', 'limit');
    const r = await run(reserveSql(1, 1, 'crashed-worker'));
    const id = r.out.split('|')[0];
    check('çökme: bağlantı kapandıktan sonra slot dolu', errno(await run(reserveSql(1, 2, 'after-crash-1'))), '45101');
    await must(`UPDATE inference_request SET last_heartbeat_at = UTC_TIMESTAMP(6) - INTERVAL 1 HOUR WHERE request_id = ${id};`, 'heartbeat');
    await must('CALL sp_inference_reap_stale(300, @n);', 'reap');
    check('çökme: temizlik sonrası slot boş', errno(await run(reserveSql(1, 2, 'after-crash-2'))), 'ok');
    await finishAllRunning();
  }

  // 9) Ön ödemeli bakiye (U2): 1.50 USD bakiyeli bireysel müşteriden aynı anda iki istek. Müşteri satırı kilitli
  //    tutulur; ikisi de sıraya girer, biri 1 USD, diğeri kalan 0.50 USD ayırır. Üçüncüsü INSUFFICIENT_CREDIT alır.
  {
    await must('CALL sp_provider_set_limit(1, 4);', 'limit');
    const cust = await scalar(`CALL sp_customer_create('u2-race@example.test', 'individual', 'U2 Race', @c); SELECT @c;`);
    const key = await scalar(`INSERT INTO project (customer_id, name) VALUES (${cust}, 'u2-race');
      INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (LAST_INSERT_ID(), 'u2-race', SHA2('u2-race-key', 256), 'u2rc');
      SELECT LAST_INSERT_ID();`);
    await must(`CALL sp_topup(${cust}, 1.50, 'saved', FALSE, 'u2-race-topup', @i, @s, @r);`, 'yükleme');
    const { waiting, results } = await withRowHeld(`SELECT customer_id FROM customer WHERE customer_id = ${cust} FOR UPDATE`, [
      () => run(reserveSql(key, 1, 'credit-race-a')),
      () => run(reserveSql(key, 1, 'credit-race-b')),
    ]);
    check('bakiye yarışı: iki çağrı da müşteri kilidinde bekledi', waiting >= 2, true);
    check('bakiye yarışı: ikisi de başladı', results.filter(r => r.code === 0).length, 2);
    check('bakiye yarışı: ayrılanlar 1 ve 0.50', await scalar(`SELECT GROUP_CONCAT(reserved_amount ORDER BY reserved_amount)
      FROM inference_request WHERE key_id = ${key}`), '0.50000000,1.00000000');
    check('bakiye yarışı: bakiye sıfır', await scalar(`SELECT fn_customer_available_credit(${cust})`), '0.00000000');
    check('bakiye yarışı: üçüncü istek INSUFFICIENT_CREDIT', errno(await run(reserveSql(key, 1, 'credit-race-c'))), '45113');
    await finishAllRunning();
    check('bakiye yarışı: iptal sonrası bakiye geri geldi', await scalar(`SELECT fn_customer_available_credit(${cust})`), '1.50000000');
  }

  // 8) Zamanlanmış temizlik gerçekten kurulu ve açık mı.
  check('olay kurulu ve etkin', await scalar(
    `SELECT status FROM information_schema.events WHERE event_schema = DATABASE() AND event_name = 'ev_inference_reap_stale'`), 'ENABLED');
}

async function main() {
  console.log(`istemci: ${await must('SELECT VERSION();', 'bağlantı', '')}`);
  await must(`DROP DATABASE IF EXISTS \`${DB}\`; CREATE DATABASE \`${DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`, 'veritabanı', '');

  await applyFile('00_database.sql');
  await applyFile('10_identity.sql');
  // Gerçek kimlik tabloları varsa project_id 1 ve 2'yi Anıl'ın seed'i verir; seed temiz 00 + 10'dan hemen sonra çalışmalıdır.
  const identityStub = !(await tableExists('project'));
  if (identityStub) { console.log('NOT: project yok, identity_stub kullanılıyor'); await applyFile('tests/stubs/identity_stub.sql'); }
  else await applyFile('seed/anil_seed.sql');
  await applyFile('20_models_access.sql');
  for (const file of ['21_identity_accounts.sql', '22_org_management.sql', '23_provider_account.sql',
    '24_provider_endpoint.sql', '25_provider_application.sql']) await applyFile(file);
  await applyFile('30_billing.sql');
  // Gerçek fatura tabloları varsa faturalama kuralları (51) ve invoice_id 1'i veren Yavuz'un seed'i de yüklenir.
  const billingStub = !(await tableExists('invoice'));
  if (billingStub) { console.log('NOT: invoice yok, billing_stub kullanılıyor'); await applyFile('tests/stubs/billing_stub.sql'); }
  await applyFile('40_inference.sql');
  await applyFile('50_business_rules.sql');
  if (!billingStub) await applyFile('51_rules_billing.sql');
  // Sohbet geçmişi tabloları yalnızca account tablosuna bağlıdır; temiz kurulum tools/db_setup.py ile aynı şemayı kurar.
  await applyFile('52_chat_storage.sql');
  await applyFile('60_views_usage.sql');
  // Testler zaman aşımı sayılarını kendi tetikler; arka plan olayı yalnızca ayrıca doğrulanır.
  await applyFile('seed/ural_seed.sql');
  if (!billingStub) await applyFile('seed/yavuz_seed.sql');
  console.log('kurulum tamam');

  const out = await must(readFileSync(join(here, 'ural_tests.sql'), 'utf8'), 'ural_tests.sql');
  const lines = out.split(/\r?\n/);
  for (const line of lines) {
    if (line.startsWith('PASS|')) { passed++; console.log(`PASS ${line.slice(5)}`); }
    else if (line.startsWith('FAIL|')) { failed++; console.log(`FAIL ${line.slice(5)}`); }
    else if (line.trim()) console.log(`EXPLAIN ${line}`);
  }
  await concurrency();
  console.log(`\n${passed} geçti, ${failed} kaldı`);
  return failed ? 1 : 0;
}

// Test veritabanı her durumda silinir; UKUS_TEST_KEEP=1 ise inceleme için bırakılır.
async function cleanup() {
  if (process.env.UKUS_TEST_KEEP === '1') { console.log(`UKUS_TEST_KEEP=1: ${DB} bırakıldı`); return; }
  const r = await run(`DROP DATABASE IF EXISTS \`${DB}\`;`, '');
  if (r.code !== 0) console.error(`${DB} silinemedi: ${r.err}`);
}

main()
  .catch(e => { console.error(e.message || e); return 2; })
  .then(async code => { await cleanup(); process.exit(code); });
