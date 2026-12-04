// Синхронність .env.example з кодом, перевірка SERVER_PORT і порожні порти (#117, #144, RP-03, RP-08). Без БД.
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { UserConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClientConfig } from '../../client/vite.config';

const repoRoot = path.resolve(import.meta.dirname, '../..');

function readRepoFile(relative: string): string {
  return readFileSync(path.join(repoRoot, relative), 'utf8');
}

// Розбір шаблону: рядки `NAME=value`, коментарі й порожні рядки пропускаються, лапки знімаються.
function parseEnvExample(): Map<string, string> {
  const vars = new Map<string, string>();
  for (const line of readRepoFile('.env.example').split(/\r?\n/)) {
    const [, name, value] = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim()) ?? [];
    if (name !== undefined && value !== undefined) vars.set(name, value.trim().replace(/^"(.*)"$/, '$1'));
  }
  return vars;
}

// Де код читає змінні середовища: сервер, seed, службові скрипти й конфігурація Vite (issue #117).
// Згенерований клієнт Prisma — не наш код.
const SCAN_ROOTS = ['server/src', 'server/prisma', 'scripts', 'client/vite.config.ts'];
const SKIP_DIRS = new Set(['generated', 'node_modules', 'migrations']);
const CODE_FILE = /\.(ts|mts|js|mjs)$/;

function listCodeFiles(relative: string): string[] {
  const full = path.join(repoRoot, relative);
  if (statSync(full).isFile()) return [relative];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : listCodeFiles(child);
    return CODE_FILE.test(entry.name) ? [child] : [];
  });
}

// `process.env.X` і `env.X` (Vite: `loadEnv` → `env.X`), `process.env['X']`, а також `requireEnv('X')` у seed,
// де назва передається рядком і інакше була б невидима для пошуку.
const ENV_READ_PATTERNS = [
  /\benv\.([A-Z][A-Z0-9_]*)\b/g,
  /\bprocess\.env\[\s*['"`]([A-Z][A-Z0-9_]*)['"`]\s*\]/g,
  /\brequireEnv\(\s*['"`]([A-Z][A-Z0-9_]*)['"`]\s*\)/g,
];

// Змінні, які задає середовище чи інструменти, а не розробник через .env. Їх у шаблоні бути не повинно.
const NOT_IN_TEMPLATE = new Set([
  'NODE_ENV', // задають Node.js-інструменти (Vite, тести), а не .env
  'CI', // задає GitHub Actions
]);

function envVarsReadByCode(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of SCAN_ROOTS.flatMap(listCodeFiles)) {
    const source = readRepoFile(file);
    for (const pattern of ENV_READ_PATTERNS) {
      for (const [, name] of source.matchAll(pattern)) {
        if (name === undefined || NOT_IN_TEMPLATE.has(name)) continue;
        found.set(name, [...(found.get(name) ?? []), file.replaceAll('\\', '/')]);
      }
    }
  }
  return found;
}

// Схоже на справжній секрет (RP-08). Правила свідомо короткі:
const SECRET_RULES: { name: string; test: (value: string) => boolean }[] = [
  // префікси токенів відомих сервісів: GitHub, Anthropic/OpenAI, Slack, AWS, Google
  {
    name: 'префікс відомого сервісу',
    test: (v) => /^(ghp_|gho_|github_pat_|sk-|xox[abprs]-|AKIA|AIza)/.test(v),
  },
  // приватний ключ або сертифікат у PEM
  { name: 'PEM-блок', test: (v) => v.includes('-----BEGIN') },
  // довге псевдовипадкове значення без пробілів із літерами й цифрами (так виглядають токени ngrok і API-ключі)
  {
    name: 'довгий псевдовипадковий рядок',
    test: (v) => /^[A-Za-z0-9_\-+/=]{24,}$/.test(v) && /[A-Za-z]/.test(v) && /\d/.test(v),
  },
];

function secretRulesMatched(value: string): string[] {
  return SECRET_RULES.filter((rule) => rule.test(value)).map((rule) => rule.name);
}

let tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'roomly-env-'));
  tempDirs.push(dir);
  return dir;
}

// Типові значення клієнта з виконаної конфігурації Vite (#120 зробив її виконуваною: createClientConfig).
function clientDefaults(config: UserConfig) {
  return {
    port: config.server?.port,
    proxy: (config.server?.proxy as Record<string, string> | undefined)?.['/api'],
    timezone: config.define?.__APP_TIMEZONE__ as string | undefined,
  };
}

// Підміни змінних і тимчасові папки не повинні переходити між тестами файла.
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs = [];
});

describe('.env.example і код (RP-03, RP-08)', () => {
  it('RP-03: кожна змінна, яку читає код, є в .env.example', () => {
    const template = parseEnvExample();
    const missing = [...envVarsReadByCode()]
      .filter(([name]) => !template.has(name))
      .map(([name, files]) => `${name} (${[...new Set(files)].join(', ')})`);

    expect(
      missing,
      'додайте змінні в .env.example з коментарем і в docs/code-freeze/env-variables.md',
    ).toEqual([]);
  });

  it('RP-03: у .env.example немає змінних, яких не читає жоден файл', () => {
    const read = envVarsReadByCode();
    const dead = [...parseEnvExample().keys()].filter((name) => !read.has(name));

    expect(dead).toEqual([]);
  });

  it('RP-03: типові значення портів і часового поясу в шаблоні збігаються з типовими в коді', async () => {
    const template = parseEnvExample();
    expect(template.get('SERVER_PORT')).toBe('3000');
    expect(template.get('CLIENT_PORT')).toBe('5173');
    expect(template.get('APP_TIMEZONE')).toBe('Europe/Kyiv');

    // Intl повертає канонічну назву зони (у частині збірок ICU — `Europe/Kiev`), тож порівнюємо канонічні форми.
    const canonicalZone = new Intl.DateTimeFormat('en-US', {
      timeZone: template.get('APP_TIMEZONE'),
    }).resolvedOptions().timeZone;

    // Сервер: порожні значення означають типові.
    vi.stubEnv('SERVER_PORT', '');
    vi.stubEnv('APP_TIMEZONE', '');
    const env = await loadEnvModule();
    expect(String(env.serverPort)).toBe(template.get('SERVER_PORT'));
    expect(env.appTimezone).toBe(canonicalZone);

    // Клієнт: виконуємо конфігурацію Vite без .env і з копією шаблону — результат має бути однаковим.
    // loadEnv бере й process.env з пріоритетом над файлом, тож значення оболонки й vitest.config прибираємо.
    for (const name of ['SERVER_PORT', 'CLIENT_PORT', 'APP_TIMEZONE', 'TUNNEL_DOMAIN'])
      vi.stubEnv(name, undefined);
    const withoutEnv = clientDefaults(createClientConfig('development', makeTempDir()));
    const templateDir = makeTempDir();
    copyFileSync(path.join(repoRoot, '.env.example'), path.join(templateDir, '.env'));
    const fromTemplate = clientDefaults(createClientConfig('development', templateDir));
    expect(withoutEnv).toEqual({
      port: Number(template.get('CLIENT_PORT')),
      proxy: `http://localhost:${template.get('SERVER_PORT')}`,
      timezone: JSON.stringify(canonicalZone),
    });
    expect(fromTemplate).toEqual(withoutEnv);

    // Тунель: та сама функція, що дає порт для `ngrok http` і для повідомлення `--check`.
    const { resolveClientPort } = await loadTunnelModule();
    expect(resolveClientPort(undefined)).toBe(template.get('CLIENT_PORT'));
  });

  // #144: порожнє значення в .env означає типове і для клієнта, і для тунелю, як уже для сервера.
  it('RP-03: порожні CLIENT_PORT і SERVER_PORT дають клієнту порт 5173 і проксі на 3000', () => {
    for (const name of ['SERVER_PORT', 'CLIENT_PORT', 'APP_TIMEZONE', 'TUNNEL_DOMAIN'])
      vi.stubEnv(name, undefined);
    const envDir = makeTempDir();
    writeFileSync(path.join(envDir, '.env'), 'CLIENT_PORT=\nSERVER_PORT=\n');

    const { port, proxy } = clientDefaults(createClientConfig('development', envDir));

    expect(port).toBe(5173);
    expect(proxy).toBe('http://localhost:3000');
  });

  it('RP-03: порожній CLIENT_PORT дає тунелю порт 5173, заданий береться як є', async () => {
    const { resolveClientPort } = await loadTunnelModule();

    expect(resolveClientPort('')).toBe('5173');
    expect(resolveClientPort('5180')).toBe('5180');
  });

  it('RP-03: DATABASE_URL у шаблоні веде на dev.db, а не на тестову test.db', () => {
    const url = parseEnvExample().get('DATABASE_URL');

    expect(url).toBe('file:./prisma/dev.db');
    expect(url).not.toContain('test.db');
  });

  it('RP-08: у .env.example немає схожого на справжній секрет', () => {
    const template = parseEnvExample();
    const suspicious = [...template]
      .map(([name, value]) => ({ name, rules: secretRulesMatched(value) }))
      .filter((entry) => entry.rules.length > 0);

    expect(suspicious).toEqual([]);
    // Домен тунеля особистий, тож у шаблоні порожній.
    expect(template.get('TUNNEL_DOMAIN')).toBe('');
  });

  it('RP-08: правила пошуку секретів спрацьовують на зразках', () => {
    // Зразки складаються під час виконання, щоб у репозиторії не лежало рядків, схожих на токени.
    expect(secretRulesMatched('ghp_' + 'x'.repeat(36))).toContain('префікс відомого сервісу');
    expect(secretRulesMatched('-----BEGIN ' + 'PRIVATE KEY-----')).toContain('PEM-блок');
    expect(secretRulesMatched('2Ab9'.repeat(8))).toContain('довгий псевдовипадковий рядок');
    expect(secretRulesMatched('roomly-admin-dev')).toEqual([]);
  });
});

// Скрипт тунелю — JavaScript без оголошень типів, тож шлях не літерал, а тип результату вказано явно.
// Імпорт не запускає тунель: main() викликається лише при прямому запуску скрипта (#144).
async function loadTunnelModule(): Promise<{ resolveClientPort: (value: string | undefined) => string }> {
  return import(pathToFileURL(path.join(repoRoot, 'scripts/dev-tunnel.mjs')).href);
}

async function loadEnvModule() {
  vi.resetModules();
  return import('../src/config/env');
}

describe('SERVER_PORT (RP-03)', () => {
  it.each(['abc', '70000', '0', '-1', '3000.5', '30 00'])(
    'RP-03: некоректний SERVER_PORT зупиняє запуск із назвою змінної (%s)',
    async (value) => {
      vi.stubEnv('SERVER_PORT', value);

      await expect(loadEnvModule()).rejects.toThrow(/SERVER_PORT.*1 до 65535.*SERVER_PORT=3000/);
    },
  );

  it.each(['', '   '])('RP-03: порожній SERVER_PORT дає 3000 (%j)', async (value) => {
    vi.stubEnv('SERVER_PORT', value);

    expect((await loadEnvModule()).serverPort).toBe(3000);
  });

  it.each([
    ['1', 1],
    ['65535', 65535],
    [' 4000 ', 4000],
  ])('RP-03: коректний SERVER_PORT %j приймається як %i', async (value, expected) => {
    vi.stubEnv('SERVER_PORT', value);

    expect((await loadEnvModule()).serverPort).toBe(expected);
  });
});
