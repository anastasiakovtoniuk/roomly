// Автоперевірка Quickstart (#118, RP-02, RP-03, RP-04, RP-06, RP-08): «чистий клон → setup → працюючий
// застосунок із даними». Запуск з кореня: `npm run verify:quickstart`.
//
// Скрипт не чіпає `.env` і `server/prisma/dev.db` розробниці. Значення бере з `.env.example`, а
// `DATABASE_URL` (тимчасова SQLite) і `SERVER_PORT` (вільний порт) підставляє власні. Усе передається
// змінними процесу: dotenv у `server/src/config/env.ts` уже задані змінні не перезаписує. Після
// перевірок сервер зупиняється, а тимчасова папка видаляється завжди: і при помилці, і при Ctrl+C.
// Лише вбудовані модулі Node 22 і наявна залежність better-sqlite3.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'server', 'package.json'));
const Database = require('better-sqlite3');

// RP-03: необов'язкові змінні, яким дозволено бути порожніми в шаблоні (#118).
const OPTIONAL_EMPTY = new Set(['TUNNEL_DOMAIN']);
const HEALTH_TIMEOUT_MS = 60_000;
const COMMAND_TIMEOUT_MS = 180_000;
const MIN_ROOMS = 3;
const isWindows = process.platform === 'win32';

let failures = 0;
function report(id, ok, message) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${id} ${message}`);
  if (!ok) failures += 1;
}

// Шаблон читаємо самі (той самий парсер, що й у process.loadEnvFile), а не завантажуємо в process.env:
// loadEnvFile не перезаписує вже задані змінні оболонки, а перевірка має йти саме за значеннями шаблону.
const template = parseEnv(readFileSync(path.join(root, '.env.example'), 'utf8'));
const secrets = [template.ADMIN_PASSWORD, template.DEMO_STUDENT_PASSWORD].filter(Boolean);

function redact(text) {
  return secrets.reduce((acc, secret) => acc.split(secret).join('***'), text);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

let tempDir = null;
let serverProcess = null;
let currentStep = null;
let cleanedUp = false;

function isRunning(child) {
  return child !== null && child.exitCode === null && child.signalCode === null;
}

// Зупиняє процес разом із нащадками. Крок setup — це оболонка → npm → tsx: `kill()` оболонки лишив би
// npm і tsx працювати. На Windows дерево зупиняє taskkill; на POSIX крок запущено окремою групою
// процесів, і сигнал іде всій групі.
function killTree(child, signal) {
  if (!isRunning(child)) return;
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function stopServer() {
  if (!isRunning(serverProcess)) return Promise.resolve();
  const child = serverProcess;
  return new Promise((resolve) => {
    // Сервер не завершився за 5 с після звичайного сигналу — зупиняємо примусово.
    const timer = setTimeout(() => killTree(child, 'SIGKILL'), 5_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });
}

async function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  killTree(currentStep, 'SIGKILL');
  await stopServer();
  if (tempDir) {
    // На Windows SQLite відпускає файл не миттєво після виходу процесу, тому кілька повторів.
    rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

// Вивід закрили (наприклад, `| head` або перерване вікно): запис дає EPIPE. Без обробника це необроблена
// помилка, яка обірвала б скрипт до `finally`, і сервер та тимчасова база лишилися б.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (err) => {
    if (err.code !== 'EPIPE') throw err;
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.error(`\nОтримано ${signal}: зупиняю сервер і видаляю тимчасову базу.`);
    cleanup().finally(() => process.exit(130));
  });
}

// Кроки справжнього `npm run setup` з кореневого package.json, щоб перевірка ловила зміну Quickstart
// (наприклад, прибраний демо-seed). Крок ensure-env пропускаємо: він створив би `.env` розробниці, а
// значення й так передаються змінними процесу.
function setupSteps() {
  const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  return scripts.setup
    .split('&&')
    .map((step) => step.trim())
    .filter((step) => step !== '' && !step.includes('ensure-env.mjs'));
}

// Команда з package.json виконується через оболонку, як її виконав би npm (і npm.cmd на Windows).
function runCommand(command, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: root,
      env,
      shell: true,
      detached: !isWindows,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    currentStep = child;
    let output = '';
    let timedOut = false;
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child, 'SIGKILL');
    }, COMMAND_TIMEOUT_MS);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      currentStep = null;
      if (code === 0) resolve(output);
      else if (timedOut) {
        reject(
          new Error(
            `\`${command}\` не завершився за ${COMMAND_TIMEOUT_MS / 1000} с і зупинений:\n${redact(output)}`,
          ),
        );
      } else {
        reject(new Error(`\`${command}\` завершився з кодом ${code ?? signal}:\n${redact(output)}`));
      }
    });
  });
}

async function waitForHealth(baseUrl, serverOutput) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastError = 'немає відповіді';
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(
        `Сервер завершився з кодом ${serverProcess.exitCode} до відповіді health:\n${serverOutput()}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return res.json();
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err.cause?.code ?? err.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `Сервер не відповів на GET /api/health за ${HEALTH_TIMEOUT_MS / 1000} с (${lastError}).\n${serverOutput()}`,
  );
}

async function login(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => null);
  const cookie = res.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .find((value) => value.startsWith('roomly_session='));
  return { status: res.status, role: body?.user?.role, code: body?.error?.code, cookie };
}

// Дата університету (`YYYY-MM-DD`) через `days` днів від зараз у поясі APP_TIMEZONE.
function universityDate(timeZone, days) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .slice(0, 10);
  const shifted = new Date(Date.parse(`${today}T00:00:00.000Z`) + days * 24 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

// Кількості читаємо прямо з тимчасової бази лише для читання: API не віддає слоти всіх днів і користувачів.
function countData(dbFile) {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
    return {
      rooms: count('Room'),
      slots: count('Slot'),
      users: count('User'),
      duplicateRoomNames: db
        .prepare('SELECT COUNT(*) AS n FROM (SELECT name FROM "Room" GROUP BY name HAVING COUNT(*) > 1)')
        .get().n,
      duplicateEmails: db
        .prepare('SELECT COUNT(*) AS n FROM (SELECT email FROM "User" GROUP BY email HAVING COUNT(*) > 1)')
        .get().n,
    };
  } finally {
    db.close();
  }
}

function checkTemplate() {
  const empty = Object.entries(template)
    .filter(([name, value]) => value.trim() === '' && !OPTIONAL_EMPTY.has(name))
    .map(([name]) => name);
  report(
    'RP-03',
    empty.length === 0,
    empty.length === 0
      ? `.env.example: усі ${Object.keys(template).length} змінних мають значення (порожньою може бути лише TUNNEL_DOMAIN)`
      : `.env.example: порожні обов'язкові змінні: ${empty.join(', ')}`,
  );
}

function checkTrackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    report('RP-08', false, `git ls-files завершився з помилкою: ${result.stderr || result.error?.message}`);
    return;
  }
  const leaked = result.stdout.split('\0').filter((file) => /(^|\/)\.env$/.test(file) || /\.db$/i.test(file));
  report(
    'RP-08',
    leaked.length === 0,
    leaked.length === 0
      ? 'git ls-files: .env і *.db не відстежуються'
      : `git відстежує: ${leaked.join(', ')}`,
  );
}

async function main() {
  console.log('Перевірка Quickstart: .env і server/prisma/dev.db не змінюються.\n');
  checkTemplate();
  checkTrackedFiles();

  tempDir = mkdtempSync(path.join(os.tmpdir(), 'roomly-quickstart-'));
  const dbFile = path.join(tempDir, 'quickstart.db');
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    ...template,
    DATABASE_URL: `file:${dbFile.split(path.sep).join('/')}`,
    SERVER_PORT: String(port),
  };

  // Міграції й обидва seed — кроками `npm run setup`; повторний прогін тих самих кроків перевіряє RP-04.
  const steps = setupSteps();
  console.log(`Кроки setup на тимчасовій базі: ${steps.join(' → ')}\n`);
  const seedOutputs = [];
  const runSeeds = async () => {
    for (const step of steps) seedOutputs.push(await runCommand(step, env));
  };
  await runSeeds();
  const afterFirstSeed = countData(dbFile);

  let serverLog = '';
  serverProcess = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProcess.stdout.on('data', (chunk) => (serverLog += chunk));
  serverProcess.stderr.on('data', (chunk) => (serverLog += chunk));
  const health = await waitForHealth(baseUrl, () => redact(serverLog));

  report(
    'RP-02',
    health.status === 'ok' && health.database === 'ok',
    `GET /api/health: status=${health.status}, database=${health.database}`,
  );

  const admin = await login(baseUrl, template.ADMIN_EMAIL, template.ADMIN_PASSWORD);
  report(
    'RP-02',
    admin.status === 200 && admin.role === 'admin',
    `вхід адміністратора ${template.ADMIN_EMAIL}: HTTP ${admin.status}, роль ${admin.role ?? admin.code ?? '—'}`,
  );
  const student = await login(baseUrl, template.DEMO_STUDENT_EMAIL, template.DEMO_STUDENT_PASSWORD);
  report(
    'RP-02',
    student.status === 200 && student.role === 'student',
    `вхід демо-студента ${template.DEMO_STUDENT_EMAIL}: HTTP ${student.status}, роль ${student.role ?? student.code ?? '—'}`,
  );

  if (student.cookie) {
    const headers = { Cookie: student.cookie };
    const roomsRes = await fetch(`${baseUrl}/api/rooms`, { headers });
    const roomsText = await roomsRes.text();
    const rooms = roomsRes.ok ? (JSON.parse(roomsText).rooms ?? []) : [];
    report(
      'RP-02',
      roomsRes.status === 200 && rooms.length >= MIN_ROOMS,
      `GET /api/rooms: HTTP ${roomsRes.status}, кімнат ${rooms.length} (потрібно не менше ${MIN_ROOMS})`,
    );

    const tomorrow = universityDate(template.APP_TIMEZONE, 1);
    const slotTexts = [];
    const emptyRooms = [];
    for (const room of rooms) {
      const res = await fetch(`${baseUrl}/api/rooms/${room.id}/available-slots?date=${tomorrow}`, {
        headers,
      });
      const text = await res.text();
      slotTexts.push(text);
      const slots = res.ok ? (JSON.parse(text).slots ?? []) : [];
      if (slots.length === 0) emptyRooms.push(`${room.name} (HTTP ${res.status})`);
    }
    report(
      'RP-02',
      rooms.length > 0 && emptyRooms.length === 0,
      emptyRooms.length === 0 && rooms.length > 0
        ? `вільні слоти на завтра (${tomorrow}, ${template.APP_TIMEZONE}) є в кожній із ${rooms.length} кімнат`
        : `немає вільних слотів на ${tomorrow}: ${emptyRooms.join(', ') || 'кімнат немає'}`,
    );

    const leaksToken = [roomsText, ...slotTexts].some((text) => text.includes('qrToken'));
    report(
      'RP-08',
      !leaksToken,
      leaksToken ? 'відповідь каталогу містить qrToken' : 'відповіді каталогу без qrToken',
    );
  } else {
    report('RP-02', false, 'каталог не перевірено: немає сесії демо-студента');
  }

  // RP-04: повторний запуск обох seed на тій самій базі (сервер працює, як після перезапуску `npm run dev`).
  await runSeeds();
  const afterSecondSeed = countData(dbFile);
  const same = ['rooms', 'slots', 'users'].every((key) => afterFirstSeed[key] === afterSecondSeed[key]);
  report(
    'RP-04',
    same,
    `повторний seed: кімнат ${afterFirstSeed.rooms}→${afterSecondSeed.rooms}, слотів ${afterFirstSeed.slots}→` +
      `${afterSecondSeed.slots}, користувачів ${afterFirstSeed.users}→${afterSecondSeed.users}`,
  );
  report(
    'RP-04',
    afterSecondSeed.duplicateRoomNames === 0 && afterSecondSeed.duplicateEmails === 0,
    `дублікатів назв кімнат ${afterSecondSeed.duplicateRoomNames}, пошт користувачів ${afterSecondSeed.duplicateEmails}`,
  );

  const leakedPassword = seedOutputs.some((output) => secrets.some((secret) => output.includes(secret)));
  report(
    'RP-08',
    !leakedPassword,
    leakedPassword ? 'вивід seed містить пароль із .env.example' : 'вивід seed не містить паролів',
  );
}

try {
  await main();
} catch (err) {
  report('RP-06', false, err instanceof Error ? err.message : String(err));
} finally {
  await cleanup();
}

console.log(
  failures === 0 ? '\nQuickstart: усі перевірки пройдено.' : `\nQuickstart: перевірок із FAIL — ${failures}.`,
);
process.exitCode = failures === 0 ? 0 : 1;
