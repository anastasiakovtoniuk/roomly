// Демо-seed (data_model.md §8, issues #9, #116): кімнати, слоти й демо-студент для ручної перевірки.
// [Пропозиція] P1, P2 (code_freeze.md): запускається зі `npm run setup` (тобто з `npm run dev` і
// `npm run dev:tunnel`) після seed адміністратора, а також окремо: `npm run db:seed:demo -w server`.
// Слоти рахуються відносно моменту запуску, інакше вони застаріють. Демо-студента (роль `student`)
// бере з DEMO_STUDENT_*; бронювань не створює (SM-01), адміністратора створює seed.ts.
// Нічого не видаляє й не змінює: повторний запуск лише додає те, чого бракує.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { PASSWORD_MIN_LENGTH } from '@roomly/shared';
import { prisma } from '../src/db/prisma';
import { Prisma } from '../src/generated/prisma/client';
import { now } from '../src/lib/clock';
import { localDateTimeToUtc, toLocalDate } from '../src/lib/localDate';

export interface DemoRoom {
  name: string;
  capacity: number;
  building: string;
  floor: number;
  equipment: string[];
}

// Різні корпуси, поверхи, місткість і обладнання; одна кімната без обладнання (US-2.2-AC-02).
export const DEMO_ROOMS: readonly DemoRoom[] = [
  { name: 'R101', capacity: 4, building: 'Корпус 1', floor: 1, equipment: ['Дошка', 'Телевізор'] },
  { name: 'R205', capacity: 6, building: 'Корпус 1', floor: 2, equipment: ['Проєктор', 'Дошка'] },
  {
    name: 'Бібліотека 3.1',
    capacity: 8,
    building: 'Бібліотека',
    floor: 3,
    equipment: ['Проєктор', 'Відеоконференція'],
  },
  { name: 'Тиха кімната', capacity: 2, building: 'Бібліотека', floor: 1, equipment: [] },
];

// Години початку за часовим поясом університету (APP_TIMEZONE); перерва о 12:00.
export const DEMO_SLOT_HOURS: readonly number[] = [9, 10, 11, 13, 14, 15, 16, 17];
export const DEMO_DAYS_AHEAD = 3;
const SLOT_DURATION_MS = 60 * 60 * 1000;

export interface SeedDemoResult {
  roomsCreated: number;
  roomsExisting: number;
  slotsCreated: number;
  slotsSkipped: number;
  studentsCreated: number;
  studentsExisting: number;
  // Змінних DEMO_STUDENT_* немає (старий .env, який ensure-env не оновлює): студента пропущено.
  studentsSkipped: number;
  // Пошта демо-студента для підсумку; пароля в результаті немає (RP-08).
  studentEmail: string | null;
}

// [Пропозиція] P2: демо-студент. Значення з .env.example публічні й лише для локальної розробки.
export interface DemoStudent {
  email: string;
  password: string;
  name: string;
}

const DEMO_STUDENT_VARIABLES = ['DEMO_STUDENT_EMAIL', 'DEMO_STUDENT_PASSWORD', 'DEMO_STUDENT_NAME'] as const;

// Та сама вартість bcrypt, що в seed.ts.
const BCRYPT_COST = 10;

// Демо-студент зі змінних середовища або перелік відсутніх змінних. Пошта нормалізується так само, як
// у реєстрації й seed.ts (без пробілів по краях, нижній регістр, BR-14). Закороткий пароль — помилка,
// а не пропуск: інакше студент існував би з паролем, з яким не пройде реєстрація (PASSWORD_MIN_LENGTH).
export function demoStudentFromEnv(
  env: Record<string, string | undefined> = process.env,
): { student: DemoStudent } | { missing: string[] } {
  const missing = DEMO_STUDENT_VARIABLES.filter((name) => !env[name]?.trim());
  if (missing.length > 0) return { missing };

  const password = env.DEMO_STUDENT_PASSWORD ?? '';
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`DEMO_STUDENT_PASSWORD має містити щонайменше ${PASSWORD_MIN_LENGTH} символів.`);
  }
  return {
    student: {
      email: (env.DEMO_STUDENT_EMAIL ?? '').trim().toLowerCase(),
      password,
      name: (env.DEMO_STUDENT_NAME ?? '').trim(),
    },
  };
}

// Створює користувача з роллю `student` напряму через Prisma, а не через API реєстрації: seed працює
// без запущеного сервера. Наявного користувача з тією ж поштою не змінює (ні ім'я, ні роль, ні пароль),
// як і seed.ts для адміністратора. Пароль нікуди не виводиться.
async function ensureDemoStudent(student: DemoStudent): Promise<'created' | 'existing'> {
  const existing = await prisma.user.findUnique({ where: { email: student.email }, select: { id: true } });
  if (existing) return 'existing';
  try {
    await prisma.user.create({
      data: {
        email: student.email,
        name: student.name,
        role: 'student',
        passwordHash: await bcrypt.hash(student.password, BCRYPT_COST),
      },
    });
  } catch (err) {
    // Два seed одночасно (наприклад, два `npm run dev`): обидва не знайшли користувача, другий create
    // порушує унікальність пошти (P2002). Це той самий «уже існує», а не помилка запуску. Не upsert:
    // наявного користувача seed не змінює.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'existing';
    throw err;
  }
  return 'created';
}

// Підсумок для виводу скрипта: лише кількості й пошта, без пароля (RP-08).
export function formatSeedDemoSummary(result: SeedDemoResult): string {
  const student =
    result.studentEmail === null
      ? 'демо-студента пропущено (немає змінних DEMO_STUDENT_*)'
      : result.studentsCreated > 0
        ? `створено демо-студента ${result.studentEmail}`
        : `демо-студент ${result.studentEmail} уже існує, без змін`;
  return (
    `Демо-seed: кімнат створено ${result.roomsCreated}, уже було ${result.roomsExisting}; ` +
    `слотів створено ${result.slotsCreated}, пропущено ${result.slotsSkipped} (уже є або перетинаються); ${student}.`
  );
}

// Дата `YYYY-MM-DD` через `days` календарних днів; лише арифметика дати, без часового поясу.
function addDays(date: string, days: number): string {
  const shifted = new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 24 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

// Кімнату шукаємо за назвою: name не унікальне в схемі (Q09), але скрипт локальний і одноразовий,
// тож пошук достатній для ідемпотентності. Наявну кімнату (і її qrToken) не змінюємо.
async function ensureRoom(room: DemoRoom): Promise<{ id: string; created: boolean }> {
  const existing = await prisma.room.findFirst({ where: { name: room.name }, select: { id: true } });
  if (existing) {
    return { id: existing.id, created: false };
  }
  const created = await prisma.room.create({
    data: {
      name: room.name,
      capacity: room.capacity,
      building: room.building,
      floor: room.floor,
      equipment: JSON.stringify(room.equipment),
      // Унікальний (TA-12) і невгадуваний токен; у вивід скрипта не потрапляє (FB-12).
      qrToken: randomBytes(24).toString('base64url'),
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

// `rooms` і `student` — лише для тестів: спільна тестова база містить кімнати й користувачів інших
// файлів тестів, тож тест передає власні унікальні назви й пошту. Скрипт завжди бере DEMO_ROOMS і
// студента з DEMO_STUDENT_*; `null` означає «змінних немає» (студента пропущено).
export async function seedDemo(
  rooms: readonly DemoRoom[] = DEMO_ROOMS,
  student?: DemoStudent | null,
): Promise<SeedDemoResult> {
  const startedAt = now();
  const today = toLocalDate(startedAt);
  const result: SeedDemoResult = {
    roomsCreated: 0,
    roomsExisting: 0,
    slotsCreated: 0,
    slotsSkipped: 0,
    studentsCreated: 0,
    studentsExisting: 0,
    studentsSkipped: 0,
    studentEmail: null,
  };

  let demoStudent: DemoStudent | null;
  if (student === undefined) {
    const fromEnv = demoStudentFromEnv();
    demoStudent = 'student' in fromEnv ? fromEnv.student : null;
    if ('missing' in fromEnv) {
      // Старий .env без нових рядків: підказка замість помилки, щоб запуск не зупинявся.
      console.log(
        `Демо-seed: демо-студента пропущено — у .env немає ${fromEnv.missing.join(', ')}. ` +
          'Додайте ці змінні з .env.example, щоб seed створив демо-студента.',
      );
    }
  } else {
    demoStudent = student;
  }
  if (demoStudent) {
    const outcome = await ensureDemoStudent(demoStudent);
    if (outcome === 'created') result.studentsCreated += 1;
    else result.studentsExisting += 1;
    result.studentEmail = demoStudent.email;
  } else {
    result.studentsSkipped += 1;
  }

  // Однакові для всіх кімнат проміжки: лише години, що ще не настали. Це вигляд демо-даних (RP-02,
  // code_freeze.md), а не правило бронювання: за рішенням B1 бронюються й слоти, що не завершились.
  const candidates: { startsAt: Date; endsAt: Date }[] = [];
  for (let day = 0; day <= DEMO_DAYS_AHEAD; day += 1) {
    const date = addDays(today, day);
    for (const hour of DEMO_SLOT_HOURS) {
      const startsAt = localDateTimeToUtc(date, hour);
      if (startsAt.getTime() > startedAt.getTime()) {
        candidates.push({ startsAt, endsAt: new Date(startsAt.getTime() + SLOT_DURATION_MS) });
      }
    }
  }
  const first = candidates[0];
  const last = candidates[candidates.length - 1];

  for (const demoRoom of rooms) {
    const room = await ensureRoom(demoRoom);
    if (room.created) result.roomsCreated += 1;
    else result.roomsExisting += 1;
    if (!first || !last) continue;

    // Слоти кімнати, що зачіпають увесь проміжок демо-seed, — одним запитом, а не запитом на кожен
    // слот: так seed не тримає SQLite сотнями дрібних запитів.
    const existing = await prisma.slot.findMany({
      where: { roomId: room.id, startsAt: { lt: last.endsAt }, endsAt: { gt: first.startsAt } },
      select: { startsAt: true, endsAt: true },
    });
    // Перетин із будь-яким слотом кімнати (BR-13) — і повторний запуск, і слот, створений вручну.
    const free = candidates.filter(
      (slot) => !existing.some((other) => slot.startsAt < other.endsAt && other.startsAt < slot.endsAt),
    );
    result.slotsSkipped += candidates.length - free.length;
    if (free.length > 0) {
      await prisma.slot.createMany({ data: free.map((slot) => ({ roomId: room.id, ...slot })) });
      result.slotsCreated += free.length;
    }
  }

  return result;
}

async function main() {
  const result = await seedDemo();
  console.log(formatSeedDemoSummary(result));
}

// Запуск лише як скрипта; тести імпортують seedDemo без побічних дій.
const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main()
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
