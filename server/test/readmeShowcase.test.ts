// Автоперевірка вітрини репозиторію (#139, RP-13…RP-18): структура README, перенесені документи, доступи
// для перевірки й відносні посилання. Без БД і мережі: лише читає файли репозиторію. Тест команд документації
// і посилань в усіх файлах — окрема перевірка (#140); тут лише вітрина.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../..');

function read(relative: string): string {
  return readFileSync(path.join(repoRoot, relative), 'utf8').replace(/\r\n/g, '\n');
}

// Орієнтир довжини README за S3 (docs/code-freeze/spec.md, 8.2): до 200 рядків. Порожні рядки не рахуємо,
// бо Quickstart (по команді в блоці), «Змінні середовища» й «Статус MVP» належать іншим issues і разом
// займають ≈134 рядки (на момент #139). Ліміт лишає запас під вітрину, але не фіксує поточну довжину: його
// мета — відсікти щоденник і чернетки (колишній README мав 430 рядків), а не вигляд розмітки. Звузити його
// можна лише за рішенням команди, бо S3 — рішення команди.
const README_MAX_LINES = 200;

interface Section {
  title: string;
  level: number;
  body: string[];
}

// Розбір Markdown на розділи за заголовками; рядки всередині блоків коду заголовками не вважаються.
function parseSections(markdown: string): Section[] {
  const sections: Section[] = [];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) inFence = !inFence;
    const heading = inFence ? null : /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      sections.push({ title: heading[2] ?? '', level: (heading[1] ?? '').length, body: [] });
    } else {
      sections.at(-1)?.body.push(line);
    }
  }
  return sections;
}

const readme = read('README.md');
const readmeSections = parseSections(readme);
const topLevel = readmeSections.filter((s) => s.level === 2).map((s) => s.title);

function sectionBody(title: string): string[] {
  const section = readmeSections.find((s) => s.level === 2 && s.title.startsWith(title));
  expect(section, `у README немає розділу «${title}»`).toBeDefined();
  return section?.body ?? [];
}

// Слаг заголовка за правилами GitHub: нижній регістр, без розділових знаків, пробіли → дефіси.
function slug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .replace(/ /g, '-');
}

function headingSlugs(markdown: string): Set<string> {
  return new Set(parseSections(markdown).map((s) => slug(s.title)));
}

// Відносні посилання `](ціль)` поза блоками коду: зовнішні, пошта й абсолютні шляхи пропускаються.
function relativeLinks(markdown: string): string[] {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, '');
  return [...withoutFences.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)]
    .map((m) => m[1] ?? '')
    .filter((target) => target !== '' && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(target));
}

// Усі файли клієнта, крім тестів: звідси беруться тексти інтерфейсу.
function listClientSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listClientSources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}
function parseEnvExample(): Map<string, string> {
  const vars = new Map<string, string>();
  for (const line of read('.env.example').split('\n')) {
    const [, name, value] = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim()) ?? [];
    if (name !== undefined && value !== undefined) vars.set(name, value.trim().replace(/^"(.*)"$/, '$1'));
  }
  return vars;
}

describe('Вітрина репозиторію: README', () => {
  it('RP-13: README починається з назви, а розділи йдуть у порядку: Про проєкт, Реалізований функціонал, Quickstart, Як перевірити роботу програми, Карта репозиторію', () => {
    expect(readme.startsWith('# ')).toBe(true);
    const required = [
      'Про проєкт',
      'Реалізований функціонал',
      'Quickstart',
      'Як перевірити роботу програми',
      'Карта репозиторію',
    ];
    const positions = required.map((name) => topLevel.findIndex((title) => title.startsWith(name)));
    expect(
      positions.every((p) => p >= 0),
      `відсутній один із розділів: ${JSON.stringify(topLevel)}`,
    ).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // Перші два розділи — одразу після назви: вітрина починається з суті.
    expect(topLevel[0]).toBe('Про проєкт');
    expect(topLevel[1]?.startsWith('Реалізований функціонал')).toBe(true);
  });

  it('RP-13: у README немає розділів перших тижнів і заголовків з номерами issues на кшталт «(#12)»', () => {
    const forbidden = ['Проблема', 'Цільова аудиторія', 'Початкова ідея рішення', 'Очікуваний результат'];
    for (const section of readmeSections) {
      expect(forbidden, `чернетка в README: «${section.title}»`).not.toContain(section.title);
      expect(section.title, `заголовок з номером issue: «${section.title}»`).not.toMatch(/\(#\d+/);
    }
  });

  it(`RP-13: довжина README не перевищує орієнтир S3 (${README_MAX_LINES} непорожніх рядків)`, () => {
    const lines = readme.split('\n').filter((line) => line.trim() !== '').length;
    expect(lines).toBeLessThanOrEqual(README_MAX_LINES);
  });

  it('RP-15: кожен пункт «Реалізованого функціоналу» посилається на історію (US-…) або на розділ «Статус MVP»', () => {
    const bullets = sectionBody('Реалізований функціонал').filter((line) => line.startsWith('- '));
    expect(bullets.length).toBeGreaterThanOrEqual(5);
    for (const bullet of bullets) {
      expect(bullet, `пункт без історії й без посилання на «Статус MVP»: ${bullet}`).toMatch(
        /US-[0-9A-Z]+\.[0-9]+|\(#статус-mvp-scope-status\)/,
      );
    }
  });

  it('RP-15: усі історії з переліку функціоналу є в таблиці «Статус MVP»', () => {
    const tableIds = new Set(
      sectionBody('Статус MVP')
        .map((line) => /^\|\s*(US-[0-9A-Z]+\.[0-9]+[ab]?)\s*\|/.exec(line)?.[1])
        .filter((id): id is string => id !== undefined),
    );
    expect(tableIds.size).toBeGreaterThanOrEqual(31);
    const mentioned = sectionBody('Реалізований функціонал')
      .join('\n')
      .match(/US-[0-9A-Z]+\.[0-9]+[ab]?/g);
    expect(mentioned?.length ?? 0).toBeGreaterThan(0);
    for (const id of mentioned ?? [])
      expect(tableIds.has(id), `${id} немає в таблиці «Статус MVP»`).toBe(true);
  });

  it('RP-16: «Карта репозиторію» згадує client/, server/, shared/, docs/, prompts/, results/, scripts/ і .github/, і кожна згадана папка існує', () => {
    const mapText = sectionBody('Карта репозиторію').join('\n');
    for (const folder of ['client', 'server', 'shared', 'docs', 'prompts', 'results', 'scripts', '.github']) {
      expect(mapText, `у карті немає ${folder}/`).toContain(`[${folder}/](`);
      expect(statSync(path.join(repoRoot, folder)).isDirectory(), `${folder}/ не існує`).toBe(true);
    }
  });

  it('RP-17: у «Як перевірити роботу програми» є пошта й пароль адміністратора й демо-студента з .env.example і від 3 до 5 нумерованих кроків', () => {
    const body = sectionBody('Як перевірити роботу програми');
    const env = parseEnvExample();
    const credentials: [string, string | undefined, string | undefined][] = [
      ['адміністратор', env.get('ADMIN_EMAIL'), env.get('ADMIN_PASSWORD')],
      ['демо-студент', env.get('DEMO_STUDENT_EMAIL'), env.get('DEMO_STUDENT_PASSWORD')],
    ];
    for (const [role, email, password] of credentials) {
      expect(email, `у .env.example немає пошти (${role})`).toBeTruthy();
      expect(password, `у .env.example немає пароля (${role})`).toBeTruthy();
      const row = body.find((line) => line.startsWith('|') && line.includes(`\`${email}\``));
      expect(row, `у README немає рядка доступів (${role})`).toBeDefined();
      expect(row, `пароль у README не збігається з .env.example (${role})`).toContain(`\`${password}\``);
    }
    const steps = body.filter((line) => /^\d+\.\s/.test(line));
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.length).toBeLessThanOrEqual(5);
  });

  it('RP-17: назви кнопок, пунктів меню й статусів у кроках сценарію існують в інтерфейсі клієнта', () => {
    const steps = sectionBody('Як перевірити роботу програми').filter((line) => /^\d+\.\s/.test(line));
    const labels = steps.flatMap((step) => [...step.matchAll(/«([^»]+)»/g)].map((m) => m[1] ?? ''));
    expect(labels.length).toBeGreaterThan(0);
    const clientSource = listClientSources(path.join(repoRoot, 'client/src'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    for (const label of labels) {
      expect(clientSource, `у кроках README згадано «${label}», якого немає в client/src`).toContain(label);
    }
  });
  it('RP-18: відносні посилання README ведуть на наявні файли, а якорі — на наявні заголовки', () => {
    expectLinksResolve('README.md');
  });
});

describe('Вітрина репозиторію: документація', () => {
  it('RP-14: docs/early-stages/project-background.md містить перенесені розділи перших тижнів', () => {
    const titles = parseSections(read('docs/early-stages/project-background.md')).map((s) => s.title);
    for (const title of ['Проблема', 'Цільова аудиторія', 'Початкова ідея рішення', 'Очікуваний результат']) {
      expect(titles, `у project-background.md немає розділу «${title}»`).toContain(title);
    }
  });

  it('RP-14: docs/code-freeze/dev-guide.md містить нотатки реалізації, сценарії й команди', () => {
    const titles = parseSections(read('docs/code-freeze/dev-guide.md')).map((s) => s.title);
    for (const title of [
      'Покрокові сценарії',
      'Автоматичні перевірки',
      'Інші команди',
      'Перевірка на телефоні через HTTPS',
      'Нотатки реалізації',
    ]) {
      expect(titles, `у dev-guide.md немає розділу «${title}»`).toContain(title);
    }
    // Нотатки реалізації не повинні повертати в заголовки номери issues.
    for (const title of titles) expect(title, `заголовок з номером issue: «${title}»`).not.toMatch(/\(#\d+/);
  });

  it('RP-14: docs/README.md існує, а в корені docs/ лише README.md і п’ять тек за призначенням', () => {
    expect(existsSync(path.join(repoRoot, 'docs/README.md'))).toBe(true);
    const entries = readdirSync(path.join(repoRoot, 'docs'), { withFileTypes: true });
    expect(entries.filter((e) => e.isFile()).map((e) => e.name)).toEqual(['README.md']);
    // Жорсткість навмисна (S1, spec 8.8): нова тека в docs/ — це зміна структури, тож її додають одночасно в
    // spec, `docs/README.md` і цей список.
    expect(
      entries
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(),
      'у docs/ має бути рівно п’ять тек за S1; нову теку додайте в spec 8.8, docs/README.md і цей тест',
    ).toEqual(['architecture', 'code-freeze', 'early-stages', 'requirements', 'testing']);
  });

  it('RP-18: відносні посилання docs/README.md і нових документів ведуть на наявні файли й заголовки', () => {
    for (const file of [
      'docs/README.md',
      'docs/code-freeze/README.md',
      'docs/code-freeze/dev-guide.md',
      'docs/early-stages/project-background.md',
    ]) {
      expectLinksResolve(file);
    }
  });
});

// Перевіряє, що кожне відносне посилання файла веде на наявний файл чи папку, а якір — на заголовок цільового .md.
function expectLinksResolve(file: string): void {
  const markdown = read(file);
  const links = relativeLinks(markdown);
  expect(links.length, `у ${file} немає відносних посилань`).toBeGreaterThan(0);
  for (const target of links) {
    const [pathPart = '', ...anchorParts] = target.split('#');
    const anchor = anchorParts.join('#');
    const absolute =
      pathPart === '' ? path.join(repoRoot, file) : path.join(repoRoot, path.dirname(file), pathPart);
    expect(existsSync(absolute), `${file}: посилання на неіснуючий шлях «${target}»`).toBe(true);
    if (anchor !== '' && statSync(absolute).isFile() && absolute.endsWith('.md')) {
      const text = pathPart === '' ? markdown : readFileSync(absolute, 'utf8').replace(/\r\n/g, '\n');
      expect(headingSlugs(text).has(decodeURIComponent(anchor)), `${file}: немає якоря «${target}»`).toBe(
        true,
      );
    }
  }
}
