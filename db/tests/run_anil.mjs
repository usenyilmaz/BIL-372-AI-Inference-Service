// Anıl Serdar Ünal. Node 20+, MySQL 8.4 mysql client; no npm dependency.
// node db/tests/run_anil.mjs [--with-ural]
// MYSQL_BIN, MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PWD configure the ADMIN connection.
// A uniquely named database, application user and role are created and removed in finally.
// Existing databases/users are never dropped to make room for the test.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const suffix = randomBytes(6).toString('hex');
const database = `ukus_anil_test_${suffix}`;
const appUser = `anil_app_${suffix}`;
const role = `anil_role_${suffix}`;
const password = randomBytes(24).toString('hex');
const dbDir = fileURLToPath(new URL('../', import.meta.url));
const sqlFile = name => readFileSync(`${dbDir}/${name}`, 'utf8');
const sessionSql = `SET NAMES utf8mb4 COLLATE utf8mb4_0900_ai_ci;
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';
SET SESSION foreign_key_checks = 1;
`;
const withUral = process.argv.includes('--with-ural');
if (process.argv.slice(2).some(arg => arg !== '--with-ural')) throw new Error('Only --with-ural is supported.');
let passed = 0, failed = 0, createdDatabase = false, createdUser = false, createdRole = false;
const children = new Set();

function connection({ schema = database, app = false } = {}) {
  const child = spawn(process.env.MYSQL_BIN || 'mysql', [
    '--no-defaults', '--protocol=tcp', `--host=${process.env.MYSQL_HOST || '127.0.0.1'}`,
    `--port=${process.env.MYSQL_PORT || '3306'}`, `--user=${app ? appUser : process.env.MYSQL_USER || 'root'}`,
    '--default-character-set=utf8mb4', '--batch', '--skip-column-names', '--unbuffered',
    '--skip-reconnect', '--connect-timeout=5', ...(schema ? [schema] : []),
  ], { stdio: ['pipe', 'pipe', 'pipe'], env: app ? { ...process.env, MYSQL_PWD: password } : process.env });
  const live = { child, out: '', err: '' };
  children.add(child);
  const timer = setTimeout(() => child.kill(), 45000);
  live.done = new Promise((resolve, reject) => {
    child.stdout.on('data', data => { live.out += data; });
    child.stderr.on('data', data => { live.err += data; });
    child.stdin.on('error', () => {}); // Exit/connection errors are reported through close/stderr.
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timer);
      children.delete(child);
      resolve({ code, out: live.out.trim(), err: live.err.trim() });
    });
  });
  return live;
}
function run(sql, options) {
  const live = connection(options);
  live.child.stdin.end(sessionSql + sql);
  return live.done;
}
async function must(sql, label, options) {
  const result = await run(sql, options);
  if (result.code !== 0) throw new Error(`${label}: ${result.err}`);
  return result.out;
}
const scalar = sql => must(sql, 'SQL assertion query');
const apply = (name, prefix = '') => must(prefix + sqlFile(name), name);
const errno = result => Number(/ERROR (\d+)/.exec(result.err)?.[1] || (result.code === 0 ? 0 : -1));
function check(name, actual, expected) {
  if (String(actual) === String(expected)) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.error(`FAIL ${name}: actual=${actual}, expected=${expected}`); }
}
function sqlResults(output) {
  let count = 0;
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('PASS|')) { passed++; count++; console.log(line); }
    else if (line.startsWith('FAIL|')) { failed++; count++; console.error(line); }
  }
  if (!count) throw new Error('SQL test file returned no assertions.');
}
async function waitFor(predicate, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await predicate()) return;
    await sleep(50);
  }
  throw new Error(`Timed out: ${label}`);
}
const createCustomer = (email, name = 'Test User') =>
  `CALL sp_customer_create('${email}', 'individual', '${name}', @id); SELECT @id;`;

async function applicationPermissions() {
  // Create a fresh role first so installation can never reuse a role with pre-existing grants.
  await must(`CREATE ROLE '${role}'@'%';`, 'create isolated role');
  createdRole = true;
  await apply('security/anil_identity_role.sql', `SET @identity_role = '${role}';\n`);
  // Rastgele adlı, test sonunda silinen hesap: her adresten bağlanabilir (CI'da MySQL Docker'da, istemci 172.x'ten gelir).
  await must(`CREATE USER '${appUser}'@'%' IDENTIFIED BY '${password}';`, 'create isolated app user');
  createdUser = true;
  await must(`GRANT '${role}'@'%' TO '${appUser}'@'%';
    SET DEFAULT ROLE '${role}'@'%' TO '${appUser}'@'%';`, 'activate identity role');
  const options = { app: true };
  check('application can call customer procedure', errno(await run(createCustomer('app@example.com'), options)), 0);
  check('application can read complete customer', await must(`SELECT COUNT(*) FROM customer c
    JOIN individual_user i USING (customer_id) JOIN account a USING (account_id) WHERE a.email = 'app@example.com';`, 'app read', options), 1);
  for (const [label, sql] of [
    ['insert parent', "INSERT INTO customer (customer_type) VALUES ('individual')"],
    ['insert account', "INSERT INTO account (account_type, email) VALUES ('individual', 'bypass@example.com')"],
    ['insert individual', "INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (1, 1, 'Bypass')"],
    ['insert organization', "INSERT INTO organization (customer_id, org_name) VALUES (2, 'Bypass')"],
    ['change type', "UPDATE customer SET customer_type = 'individual' WHERE customer_id = 1"],
    ['change subtype identity', 'UPDATE individual_user SET customer_id = 999 WHERE customer_id = 2'],
    ['delete parent', 'DELETE FROM customer WHERE customer_id = 2'],
    ['delete individual', 'DELETE FROM individual_user WHERE customer_id = 2'],
    ['delete organization', 'DELETE FROM organization WHERE customer_id = 1'],
  ]) check(`application cannot ${label}`, errno(await run(sql, options)), 1142);
  check('application has no broad schema grants', await scalar(`SELECT COUNT(*) FROM information_schema.schema_privileges
    WHERE grantee IN ("'${appUser}'@'%'", "'${role}'@'%'")`), 0);
}

async function concurrencyAndDisconnect() {
  // Hold the unique email until both concurrent procedure calls really are waiting on it.
  const holder = connection();
  const pending = [];
  try {
    holder.child.stdin.write(sessionSql + `START TRANSACTION;
      INSERT INTO account (account_type, email) VALUES ('individual', 'race@example.com'); SELECT 'held';\n`);
    await waitFor(() => holder.out.includes('held'), 'unique-email holder');
    pending.push(run(createCustomer('race@example.com')), run(createCustomer('race@example.com')));
    await waitFor(async () => Number(await scalar(`SELECT COUNT(DISTINCT w.REQUESTING_THREAD_ID)
      FROM performance_schema.data_lock_waits w JOIN performance_schema.data_locks l
      ON l.ENGINE_LOCK_ID = w.REQUESTING_ENGINE_LOCK_ID AND l.ENGINE = w.ENGINE
      WHERE l.OBJECT_SCHEMA = '${database}'`)) >= 2, 'both insertions waiting');
    check('concurrent customer calls overlap at unique key', true, true);
  } finally {
    holder.child.stdin.end('ROLLBACK;\n');
    await holder.done;
  }
  const results = await Promise.all(pending);
  // Releasing an INSERT intention lock may select a deadlock victim. Retry the whole transaction.
  for (let index = 0; index < results.length; index++) {
    if (errno(results[index]) === 1213) results[index] = await run(createCustomer('race@example.com'));
  }
  check('concurrent duplicate email: one customer created', results.filter(result => errno(result) === 0).length, 1);
  check('concurrent duplicate email: one duplicate rejected', results.filter(result => errno(result) === 45204).length, 1);
  check('concurrent duplicate email: exactly one matching subtype', await scalar(`SELECT COUNT(*) FROM customer
    JOIN individual_user USING (customer_id) JOIN account a USING (account_id) WHERE a.email = 'race@example.com'`), 1);

  await must(`CREATE TRIGGER anil_pause_subtype BEFORE INSERT ON individual_user FOR EACH ROW
    SET @anil_pause = IF(NEW.full_name = 'ANIL_TEST_DISCONNECT', SLEEP(30), 0);`, 'disconnect test trigger');
  const interrupted = connection();
  interrupted.child.stdin.end(sessionSql + `SELECT CONCAT('connection:', CONNECTION_ID());
    ${createCustomer('disconnect@example.com', 'ANIL_TEST_DISCONNECT')}`);
  try {
    await waitFor(() => /connection:(\d+)/.test(interrupted.out), 'test connection id');
    const id = /connection:(\d+)/.exec(interrupted.out)[1];
    await waitFor(async () => (await scalar(`SELECT COUNT(*) FROM information_schema.processlist
      WHERE id = ${id} AND state = 'User sleep'`)) === '1', 'subtype insert paused');
    await must(`KILL CONNECTION ${id};`, 'disconnect only the test session');
    check('interrupted call reports failure', (await interrupted.done).code !== 0, true);
    await waitFor(async () => (await scalar("SELECT COUNT(*) FROM account WHERE email = 'disconnect@example.com'")) === '0', 'disconnect rollback');
    check('disconnect rolls back inserted account', await scalar("SELECT COUNT(*) FROM account WHERE email = 'disconnect@example.com'"), 0);
    check('disconnect rolls back inserted parent', await scalar(`SELECT COUNT(*) FROM customer c LEFT JOIN individual_user i
      USING (customer_id) LEFT JOIN organization o USING (customer_id) WHERE i.customer_id IS NULL AND o.customer_id IS NULL`), 0);
  } finally {
    interrupted.child.kill();
    await interrupted.done;
    await must('DROP TRIGGER anil_pause_subtype;', 'remove disconnect test trigger');
  }
}

async function uralIntegration() {
  await apply('20_models_access.sql');
  await apply('30_billing.sql');
  await apply('40_inference.sql');
  await apply('50_business_rules.sql');
  await apply('51_rules_billing.sql');
  await apply('52_chat_storage.sql');
  await apply('60_views_usage.sql');
  // The test suite drives cleanup explicitly; do not race the scheduled reaper.
  await must('ALTER EVENT ev_inference_reap_stale DISABLE;', 'isolate scheduled reaper');
  await apply('seed/ural_seed.sql');
  await apply('seed/yavuz_seed.sql');
  check('Ural keys resolve through real project/customer foreign keys', await scalar(`SELECT COUNT(*) FROM api_key k
    JOIN project p USING (project_id) JOIN customer c USING (customer_id)`), 3);
  check('Ural MCP connections resolve through real project foreign keys', await scalar(`SELECT COUNT(*) FROM mcp_connection
    JOIN project USING (project_id)`), 2);
  check('access history prevents deleting personal project', errno(await run(`INSERT INTO api_key
    (project_id, label, key_hash, key_hint) VALUES (3, 'anil-test', SHA2('anil-test-key',256), 'test');
    DELETE FROM project WHERE project_id = 3;`)), 1451);
  // Remove only this added key before running Ural's unchanged seed-count assertions.
  await must("DELETE FROM api_key WHERE label = 'anil-test';", 'remove integration fixture');
  sqlResults(await apply('tests/ural_tests.sql'));
  for (const file of ['21_identity_accounts.sql', '22_org_management.sql', '23_provider_account.sql',
    '24_provider_endpoint.sql', '25_provider_application.sql']) await apply(file);
  const signup = (kind, mail, key) => `CALL sp_signup_${kind}('${mail}','User',${kind === 'organization' ? "'Org'," : ''}'test-digest',SHA2('${key}',256),'hint')`;
  await must(signup('individual','beta1@example.test','one'), 'individual signup');
  await must(signup('organization','beta2@example.test','two'), 'organization signup');
  check('signup: first administrator', await scalar("SELECT COUNT(*) FROM org_user u JOIN account a USING (account_id) JOIN account_credential ac USING (account_id) WHERE a.email='beta2@example.test' AND u.role='admin'"), 1);
  check('signup: both default projects have keys', await scalar(`SELECT COUNT(*) FROM account a
    LEFT JOIN individual_user i ON i.account_id = a.account_id LEFT JOIN org_user u ON u.account_id = a.account_id
    JOIN project p ON p.customer_id = COALESCE(i.customer_id, u.organization_id) JOIN api_key k ON k.project_id = p.project_id
    WHERE a.email IN ('beta1@example.test','beta2@example.test')`), 2);
  check('signup: provider email reserved', errno(await run(signup('individual','partners@anthropic.example.com','three'))), 45204);
  check('signup: repeated email rejected across types', errno(await run(signup('organization','beta1@example.test','four'))), 45204);
  check('signup: failed key creation rolls back registration', errno(await run(signup('organization','failed@example.test','two'))), 1062);
  check('signup: rollback left no account', await scalar("SELECT COUNT(*) FROM account WHERE email='failed@example.test'"), 0);
  const race = await Promise.all(['individual','organization'].map(type => run(signup(type,'race-beta@example.test',type))));
  check('signup: simultaneous registrations produce one identity', race.map(errno).sort().join(','), '0,45204');
  check('signup: schema has twenty-four tables', await scalar("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE'"), 24);
}

async function main() {
  const version = await must('SELECT VERSION();', 'connect', { schema: '' });
  if (!version.startsWith('8.4.')) console.warn(`UYARI: Hedef MySQL 8.4; test sürümü ${version}.`);
  console.log(`MySQL ${version}; isolated schema ${database}`);
  try {
    await must(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`, 'create isolated schema', { schema: '' });
    createdDatabase = true;
    check('bootstrap keeps selected test database',
      await must(sqlFile('00_database.sql') + '\nSELECT DATABASE();', 'database bootstrap'), database);
    await apply('10_identity.sql');
    await apply('seed/anil_seed.sql');
    sqlResults(await apply('tests/anil_tests.sql'));
    await applicationPermissions();
    await concurrencyAndDisconnect();
    if (withUral) await uralIntegration();
    check('final: no missing or duplicate customer subtype', await scalar(`SELECT COUNT(*) FROM customer c
      LEFT JOIN individual_user i USING (customer_id) LEFT JOIN organization o USING (customer_id)
      WHERE (i.customer_id IS NOT NULL) + (o.customer_id IS NOT NULL) <> 1`), 0);
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    for (const child of children) child.kill();
    // Names are generated above, never taken from environment variables or SQL output.
    if (createdUser) await must(`DROP USER '${appUser}'@'%';`, 'cleanup test user', { schema: '' });
    if (createdRole) await must(`DROP ROLE '${role}'@'%';`, 'cleanup test role', { schema: '' });
    if (createdDatabase) await must(`DROP DATABASE \`${database}\`;`, 'cleanup test schema', { schema: '' });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
