// run_yavuz.mjs — sahibi: Yavuz Selim Oktar.
// Atılabilir bir veritabanında 26 tablonun hepsini sırayla kurar (gerçek kimlik + model + fatura dosyaları, stub yok),
// üç seed'i uygular, ural_tests.sql ve yavuz_tests.sql'i çalıştırır, ardından faturalama/ödeme eşzamanlılık senaryolarını dener.
// Bağımlılık yok; mysql istemcisini kullanır. npm test'e dahil değildir, çalışan bir MySQL ister.
// Hedef MySQL 8.4'tür; 8.0.16+ sürümlerde de çalışır ve yalnızca uyarı verir.
//
//   MYSQL_BIN=... MYSQL_PORT=3306 MYSQL_USER=root MYSQL_PWD=... node db/tests/run_yavuz.mjs
//
// Dikkat: UKUS_TEST_DB (varsayılan ukus_yavuz_test) silinip yeniden oluşturulur. Başka veritabanına dokunulmaz.
// Test bitince (geçse de kalsa da) bu veritabanı silinir; incelemek için UKUS_TEST_KEEP=1 ile bırakılabilir.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const here = dirname(fileURLToPath(import.meta.url));
const dbDir = join(here, '..');
const BIN = process.env.MYSQL_BIN || 'mysql';
const DB = process.env.UKUS_TEST_DB || 'ukus_yavuz_test';
if (!/^[A-Za-z0-9_]{1,64}$/.test(DB)) throw new Error('UKUS_TEST_DB yalnızca harf, rakam ve _ içerebilir.');
const CONN = [
  '--protocol=tcp', `--host=${process.env.MYSQL_HOST || '127.0.0.1'}`, `--port=${process.env.MYSQL_PORT || '3306'}`,
  `--user=${process.env.MYSQL_USER || 'root'}`, '--default-character-set=utf8mb4', '--batch', '--skip-column-names', '--unbuffered',
];

let passed = 0, failed = 0;
const check = (name, actual, expected) => {
  if (String(actual) === String(expected)) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}: gerçek=${actual} beklenen=${expected}`); }
};

const client = (database = DB) => spawn(BIN, [...CONN, ...(database ? [database] : [])], { stdio: ['pipe', 'pipe', 'pipe'] });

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

const scalar = sql => must(sql, sql.slice(0, 60));
const applyFile = rel => must(readFileSync(join(dbDir, rel), 'utf8'), rel);
const errno = r => (/ERROR (\d+)/.exec(r.err) || [])[1] || (r.code === 0 ? 'ok' : `exit${r.code}`);

function sqlResults(out) {
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('PASS|')) { passed++; console.log(`PASS ${line.slice(5)}`); }
    else if (line.startsWith('FAIL|')) { failed++; console.log(`FAIL ${line.slice(5)}`); }
  }
}

// Verilen satırı başka bir bağlantıda kilitli tutar; yarışan çağrıların gerçekten aynı anda kilit beklediği sayılarak kanıtlanır.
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
  // Temmuz: customer 1 için faturalanmamış tek istek.
  await must(`INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
    max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
    ('y-jul', 1, 1, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3.6, 18, 0.36), 4, 'local', 'qwen3-0.6b',
     '2026-07-15 10:00:00', '2026-07-15 10:00:00', '2026-07-15 10:00:01');`, 'Temmuz isteği');

  // 1) Aynı müşteri + dönem için eşzamanlı iki faturalama: tek fatura, aynı kimlik.
  const generate = () => run(`CALL sp_invoice_generate(1, '2026-07', @i, @o); SELECT CONCAT_WS('|', @i, @o);`);
  const { waiting, results } = await withRowHeld('SELECT customer_id FROM customer WHERE customer_id = 1 FOR UPDATE', [generate, generate]);
  check('eşzamanlı faturalama: iki çağrı da kilitte birlikte bekledi', waiting >= 2, true);
  check('eşzamanlı faturalama: ikisi de hatasız', results.filter(r => r.code === 0).length, 2);
  const [a, b] = results.map(r => r.out.split('|'));
  check('eşzamanlı faturalama: aynı fatura kimliği', a?.[0], b?.[0]);
  check('eşzamanlı faturalama: bir created, bir existing', [a?.[1], b?.[1]].sort().join(','), 'created,existing');
  check('eşzamanlı faturalama: tek fatura', await scalar(`SELECT COUNT(*) FROM invoice WHERE customer_id = 1 AND period = '2026-07'`), 1);
  const invoice = a?.[0];

  // 2) Aynı faturaya farklı referanslarla eşzamanlı iki tam ödeme: yalnızca biri geçer, fazla ödeme oluşmaz.
  const total = await scalar(`SELECT total FROM invoice WHERE invoice_id = ${invoice}`);
  const pay = ref => () => run(`CALL sp_payment_record(${invoice}, ${total}, 'saved', FALSE, '${ref}', @p, @s, @i, @r); SELECT @i;`);
  const { waiting: w2, results: paid } = await withRowHeld(`SELECT invoice_id FROM invoice WHERE invoice_id = ${invoice} FOR UPDATE`,
    [pay('ref_race_a'), pay('ref_race_b')]);
  check('eşzamanlı ödeme: iki çağrı da kilitte birlikte bekledi', w2 >= 2, true);
  check('eşzamanlı ödeme: biri geçti, diğeri OVERPAYMENT', paid.map(errno).sort().join(','), '45310,ok');
  check('eşzamanlı ödeme: ödenen = fatura toplamı', await scalar(`SELECT SUM(amount) = ${total} FROM payment
    WHERE invoice_id = ${invoice} AND status = 'success'`), 1);
  check('eşzamanlı ödeme: fatura ödendi', await scalar(`SELECT status FROM v_invoice_balance WHERE invoice_id = ${invoice}`), 'paid');

  // 3) Aynı referansla eşzamanlı iki bakiye yüklemesi: tek kayıt, ikisi de aynı yüklemeyi görür, bakiye bir kez artar.
  const before = await scalar('SELECT fn_customer_available_credit(2)');
  const same = () => run(`CALL sp_topup(2, 4, 'saved', FALSE, 'ref_race_same', @i, @s, @r); SELECT CONCAT_WS('|', @i, @r);`);
  const { results: dup } = await withRowHeld('SELECT customer_id FROM customer WHERE customer_id = 2 FOR UPDATE', [same, same]);
  check('aynı referans eşzamanlı: ikisi de hatasız', dup.filter(r => r.code === 0).length, 2);
  check('aynı referans eşzamanlı: aynı yükleme', dup[0].out.split('|')[0], dup[1].out.split('|')[0]);
  check('aynı referans eşzamanlı: biri tekrar', dup.map(r => r.out.split('|')[1]).sort().join(','), '0,1');
  check('aynı referans eşzamanlı: tek kayıt', await scalar(`SELECT COUNT(*) FROM payment WHERE reference = 'ref_race_same'`), 1);
  check('aynı referans eşzamanlı: bakiye bir kez arttı', await scalar(`SELECT fn_customer_available_credit(2) - ${before}`), '4.00000000');
}

async function main() {
  const version = await must('SELECT VERSION();', 'bağlantı', '');
  console.log(`MySQL ${version}; test veritabanı ${DB}`);
  if (!version.startsWith('8.4.')) console.log(`UYARI: proje MySQL 8.4 hedefler; ${version} ile çalıştırılıyor.`);
  await must(`DROP DATABASE IF EXISTS \`${DB}\`; CREATE DATABASE \`${DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`, 'veritabanı', '');

  for (const file of ['00_database.sql', '10_identity.sql', 'seed/anil_seed.sql', '20_models_access.sql',
    '21_identity_accounts.sql', '22_org_management.sql', '23_provider_account.sql', '24_provider_endpoint.sql',
    '25_provider_application.sql', '30_billing.sql', '40_inference.sql', '50_business_rules.sql', '51_rules_billing.sql',
    '52_chat_storage.sql', '60_views_usage.sql']) await applyFile(file);
  // Testler zaman aşımını kendileri tetikler; arka plan temizliği yarışmasın.
  await must('ALTER EVENT ev_inference_reap_stale DISABLE;', 'zamanlanmış temizliği durdur');
  await applyFile('seed/ural_seed.sql');
  await applyFile('seed/yavuz_seed.sql');
  console.log('kurulum tamam: 26 tablo, stub yok');
  check('kurulum: 26 tablo', await scalar(`SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`), 26);

  console.log('\n-- ural_tests.sql (gerçek invoice tablosuyla)');
  sqlResults(await applyFile('tests/ural_tests.sql'));
  console.log('\n-- yavuz_tests.sql');
  sqlResults(await applyFile('tests/yavuz_tests.sql'));
  console.log('\n-- eşzamanlılık');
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
