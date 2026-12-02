import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  LIVE_BOOKING_STATUSES,
  type AdminBookingListResponse,
  type AdminBookingResponse,
  type AvailableSlotListResponse,
  type BookingListResponse,
  type BookingResponse,
  type BookingStatus,
  type ErrorBody,
} from '@roomly/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { AppError } from '../src/lib/appError';
import { setClock } from '../src/lib/clock';
import { cancelBookingByAdmin } from '../src/modules/admin/adminBookings.service';
import { cancelExpiredBookings } from '../src/modules/bookings/autoCancel';
import { adminSession, sessionCookieFrom } from './helpers/auth';
import { createBookingRow, createRoom, createSlot, createUser } from './helpers/factories';
import { at, useClock } from './helpers/time';

// Issue #114: тести скасування адміністратором з вимог (requirements.md §4: US-A.6, SYS-AC-04, 07, 09, 10;
// US-A.5-AC-02), api_spec.md §9 і рішень Code Freeze A1–A5, а не з коду #110. Матрицю «AC → тест»
// затверджено до читання реалізації (prompts/6.2_test_generation.md); з реалізації взято лише сигнатуру
// cancelBookingByAdmin для паралельного тесту. Тести автора реалізації (adminCancel.test.ts) не використовуються.
//
// Поточний слот — 10:00–11:00 за Києвом, дедлайн 10:15 (H01); майбутній — та сама година завтра.
// Рівно в дедлайн і рівно на початку слота не перевіряється (Q01); тексти повідомлень не фіксуються.

const app = createApp();

const TODAY_START = '2026-11-03T08:00:00.000Z';
const TOMORROW_START = '2026-11-04T08:00:00.000Z';
const TOMORROW = '2026-11-04';
const TODAY = '2026-11-03';
const IN_GRACE = at(TODAY_START, 5); // 10:05
const AFTER_DEADLINE = at(TODAY_START, 16); // 10:16

const MISSING_BOOKING_ID = '00000000-0000-4000-8000-000000000000';

async function studentSession(name = 'Студент') {
  const user = await createUser({ name });
  const res = await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return { cookie: sessionCookieFrom(res), userId: user.id, name: user.name, email: user.email };
}

// Власна кімната зі слотом і бронюванням власника в заданому статусі.
async function bookingFor(ownerId: string, status: BookingStatus = 'active', startsAt = TOMORROW_START) {
  const room = await createRoom();
  const slot = await createSlot(room.id, startsAt);
  const booking = await createBookingRow(status, { slotId: slot.id, userId: ownerId });
  return { room, slot, booking };
}

function adminCancel(cookie: string | null, bookingId: string) {
  const req = request(app).post(`/api/admin/bookings/${bookingId}/cancel`);
  if (cookie) req.set('Cookie', cookie);
  return req.send({});
}

function errorOf(res: request.Response) {
  return (res.body as ErrorBody).error;
}

async function stored(bookingId: string) {
  return prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
}

async function liveOnSlot(slotId: string) {
  return prisma.booking.count({ where: { slotId, status: { in: [...LIVE_BOOKING_STATUSES] } } });
}

describe('US-A.6: скасування адміністратором', () => {
  useClock(IN_GRACE);

  it('US-A.6-AC-01 (S01): адмін скасовує активне майбутнє бронювання — 200, cancelled_by_admin, cancelledAt', async () => {
    const admin = await adminSession(app);
    const olena = await studentSession('Олена');
    const { booking } = await bookingFor(olena.userId);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(200);
    const body = res.body as AdminBookingResponse;
    expect(body.serverTime).toBe(IN_GRACE.toISOString());
    expect(body.booking).toMatchObject({
      id: booking.id,
      status: 'cancelled_by_admin',
      cancelledAt: IN_GRACE.toISOString(),
      confirmedAt: null,
    });
    expect(body.booking.student).toEqual({ id: olena.userId, name: olena.name, email: olena.email });
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.cancelledAt?.toISOString()).toBe(IN_GRACE.toISOString());
    expect(row.confirmedAt).toBeNull();
  });

  it('US-A.6-AC-01 (A3): адмін скасовує active, що триває (10:05, у вікні підтвердження)', async () => {
    const admin = await adminSession(app);
    const { booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(200);
    expect((res.body as AdminBookingResponse).booking).toMatchObject({
      status: 'cancelled_by_admin',
      cancelledAt: IN_GRACE.toISOString(),
    });
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.cancelledAt?.toISOString()).toBe(IN_GRACE.toISOString());
  });

  it('US-A.6-AC-02 (S01), SYS-AC-10: після скасування майбутній слот вільний і його бронює інший студент', async () => {
    const admin = await adminSession(app);
    const bohdan = await studentSession('Богдан');
    const { slot, booking } = await bookingFor((await createUser()).id);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const available = await request(app)
      .get(`/api/rooms/${slot.roomId}/available-slots?date=${TOMORROW}`)
      .set('Cookie', bohdan.cookie);
    expect(available.status).toBe(200);
    expect(
      (available.body as AvailableSlotListResponse).slots.map((s) => [s.id, s.releasedByAutoCancel]),
    ).toEqual([[slot.id, false]]);

    const created = await request(app)
      .post('/api/bookings')
      .set('Cookie', bohdan.cookie)
      .send({ slotId: slot.id });

    expect(created.status).toBe(201);
    expect((created.body as BookingResponse).booking.status).toBe('active');
    expect(await liveOnSlot(slot.id)).toBe(1);
    expect((await stored(booking.id)).status).toBe('cancelled_by_admin');
  });

  it('US-A.6-AC-02, SYS-AC-10 (B1, B3): після скасування поточного бронювання слот бронюється одразу', async () => {
    const admin = await adminSession(app);
    const bohdan = await studentSession('Богдан');
    const { slot, booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const available = await request(app)
      .get(`/api/rooms/${slot.roomId}/available-slots?date=${TODAY}`)
      .set('Cookie', bohdan.cookie);
    // Слот звільнило скасування адміністратором, а не автоскасування: позначка US-2.6 — false (B3).
    expect(
      (available.body as AvailableSlotListResponse).slots.map((s) => [s.id, s.releasedByAutoCancel]),
    ).toEqual([[slot.id, false]]);

    const created = await request(app)
      .post('/api/bookings')
      .set('Cookie', bohdan.cookie)
      .send({ slotId: slot.id });

    expect(created.status).toBe(201);
    expect(await liveOnSlot(slot.id)).toBe(1);
  });

  it('US-A.6-AC-02 (BR-1): скасований запис не утримує слот, але другий живий запис сховище відхиляє', async () => {
    const admin = await adminSession(app);
    const { slot, booking } = await bookingFor((await createUser()).id);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    await createBookingRow('active', { slotId: slot.id, userId: (await createUser()).id });

    expect(await liveOnSlot(slot.id)).toBe(1);
    await expect(
      createBookingRow('active', { slotId: slot.id, userId: (await createUser()).id }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('US-A.6-AC-03 (S02): студент не скасовує чуже бронювання — 403 FORBIDDEN, бронювання active', async () => {
    const bohdan = await studentSession('Богдан');
    const { booking } = await bookingFor((await createUser({ name: 'Олена' })).id);

    const res = await adminCancel(bohdan.cookie, booking.id);

    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
    const row = await stored(booking.id);
    expect(row.status).toBe('active');
    expect(row.cancelledAt).toBeNull();
  });

  it('US-A.6-AC-03: власниця не викликає адмін-скасування свого бронювання — 403, бронювання active', async () => {
    const olena = await studentSession('Олена');
    const { booking } = await bookingFor(olena.userId);

    const res = await adminCancel(olena.cookie, booking.id);

    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
    expect((await stored(booking.id)).status).toBe('active');
  });

  it('US-A.6-AC-03: гість — 401 UNAUTHENTICATED, бронювання active', async () => {
    const { booking } = await bookingFor((await createUser()).id);

    const res = await adminCancel(null, booking.id);

    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHENTICATED');
    expect((await stored(booking.id)).status).toBe('active');
  });

  // Коди з api_spec.md: §9 — guard ролі закриває всі /api/admin/* (студент → 403); §1 — невідомий шлях або
  // метод під /api → 404 ENDPOINT_NOT_FOUND.
  it('SYS-AC-09: гість / студент / адмін для скасування й неіснуючого шляху /api/admin/…', async () => {
    const admin = await adminSession(app);
    const student = await studentSession();
    const { booking } = await bookingFor((await createUser()).id);
    const unknownPath = `/api/admin/bookings/${booking.id}/xyz`;

    const rows = [
      { who: 'гість', cookie: null, cancel: [401, 'UNAUTHENTICATED'], unknown: [401, 'UNAUTHENTICATED'] },
      { who: 'студент', cookie: student.cookie, cancel: [403, 'FORBIDDEN'], unknown: [403, 'FORBIDDEN'] },
    ] as const;
    for (const row of rows) {
      const cancel = await adminCancel(row.cookie, booking.id);
      expect([cancel.status, errorOf(cancel).code], `${row.who}: скасування`).toEqual([...row.cancel]);
      const unknownReq = request(app).post(unknownPath);
      if (row.cookie) unknownReq.set('Cookie', row.cookie);
      const unknown = await unknownReq.send({});
      expect([unknown.status, errorOf(unknown).code], `${row.who}: неіснуючий шлях`).toEqual([
        ...row.unknown,
      ]);
    }
    expect((await stored(booking.id)).status).toBe('active');

    const unknown = await request(app).post(unknownPath).set('Cookie', admin.cookie).send({});
    expect([unknown.status, errorOf(unknown).code]).toEqual([404, 'ENDPOINT_NOT_FOUND']);
    const cancel = await adminCancel(admin.cookie, booking.id);
    expect(cancel.status).toBe(200);
    expect((await stored(booking.id)).status).toBe('cancelled_by_admin');
  });
});

describe('SYS-AC-04: переходи й відмови адмін-скасування', () => {
  useClock(IN_GRACE);

  it.each(['confirmed', 'cancelled_by_student', 'auto_cancelled', 'cancelled_by_admin'] as const)(
    'SYS-AC-04 (A2): %s не скасовується — 409 BOOKING_STATUS_CONFLICT з currentStatus, стан не змінено',
    async (status) => {
      const admin = await adminSession(app);
      const { booking } = await bookingFor((await createUser()).id, status);
      const before = await stored(booking.id);

      const res = await adminCancel(admin.cookie, booking.id);

      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('BOOKING_STATUS_CONFLICT');
      expect(errorOf(res).details).toEqual({ currentStatus: status });
      const after = await stored(booking.id);
      expect(after.status).toBe(status);
      expect(after.cancelledAt?.toISOString() ?? null).toBe(before.cancelledAt?.toISOString() ?? null);
      expect(after.confirmedAt?.toISOString() ?? null).toBe(before.confirmedAt?.toISOString() ?? null);
    },
  );

  it('SYS-AC-04: невідомий UUID — 404 BOOKING_NOT_FOUND, не UUID — 400 VALIDATION_ERROR', async () => {
    const admin = await adminSession(app);

    const missing = await adminCancel(admin.cookie, MISSING_BOOKING_ID);
    expect(missing.status).toBe(404);
    expect(errorOf(missing).code).toBe('BOOKING_NOT_FOUND');

    const badId = await adminCancel(admin.cookie, 'not-a-uuid');
    expect(badId.status).toBe(400);
    expect(errorOf(badId).code).toBe('VALIDATION_ERROR');
    const fields = errorOf(badId).details?.fields as { path: string }[];
    expect(fields.map((field) => field.path)).toContain('params.bookingId');
  });
});

describe('SYS-AC-07: конкурентні дії на реальній БД (A4: перше умовне оновлення виграє)', () => {
  useClock(IN_GRACE);

  it('SYS-AC-07 (A4): паралельні скасування одного бронювання — рівно один успіх, решта BOOKING_STATUS_CONFLICT', async () => {
    const { booking } = await bookingFor((await createUser()).id);
    const attempts = 4;

    // Виклики сервісу без HTTP: так операції справді перемежовуються на одному з'єднанні з БД.
    const results = await Promise.allSettled(
      Array.from({ length: attempts }, () => cancelBookingByAdmin(booking.id)),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(attempts - 1);
    for (const result of rejected) {
      expect(result.reason).toBeInstanceOf(AppError);
      expect(result.reason).toMatchObject({
        code: 'BOOKING_STATUS_CONFLICT',
        details: { currentStatus: 'cancelled_by_admin' },
      });
    }
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.cancelledAt?.toISOString()).toBe(IN_GRACE.toISOString());
  });

  it('SYS-AC-07 (A4): студент підтвердив за QR раніше — адмін-скасування 409 currentStatus confirmed', async () => {
    const admin = await adminSession(app);
    const owner = await studentSession();
    const { room, booking } = await bookingFor(owner.userId, 'active', TODAY_START);
    const scan = await request(app)
      .post('/api/check-ins')
      .set('Cookie', owner.cookie)
      .send({ qrToken: room.qrToken });
    expect(scan.status).toBe(200);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(409);
    expect(errorOf(res).details).toEqual({ currentStatus: 'confirmed' });
    const row = await stored(booking.id);
    expect(row.status).toBe('confirmed');
    expect(row.cancelledAt).toBeNull();
  });

  it('SYS-AC-07 (A4): адмін скасував раніше — скан QR дає NO_CURRENT_BOOKING, запис не відновлено', async () => {
    const admin = await adminSession(app);
    const owner = await studentSession();
    const { room, booking } = await bookingFor(owner.userId, 'active', TODAY_START);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const scan = await request(app)
      .post('/api/check-ins')
      .set('Cookie', owner.cookie)
      .send({ qrToken: room.qrToken });

    expect(scan.status).toBe(422);
    expect(errorOf(scan).code).toBe('NO_CURRENT_BOOKING');
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.confirmedAt).toBeNull();
  });

  it('SYS-AC-07 (A4): автоскасування раніше (10:16) — адмін-скасування 409 currentStatus auto_cancelled', async () => {
    const admin = await adminSession(app);
    const { booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);
    await cancelExpiredBookings(AFTER_DEADLINE);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(409);
    expect(errorOf(res).details).toEqual({ currentStatus: 'auto_cancelled' });
    expect((await stored(booking.id)).status).toBe('auto_cancelled');
  });

  it('SYS-AC-07 (A4): адмін скасував раніше (10:05) — автоскасування о 10:16 запис не переписує', async () => {
    const admin = await adminSession(app);
    const { booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    await cancelExpiredBookings(AFTER_DEADLINE);

    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.cancelledAt?.toISOString()).toBe(IN_GRACE.toISOString());
  });

  // Залежить від уточнення контракту: api_spec.md §9 мовчить про ліниве автоскасування в адмін-скасуванні
  // (§1 перелічує читання, створення й підтвердження). Очікування — як у студентського скасування
  // (рішення авторки матриці); якщо реалізація цього не робить, тест і мутацію (д) знімаємо.
  it('SYS-AC-07, US-A.6-AC-01 (залежить від контракту): active після дедлайну до таймера — 409 currentStatus auto_cancelled', async () => {
    const admin = await adminSession(app);
    const { booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);
    setClock(() => AFTER_DEADLINE);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(409);
    expect(errorOf(res).details).toEqual({ currentStatus: 'auto_cancelled' });
    const row = await stored(booking.id);
    expect(row.status).toBe('auto_cancelled');
    expect(row.cancelledAt?.toISOString()).toBe(AFTER_DEADLINE.toISOString());
  });
});

describe('Наслідки скасування адміністратором', () => {
  useClock(IN_GRACE);

  it('US-A.7-AC-03 (A4): ручне підтвердження після адмін-скасування — 409 currentStatus cancelled_by_admin', async () => {
    const admin = await adminSession(app);
    const { booking } = await bookingFor((await createUser()).id, 'active', TODAY_START);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const res = await request(app)
      .post(`/api/admin/bookings/${booking.id}/confirm`)
      .set('Cookie', admin.cookie)
      .send({});

    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe('BOOKING_STATUS_CONFLICT');
    expect(errorOf(res).details).toEqual({ currentStatus: 'cancelled_by_admin' });
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.confirmedAt).toBeNull();
  });

  it('US-4.3 (A4): власниця не скасовує сама вже скасоване адміністратором — 409 currentStatus cancelled_by_admin', async () => {
    const admin = await adminSession(app);
    const olena = await studentSession('Олена');
    const { booking } = await bookingFor(olena.userId);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);
    const cancelledAt = (await stored(booking.id)).cancelledAt?.toISOString();

    const res = await request(app)
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Cookie', olena.cookie)
      .send({});

    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe('BOOKING_STATUS_CONFLICT');
    expect(errorOf(res).details).toEqual({ currentStatus: 'cancelled_by_admin' });
    const row = await stored(booking.id);
    expect(row.status).toBe('cancelled_by_admin');
    expect(row.cancelledAt?.toISOString()).toBe(cancelledAt);
  });

  it('A5, US-X.3, US-4.2: власниця бачить cancelled_by_admin у деталях і в past, а не в upcoming', async () => {
    const admin = await adminSession(app);
    const olena = await studentSession('Олена');
    const { booking } = await bookingFor(olena.userId);
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const details = await request(app).get(`/api/bookings/${booking.id}`).set('Cookie', olena.cookie);
    expect(details.status).toBe(200);
    expect((details.body as BookingResponse).booking).toMatchObject({
      status: 'cancelled_by_admin',
      cancelledAt: IN_GRACE.toISOString(),
    });

    // Слот завтра: запис зникає з upcoming через статус, а не тому, що слот почався.
    const upcoming = await request(app).get('/api/bookings?scope=upcoming').set('Cookie', olena.cookie);
    expect(upcoming.status).toBe(200);
    expect((upcoming.body as BookingListResponse).bookings.map((b) => b.id)).not.toContain(booking.id);

    const past = await request(app).get('/api/bookings?scope=past').set('Cookie', olena.cookie);
    expect(past.status).toBe(200);
    const shown = (past.body as BookingListResponse).bookings.filter((b) => b.id === booking.id);
    expect(shown.map((b) => b.status)).toEqual(['cancelled_by_admin']);
  });

  it('US-A.5-AC-02: GET /api/admin/bookings показує cancelled_by_admin поряд з active і confirmed', async () => {
    const admin = await adminSession(app);
    const owner = (await createUser()).id;
    const cancelled = await bookingFor(owner);
    const active = await bookingFor(owner);
    const confirmed = await bookingFor(owner, 'confirmed');
    expect((await adminCancel(admin.cookie, cancelled.booking.id)).status).toBe(200);

    const res = await request(app).get('/api/admin/bookings').set('Cookie', admin.cookie);

    expect(res.status).toBe(200);
    const byId = new Map((res.body as AdminBookingListResponse).bookings.map((b) => [b.id, b.status]));
    expect(byId.get(cancelled.booking.id)).toBe('cancelled_by_admin');
    expect(byId.get(active.booking.id)).toBe('active');
    expect(byId.get(confirmed.booking.id)).toBe('confirmed');
  });

  it('FB-12, BR-8: відповідь скасування без qrToken і без даних інших студентів', async () => {
    const admin = await adminSession(app);
    const olena = await studentSession('Олена');
    const other = await createUser({ name: 'Інший студент' });
    const { room, booking } = await bookingFor(olena.userId);
    await bookingFor(other.id);

    const res = await adminCancel(admin.cookie, booking.id);

    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(room.qrToken);
    expect(text).not.toContain('qrToken');
    expect(text).not.toContain(other.email);
    expect(text).not.toContain('passwordHash');
    expect((res.body as AdminBookingResponse).booking.student).toEqual({
      id: olena.userId,
      name: olena.name,
      email: olena.email,
    });
  });
});
