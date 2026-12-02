import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClientConfig, resolveAppTimezone } from '../vite.config';

// RP-08 (code_freeze.md §5): значення приватних змінних не потрапляють у збірку клієнта; збірка
// не залежить від наявності .env. Справжній `vite build` з client/vite.config.ts у тимчасову папку,
// без моків Vite. .env розробника не читається й не змінюється: envDir — тимчасова папка.

const clientRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(clientRoot, '..');

// Приватні змінні з issue #120; DEMO_STUDENT_PASSWORD додає #116, тут він теж перевіряється.
const PRIVATE_VARS = ['ADMIN_PASSWORD', 'DEMO_STUDENT_PASSWORD', 'ADMIN_EMAIL'] as const;
// Рідкісний, але дійсний пояс: його поява у виводі доводить, що define працює саме з .env.
const MARKED_TIMEZONE = 'America/Argentina/Ushuaia';
// Типовий пояс у тому написанні, яке дає Intl цієї версії Node: ICU може повернути аліас
// «Europe/Kiev» замість «Europe/Kyiv», браузер приймає обидва.
const DEFAULT_TIMEZONE = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kyiv' }).resolvedOptions()
  .timeZone;
// Дві збірки на тест; на Windows холодний старт помітно довший.
const BUILD_TIMEOUT_MS = 120_000;

let tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), `roomly-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

async function buildClient(envDir: string): Promise<string> {
  const outDir = await makeTempDir('dist');
  const config = createClientConfig('production', envDir);
  await build({
    ...config,
    configFile: false,
    root: clientRoot,
    mode: 'production',
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
  });
  return outDir;
}

async function readOutput(dir: string): Promise<string> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  expect(files.length).toBeGreaterThan(0);
  const contents = await Promise.all(
    files.map((entry) => readFile(path.join(entry.parentPath, entry.name), 'utf8')),
  );
  return contents.join('\n');
}

beforeEach(() => {
  // loadEnv бере й process.env з пріоритетом над файлом: прибираємо значення оболонки розробника,
  // щоб збірка бачила лише підготовлений .env.
  for (const name of [...PRIVATE_VARS, 'APP_TIMEZONE']) vi.stubEnv(name, undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe('Збірка клієнта й змінні середовища', () => {
  it(
    'RP-08: збірка клієнта не містить значень приватних змінних',
    async () => {
      // .env на основі .env.example, приватні значення замінено унікальними маркерами.
      const markers = Object.fromEntries(
        PRIVATE_VARS.map((name) => [name, `roomly-secret-${name.toLowerCase()}-${Date.now()}`]),
      ) as Record<(typeof PRIVATE_VARS)[number], string>;
      const template = await readFile(path.join(repoRoot, '.env.example'), 'utf8');
      const overridden = new Set<string>(['APP_TIMEZONE', ...PRIVATE_VARS]);
      const lines = template.split(/\r?\n/).filter((line) => {
        const name = /^\s*([A-Z0-9_]+)\s*=/.exec(line)?.[1];
        return !name || !overridden.has(name);
      });
      lines.push(`APP_TIMEZONE="${MARKED_TIMEZONE}"`);
      for (const name of PRIVATE_VARS) lines.push(`${name}="${markers[name]}"`);
      const envDir = await makeTempDir('env');
      await writeFile(path.join(envDir, '.env'), lines.join('\n'), 'utf8');

      const output = await readOutput(await buildClient(envDir));

      for (const name of PRIVATE_VARS) expect(output.includes(markers[name]), name).toBe(false);
      expect(output).toContain(MARKED_TIMEZONE);
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    'RP-08: збірка клієнта не залежить від наявності .env',
    async () => {
      // Порожня папка: loadEnv повертає порожній набір, діють типові значення.
      const output = await readOutput(await buildClient(await makeTempDir('no-env')));
      expect(output).toContain(DEFAULT_TIMEZONE);
    },
    BUILD_TIMEOUT_MS,
  );

  it('RP-02: некоректний APP_TIMEZONE зупиняє збірку зрозумілим повідомленням', () => {
    expect(() => resolveAppTimezone('Europe/Kiyv')).toThrow(/APP_TIMEZONE="Europe\/Kiyv".*IANA/);
    // Порожнє значення в .env — не помилка: діє типовий пояс.
    expect(resolveAppTimezone('')).toBe(DEFAULT_TIMEZONE);
    expect(resolveAppTimezone('  ')).toBe(DEFAULT_TIMEZONE);
    expect(resolveAppTimezone(undefined)).toBe(DEFAULT_TIMEZONE);
    expect(resolveAppTimezone(' Europe/Kyiv ')).toBe(DEFAULT_TIMEZONE);
  });
});
