import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@roomly/shared';
import {
  DEMO_DAYS_AHEAD,
  DEMO_ROOMS,
  DEMO_SLOT_HOURS,
  demoStudentFromEnv,
  formatSeedDemoSummary,
  seedDemo,
  type DemoStudent,
} from '../prisma/seed-demo';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { resetClock, setClock } from '../src/lib/clock';
import { localDateTimeToUtc, toLocalDate } from '../src/lib/localDate';
import { sessionCookieFrom } from './helpers/auth';
import { createBookingRow } from './helpers/factories';

afterEach(() => {
  resetClock();
});

describe('localDateTimeToUtc', () => {
  it('година за Києвом узимку (UTC+2) і влітку (UTC+3)', () => {
    expect(localDateTimeToUtc('2026-11-03', 9).toISOString()).toBe('2026-11-03T07:00:00.000Z');
    expect(localDateTimeToUtc('2026-07-01', 9).toISOString()).toBe('2026-07-01T06:00:00.000Z');
  });

  it('дати переходу на літній і зимовий час', () => {
    // 28.03.2027 о 03:00 годинник переводять на 04:00; 25.10.2026 о 04:00 — на 03:00.
    expect(localDateTimeToUtc('2027-03-27', 9).toISOString()).toBe('2027-03-27T07:00:00.000Z');
    expect(localDateTimeToUtc('2027-03-28', 9).toISOString()).toBe('2027-03-28T06:00:00.000Z');
    expect(localDateTimeToUtc('2026-10-24', 9).toISOString()).toBe('2026-10-24T06:00:00.000Z');
    expect(localDateTimeToUtc('2026-10-25', 9).toISOString()).toBe('2026-10-25T07:00:00.000Z');
  });

  it('зворотне до toLocalDate: опівночі за Києвом — ще та сама дата', () => {
    const midnight = localDateTimeToUtc('2026-11-04', 0);
    expect(midnight.toISOString()).toBe('2026-11-03T22:00:00.000Z');
    expect(toLocalDate(midnight)).toBe('2026-11-04');
  });
});

// Тести цього блоку йдуть послідовно й спираються на дані попереднього. Тестова база спільна
// для всіх файлів, що виконуються паралельно, а rooms.test.ts створює власну кімнату «R101» —
// ту саму назву, що й у демо-кімнати. Тому seed тут отримує DEMO_ROOMS з унікальним префіксом
// цього запуску: інакше seed знайшов би чужу R101 як «наявну» (CI: expected 3 to be 4).
describe('демо-seed (data_model.md §8, issue #9)', () => {
  // 12:30 за Києвом: на сьогодні лишаються слоти з 13:00.
  const NOW = new Date('2026-11-02T10:30:00.000Z');
  const DEMO_DATES = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'];
  const PREFIX = `seed-test ${randomUUID()}`;
  const TEST_ROOMS = DEMO_ROOMS.map((room) => ({ ...room, name: `${PREFIX} ${room.name}` }));
  const TEST_ROOM_NAMES = TEST_ROOMS.map((r) => r.name);

  function demoRoomIds() {
    return prisma.room
      .findMany({ where: { name: { in: TEST_ROOM_NAMES } }, select: { id: true } })
      .then((rooms) => rooms.map((r) => r.id));
  }

  it('створює кімнати з різними корпусами, поверхами, місткістю й обладнанням і слоти лише в майбутньому', async () => {
    setClock(() => NOW);

    const result = await seedDemo(TEST_ROOMS, null);

    expect(result.roomsCreated).toBe(DEMO_ROOMS.length);
    expect(result.roomsExisting).toBe(0);
    expect(DEMO_ROOMS.length).toBeGreaterThanOrEqual(3);
    expect(DEMO_ROOMS.length).toBeLessThanOrEqual(4);

    const rooms = await prisma.room.findMany({ where: { name: { in: TEST_ROOM_NAMES } } });
    expect(rooms).toHaveLength(DEMO_ROOMS.length);
    expect(new Set(rooms.map((r) => r.building)).size).toBeGreaterThan(1);
    expect(new Set(rooms.map((r) => r.floor)).size).toBeGreaterThan(1);
    expect(new Set(rooms.map((r) => r.capacity)).size).toBeGreaterThan(1);
    expect(new Set(rooms.map((r) => r.qrToken)).size).toBe(rooms.length);
    const equipment = rooms.map((r) => JSON.parse(r.equipment) as unknown);
    expect(equipment.every((e) => Array.isArray(e) && e.every((item) => typeof item === 'string'))).toBe(
      true,
    );

    const slots = await prisma.slot.findMany({ where: { roomId: { in: rooms.map((r) => r.id) } } });
    // Сьогодні — лише 13:00…17:00 (5 слотів), далі DEMO_DAYS_AHEAD повних днів.
    const todayLeft = DEMO_SLOT_HOURS.filter((h) => h >= 13).length;
    const perRoom = todayLeft + DEMO_DAYS_AHEAD * DEMO_SLOT_HOURS.length;
    expect(result.slotsCreated).toBe(perRoom * rooms.length);
    expect(slots).toHaveLength(perRoom * rooms.length);
    expect(slots.every((s) => s.startsAt.getTime() > NOW.getTime())).toBe(true);
    expect(slots.every((s) => s.endsAt.getTime() - s.startsAt.getTime() === 60 * 60 * 1000)).toBe(true);
    expect(new Set(slots.map((s) => toLocalDate(s.startsAt)))).toEqual(new Set(DEMO_DATES));

    // Бронювань демо-seed не створює. Загальні лічильники користувачів і бронювань тут не годяться:
    // інші файли тестів пишуть у ту саму тестову базу. Демо-студента (#116) перевіряє окремий блок нижче.
    expect(await prisma.booking.count({ where: { slot: { roomId: { in: rooms.map((r) => r.id) } } } })).toBe(
      0,
    );
  });

  it('повторний запуск нічого не дублює', async () => {
    setClock(() => NOW);
    const roomIds = await demoRoomIds();
    const slotsBefore = await prisma.slot.count({ where: { roomId: { in: roomIds } } });

    const result = await seedDemo(TEST_ROOMS, null);

    expect(result).toMatchObject({ roomsCreated: 0, roomsExisting: DEMO_ROOMS.length, slotsCreated: 0 });
    expect(await demoRoomIds()).toHaveLength(DEMO_ROOMS.length);
    expect(await prisma.slot.count({ where: { roomId: { in: roomIds } } })).toBe(slotsBefore);
  });

  it('наступного дня додає слоти нової дати, але пропускає ті, що перетинаються з наявним слотом кімнати', async () => {
    const room = await prisma.room.findFirstOrThrow({ where: { name: TEST_ROOMS[0]?.name } });
    // Слот, створений «вручну»: 09:30–10:30 за Києвом 06.11 перетинає демо-слоти 09:00 і 10:00.
    await prisma.slot.create({
      data: {
        roomId: room.id,
        startsAt: new Date('2026-11-06T07:30:00.000Z'),
        endsAt: new Date('2026-11-06T08:30:00.000Z'),
      },
    });
    setClock(() => new Date(NOW.getTime() + 24 * 60 * 60 * 1000));

    const result = await seedDemo(TEST_ROOMS, null);

    expect(result.roomsCreated).toBe(0);
    // Нова дата 06.11: повний день у кожній кімнаті, крім двох слотів, що перетинаються.
    expect(result.slotsCreated).toBe(DEMO_SLOT_HOURS.length * DEMO_ROOMS.length - 2);
    const onNewDate = await prisma.slot.findMany({
      where: { roomId: room.id, startsAt: { gte: new Date('2026-11-05T22:00:00.000Z') } },
      orderBy: { startsAt: 'asc' },
    });
    expect(onNewDate.map((s) => s.startsAt.toISOString())).not.toContain('2026-11-06T07:00:00.000Z');
    expect(onNewDate.map((s) => s.startsAt.toISOString())).not.toContain('2026-11-06T08:00:00.000Z');
    expect(onNewDate).toHaveLength(DEMO_SLOT_HOURS.length - 2 + 1);
  });
});

// Issue #116, [Пропозиція] P2 (code_freeze.md): демо-студент. Кожен тест передає власну пошту, бо тестова
// база спільна й не очищується; кімнати там, де вони не потрібні, не передаються (`[]`).
describe('демо-студент (P2, issue #116)', () => {
  const app = createApp();
  const NOW = new Date('2026-11-02T10:30:00.000Z');
  const PASSWORD = 'demo-student-pass';

  function uniqueStudent(): DemoStudent {
    const fromEnv = demoStudentFromEnv({
      DEMO_STUDENT_EMAIL: `  Demo-${randomUUID()}@Example.COM `,
      DEMO_STUDENT_PASSWORD: PASSWORD,
      DEMO_STUDENT_NAME: ' Демо Студент ',
    });
    if (!('student' in fromEnv)) throw new Error('Студента не прочитано зі змінних');
    return fromEnv.student;
  }

  it('RP-02: змінні DEMO_STUDENT_* нормалізуються, відсутні перелічуються, закороткий пароль — помилка', () => {
    const student = uniqueStudent();
    expect(student.email).toBe(student.email.trim().toLowerCase());
    expect(student.email).toMatch(/^demo-[0-9a-f-]+@example\.com$/);
    expect(student.name).toBe('Демо Студент');

    expect(demoStudentFromEnv({})).toEqual({
      missing: ['DEMO_STUDENT_EMAIL', 'DEMO_STUDENT_PASSWORD', 'DEMO_STUDENT_NAME'],
    });
    expect(demoStudentFromEnv({ DEMO_STUDENT_EMAIL: 'a@example.com', DEMO_STUDENT_NAME: '  ' })).toEqual({
      missing: ['DEMO_STUDENT_PASSWORD', 'DEMO_STUDENT_NAME'],
    });
    expect(() =>
      demoStudentFromEnv({
        DEMO_STUDENT_EMAIL: 'a@example.com',
        DEMO_STUDENT_PASSWORD: 'short',
        DEMO_STUDENT_NAME: 'Демо',
      }),
    ).toThrow(/DEMO_STUDENT_PASSWORD/);
  });

  it('RP-02: демо-студент створюється з роллю student і входить через POST /api/auth/login', async () => {
    const student = uniqueStudent();

    const result = await seedDemo([], student);

    expect(result).toMatchObject({ studentsCreated: 1, studentsExisting: 0, studentsSkipped: 0 });
    expect(result.studentEmail).toBe(student.email);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email: student.email } });
    expect(stored.role).toBe('student');
    expect(stored.name).toBe('Демо Студент');
    expect(stored.passwordHash).not.toBe(PASSWORD);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: student.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect((login.body as MeResponse).user).toMatchObject({ email: student.email, role: 'student' });
    expect(sessionCookieFrom(login)).toMatch(/^roomly_session=/);
  });

  it('RP-04: повторний seed не дублює демо-студента й не змінює його', async () => {
    const student = uniqueStudent();
    await seedDemo([], student);
    const before = await prisma.user.findUniqueOrThrow({ where: { email: student.email } });

    const result = await seedDemo([], { ...student, name: 'Інше ім’я', password: 'other-password' });

    expect(result).toMatchObject({ studentsCreated: 0, studentsExisting: 1 });
    expect(await prisma.user.count({ where: { email: student.email } })).toBe(1);
    const after = await prisma.user.findUniqueOrThrow({ where: { email: student.email } });
    expect(after).toEqual(before);
  });

  it('RP-04: наявного користувача з тією ж поштою seed не змінює (ім’я, роль, хеш)', async () => {
    const student = uniqueStudent();
    const existing = await prisma.user.create({
      data: { email: student.email, name: 'Наявний', role: 'admin', passwordHash: 'existing-hash' },
    });

    const result = await seedDemo([], student);

    expect(result).toMatchObject({ studentsCreated: 0, studentsExisting: 1 });
    expect(await prisma.user.findUniqueOrThrow({ where: { email: student.email } })).toEqual(existing);
  });

  // Два seed одночасно на реальній БД (без підміни Prisma): обидва не знаходять користувача, а другий
  // create порушує унікальність пошти (P2002). Це має бути «уже існує», а не падіння запуску.
  it('RP-04: два паралельні seed з тим самим студентом — обидва без помилки, у БД один незмінений користувач', async () => {
    const student = uniqueStudent();

    const results = await Promise.all([seedDemo([], student), seedDemo([], student)]);

    expect(results.map((r) => r.studentsCreated).sort()).toEqual([0, 1]);
    expect(results.map((r) => r.studentsExisting).sort()).toEqual([0, 1]);
    const users = await prisma.user.findMany({ where: { email: student.email } });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ role: 'student', name: 'Демо Студент' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: student.email, password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it('RP-04: seed не видаляє наявних бронювань і не створює нових', async () => {
    const booking = await createBookingRow('active');
    const countBefore = await prisma.booking.count();
    setClock(() => NOW);

    await seedDemo(
      DEMO_ROOMS.map((room) => ({ ...room, name: `seed-booking ${randomUUID()} ${room.name}` })),
      uniqueStudent(),
    );

    expect(await prisma.booking.count()).toBe(countBefore);
    const stored = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(stored.status).toBe('active');
    expect(stored.cancelledAt).toBeNull();
  });

  it('RP-02: без змінних DEMO_STUDENT_* seed пропускає студента й не падає, кімнати й слоти створено', async () => {
    setClock(() => NOW);
    const rooms = DEMO_ROOMS.map((room) => ({
      ...room,
      name: `seed-no-student ${randomUUID()} ${room.name}`,
    }));

    const result = await seedDemo(rooms, null);

    expect(result).toMatchObject({
      roomsCreated: DEMO_ROOMS.length,
      studentsCreated: 0,
      studentsExisting: 0,
      studentsSkipped: 1,
      studentEmail: null,
    });
    expect(result.slotsCreated).toBeGreaterThan(0);
    expect(formatSeedDemoSummary(result)).toContain('демо-студента пропущено');
  });

  it('RP-08: вивід seed (підказки й підсумок) не містить пароля демо-студента', async () => {
    const student = uniqueStudent();
    const logged: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    try {
      const created = await seedDemo([], student);
      const repeated = await seedDemo([], student);
      logged.push(formatSeedDemoSummary(created), formatSeedDemoSummary(repeated));
    } finally {
      spy.mockRestore();
    }

    expect(logged.join('\n')).toContain(student.email);
    for (const line of logged) expect(line).not.toContain(PASSWORD);
  });
});
