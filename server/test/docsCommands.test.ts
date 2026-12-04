// Команди, посилання й застарілі твердження в документації (#140, RP-09). Без БД і без моків: тест читає
// README.md, docs/README.md, AGENTS.md, CLAUDE.md і package.json кожного workspace, як це зробила б людина з чистим клоном.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../..');

function readRepoFile(relative: string): string {
  return readFileSync(path.join(repoRoot, relative), 'utf8');
}

// Скрипти кожного package.json: корінь і workspaces, на які README посилається через `-w`.
const WORKSPACES = { root: '.', server: 'server', client: 'client', shared: 'shared' } as const;
type Workspace = keyof typeof WORKSPACES;

function scriptsOf(workspace: Workspace): Set<string> {
  const pkg = JSON.parse(readRepoFile(path.join(WORKSPACES[workspace], 'package.json'))) as {
    scripts?: Record<string, string>;
  };
  return new Set(Object.keys(pkg.scripts ?? {}));
}

// `npm run <скрипт>` з необов'язковим `-w <workspace>` / `--workspace <workspace>`, і в блоках коду, і в тексті.
const NPM_RUN = /\bnpm run ([a-z][\w:.-]*)(?:\s+(?:-w|--workspace)[= ]([a-z]+))?/g;

// Команди, які README згадує свідомо, хоча скрипта з такою назвою немає. Кожен виняток — з причиною.
const NPM_RUN_EXCEPTIONS = new Set<string>([
  // поки порожньо: усі команди README мають відповідати скриптам
]);

// Markdown-посилання `[текст](ціль)`; зображення `![...](...)` теж підходять. Ціль може містити один рівень
// дужок (наприклад, `file(1).md`), інакше її було б обрізано на першій `)`.
const MARKDOWN_LINK = /\[[^\]]*\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g;

// `%20` та інші коди розкодовуються; якщо ціль не є коректним URI-кодуванням (наприклад, одиничний `%`),
// лишаємо сирий шлях: тоді тест назве саме це посилання, а не впаде з URIError.
function decodeTarget(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

function relativeLinkTargets(file: string): string[] {
  return [...readRepoFile(file).matchAll(MARKDOWN_LINK)]
    .map(([, target]) => target ?? '')
    .filter((target) => target !== '' && !/^(https?:|mailto:)/i.test(target) && !target.startsWith('#'))
    .map((target) => decodeTarget(target.split('#')[0] ?? ''));
}

// Твердження, що були правдою на попередніх етапах і тепер вводять в оману людину з чистим клоном.
const STALE_README_CLAIMS: { pattern: RegExp; why: string }[] = [
  {
    pattern: /--branch feature\/checkin-admin/,
    why: 'інтеграційна гілка другого сценарію злита; Quickstart клонує без --branch',
  },
  {
    pattern: /[Пп]оки [^.\n]{0,60}не злит/,
    why: 'другий сценарій злито, застереження «поки не злитий у main» більше не діє (RP-09)',
  },
  {
    pattern: /#56\b/,
    why: 'посилання на фінальний PR другого сценарію, який уже злито (RP-09)',
  },
  {
    pattern: /з `npm run dev` не запускається/,
    why: 'демо-seed запускається з npm run setup (#116, P1)',
  },
];

describe('документація й команди (RP-09)', () => {
  it('RP-09: кожна команда npm run у README існує в package.json', () => {
    const scripts = Object.fromEntries(
      (Object.keys(WORKSPACES) as Workspace[]).map((workspace) => [workspace, scriptsOf(workspace)]),
    ) as Record<Workspace, Set<string>>;
    const commands = [...readRepoFile('README.md').matchAll(NPM_RUN)].map(([full, script, workspace]) => ({
      full,
      script: script ?? '',
      workspace: (workspace ?? 'root') as Workspace,
    }));

    // Без цієї перевірки зміна формату README (наприклад, команди без `npm run`) мовчки зробила б тест порожнім.
    expect(commands.length).toBeGreaterThan(0);
    const missing = commands
      .filter(({ full }) => !NPM_RUN_EXCEPTIONS.has(full))
      .filter(({ script, workspace }) => !(workspace in WORKSPACES) || !scripts[workspace].has(script))
      .map(({ full }) => full);

    expect(missing, 'команди README без скрипта в package.json').toEqual([]);
  });

  it.each(['README.md', 'docs/README.md', 'AGENTS.md', 'CLAUDE.md'])(
    'RP-09: відносні посилання %s ведуть на наявні файли',
    (file) => {
      const targets = relativeLinkTargets(file);
      const broken = targets.filter(
        (target) => !existsSync(path.resolve(repoRoot, path.dirname(file), target)),
      );

      expect(targets.length).toBeGreaterThan(0);
      expect(broken, `${file}: посилання на файли, яких немає`).toEqual([]);
    },
  );

  it('RP-09: README не містить застарілих тверджень', () => {
    const readme = readRepoFile('README.md');
    const found = STALE_README_CLAIMS.filter(({ pattern }) => pattern.test(readme)).map(
      ({ pattern, why }) => `${pattern.source} — ${why}`,
    );

    expect(found).toEqual([]);
  });
});
