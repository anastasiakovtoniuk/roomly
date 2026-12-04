// HTTPS-тунель до клієнта Vite для перевірки на телефоні (issue #57). Камера працює лише в
// захищеному контексті: `https://` або `localhost`; адреса ноутбука в мережі по HTTP не підходить.
//
// `node scripts/dev-tunnel.mjs --check` лише перевіряє налаштування (запускається перед стартом).
// Без прапорця запускає `ngrok http` на порт клієнта зі статичним доменом з `.env`.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');

const NGROK_MISSING =
  'команду `ngrok` не знайдено. Встановіть ngrok і виконайте `ngrok config add-authtoken <токен>` (див. docs/code-freeze/dev-guide.md).';

function fail(message) {
  console.error(`\nТунель не запущено: ${message}\n`);
  process.exit(1);
}

// Тунель відкриває застосунок (разом з /api) в інтернет, а seed створює адміністратора з ADMIN_PASSWORD
// і демо-seed — демо-студента з DEMO_STUDENT_PASSWORD. Паролі з шаблону .env.example публічні, тому за
// них лише попереджаємо (запуск не блокуємо). Seed не змінює пароль уже створеного користувача:
// після зміни .env користувача треба видалити в БД.
const PUBLIC_PASSWORDS = [
  { variable: 'ADMIN_PASSWORD', who: 'адміністратор', user: 'admin' },
  { variable: 'DEMO_STUDENT_PASSWORD', who: 'демо-студент', user: 'демо-студента' },
];

function warnIfDefaultPasswords() {
  const example = path.join(root, '.env.example');
  if (!existsSync(example)) return;
  const template = readFileSync(example, 'utf8');
  for (const { variable, who, user } of PUBLIC_PASSWORDS) {
    const match = new RegExp(`^${variable}="?([^"\\r\\n]*)"?\\s*$`, 'm').exec(template);
    if (match && process.env[variable] === match[1]) {
      console.warn(
        `\nУВАГА: ${variable} у .env дорівнює публічному паролю з .env.example. Поки тунель запущено, застосунок ` +
          `доступний з інтернету, тож будь-хто, хто знає домен, може зайти як ${who}.\n` +
          `Змініть ${variable} у .env. Якщо користувач уже створений, seed його не оновить: видаліть ${user} ` +
          '(npm run db:studio -w server) і перезапустіть, щоб seed створив його з новим паролем (див. docs/code-freeze/dev-guide.md).\n',
      );
    }
  }
}

// Порожнє значення означає типовий порт, як у client/vite.config.ts (#144): з `??` ngrok отримав би
// порожній аргумент порту.
export function resolveClientPort(value) {
  return value || '5173';
}

function main() {
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const domain = (process.env.TUNNEL_DOMAIN ?? '').trim();
  if (!domain) {
    fail(
      'у .env не задано TUNNEL_DOMAIN. Вкажіть статичний домен ngrok без https:// і без шляху, наприклад ' +
        'TUNNEL_DOMAIN="my-name.ngrok-free.app" (див. docs/code-freeze/dev-guide.md, розділ «Перевірка на телефоні через HTTPS»).',
    );
  }
  // Лише ім'я хоста: схема, порт чи шлях зламали б allowedHosts у Vite й аргумент ngrok.
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(domain) || !domain.includes('.')) {
    fail(`TUNNEL_DOMAIN="${domain}" не схожий на ім'я хоста. Потрібен лише домен, без https:// і без шляху.`);
  }

  const port = resolveClientPort(process.env.CLIENT_PORT);

  if (process.argv.includes('--check')) {
    // Перевіряємо ngrok до старту серверів: інакше помилка з'явилась би лише всередині concurrently,
    // коли сервер і клієнт уже запущені.
    const ngrok = spawnSync('ngrok', ['version'], { stdio: 'ignore' });
    if (ngrok.error?.code === 'ENOENT') fail(NGROK_MISSING);
    if (ngrok.error || ngrok.status !== 0) {
      fail(
        `ngrok знайдено, але \`ngrok version\` завершився з помилкою (${ngrok.error?.message ?? `код ${ngrok.status}`}).`,
      );
    }
    warnIfDefaultPasswords();
    console.log(`Тунель: https://${domain} → http://localhost:${port}`);
    process.exit(0);
  }

  // Токен ngrok береться з локальної конфігурації ngrok (`ngrok config add-authtoken …`), не з репозиторію.
  const child = spawn('ngrok', ['http', port, '--url', `https://${domain}`], {
    stdio: 'inherit',
    shell: false,
  });

  child.on('error', (err) => {
    if (err.code === 'ENOENT') fail(NGROK_MISSING);
    fail(err.message);
  });
  child.on('exit', (code) => process.exit(code ?? 0));

  // Якщо `concurrently -k` чи Ctrl+C зупиняє обгортку, ngrok не повинен лишитися працювати: інакше він
  // займе статичний домен, і наступний запуск тунелю впаде з помилкою про активну сесію.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill(signal));
  }
  process.on('exit', () => child.kill());
}

// Тест імпортує resolveClientPort, тож тунель і читання .env запускаються лише при прямому запуску скрипта.
// realpath з обох боків: у папці за символьним посиланням (macOS, Linux) argv[1] містить посилання, а
// import.meta.url — реальний шлях, і без цього скрипт мовчки нічого б не робив.
function isRunDirectly() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isRunDirectly()) main();
