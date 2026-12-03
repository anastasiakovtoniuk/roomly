import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  LIVE_BOOKING_STATUSES,
  type AvailableSlotListResponse,
  type BookingListResponse,
  type BookingResponse,
  type CheckInResult,
} from '@roomly/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { setClock } from '../src/lib/clock';
import { registerStudent } from './helpers/auth';
import { createBookingRow, createRoom, createSlot } from './helpers/factories';
import { useClock } from './helpers/time';

// Issue #115: тести з вимог US-2.6 і дедлайну розпочатого слота (requirements.md §4: US-2.6-AC-01…03,
// US-2.4-AC-01…03, US-3.1-AC-02, US-3.2b-AC-01, SYS-AC-01, 02, 03, 06, 10), api_spec.md §6–§8 і рішень
// Code Freeze B1–B5 (docs/scenarios/code_freeze.md). Матрицю «AC → тест» затверджено до читання
// реалізації #111 (prompts/6.2_test_generation.md, секція Рахманової Вікторії).
//
// Слот 10.11.2026 14:00–15:00 за Києвом (UTC+2), grace period 15 хв (H01). Бронювання до початку
// створюються через API о 13:00, тож їхній дедлайн 14:15. Таймер автоскасування не стартує: стан
// змінює лише ліниве автоскасування в запитах. Рівно `deadline` і рівно `startsAt` не перевіряються (Q01);
// межа рівно в `endsAt` вирішена в B1.

const app = createApp();

const DATE = '2026-11-10';
// Момент за Києвом у день сценарію: kyiv(14, 20) — 14:20 (12:20 UTC).
function kyiv(hours: number, minutes = 0, ms = 0): Date {
  return new Date(Date.UTC(2026, 10, 10, hours - 2, minutes, 0, ms));
}
const iso = (date: Date) => date.toISOString();
const clock = (date: Date) => setClock(() => date);

async function slotOfScenario() {
  const room = await createRoom();
  const slot = await createSlot(room.id, kyiv(14));
  return { room, slot };
}

function book(cookie: string, slotId: string) {
  return request(app).post('/api/bookings').set('Cookie', cookie).send({ slotId });
}

async function availableSlots(cookie: string, roomId: string) {
  const res = await request(app)
    .get(`/api/rooms/${roomId}/available-slots`)
    .query({ date: DATE })
    .set('Cookie', cookie);
  expect(res.status).toBe(200);
  return res.body as AvailableSlotListResponse;
}

function checkIn(cookie: string, qrToken: string) {
  return request(app).post('/api/check-ins').set('Cookie', cookie).send({ qrToken });
}

async function stored(bookingId: string) {
  return prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
}

async function liveOnSlot(slotId: string) {
  return prisma.booking.findMany({ where: { slotId, status: { in: [...LIVE_BOOKING_STATUSES] } } });
}

// Студент А бронює слот о 13:00 і не підтверджує; о 14:16 запит зі списком доступності автоскасовує запис.
async function releasedSlot() {
  const { room, slot } = await slotOfScenario();
  const a = await registerStudent(app, 'Олена');
  clock(kyiv(13));
  const res = await book(a.cookie, slot.id);
  expect(res.status).toBe(201);
  const aBookingId = (res.body as BookingResponse).booking.id;

  clock(kyiv(14, 16));
  const list = await availableSlots(a.cookie, room.id);
  expect(list.slots.map((s) => s.id)).toContain(slot.id);
  expect((await stored(aBookingId)).status).toBe('auto_cancelled');
  return { room, slot, a, aBookingId };
}

// Після releasedSlot студент Б бронює звільнений розпочатий слот о 14:20.
async function rebookedByB() {
  const released = await releasedSlot();
  const b = await registerStudent(app, 'Богдан');
  clock(kyiv(14, 20));
  const res = await book(b.cookie, released.slot.id);
  expect(res.status).toBe(201);
  return { ...released, b, bBooking: (res.body as BookingResponse).booking };
}

describe('US-2.6: слоти після автоскасування', () => {
  useClock();

  it('US-2.6-AC-01: о 14:16 інший студент бачить звільнений слот з releasedByAutoCancel: true', async () => {
    const { room, slot } = await slotOfScenario();
    const a = await registerStudent(app, 'Олена');
    clock(kyiv(13));
    const created = await book(a.cookie, slot.id);
    expect(created.status).toBe(201);
    const aBookingId = (created.body as BookingResponse).booking.id;

    clock(kyiv(14, 16));
    const b = await registerStudent(app, 'Богдан');
    const list = await availableSlots(b.cookie, room.id);

    expect(list.slots).toEqual([
      {
        id: slot.id,
        roomId: room.id,
        startsAt: iso(kyiv(14)),
        endsAt: iso(kyiv(15)),
        releasedByAutoCancel: true,
      },
    ]);
    const row = await stored(aBookingId);
    expect(row.status).toBe('auto_cancelled');
    expect(row.cancelledAt).not.toBeNull();
    expect(await liveOnSlot(slot.id)).toHaveLength(0);
  });

  it('US-2.6-AC-02: після нового бронювання Б о 14:20 слот не видно вільним, третій студент → 409 SLOT_ALREADY_BOOKED', async () => {
    const { room, slot, aBookingId, b, bBooking } = await rebookedByB();
    const c = await registerStudent(app, 'Віра');

    expect((await availableSlots(b.cookie, room.id)).slots.map((s) => s.id)).not.toContain(slot.id);
    expect((await availableSlots(c.cookie, room.id)).slots.map((s) => s.id)).not.toContain(slot.id);

    const third = await book(c.cookie, slot.id);
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('SLOT_ALREADY_BOOKED');

    const live = await liveOnSlot(slot.id);
    expect(live.map((row) => row.id)).toEqual([bBooking.id]);
    expect((await stored(aBookingId)).status).toBe('auto_cancelled');
  });

  it('US-2.6-AC-03, US-3.1-AC-02: звільнений розпочатий слот бронюється звичайним POST → 201 active, дедлайн 14:35 (B2)', async () => {
    const { room, slot, aBookingId } = await releasedSlot();
    const b = await registerStudent(app, 'Богдан');
    clock(kyiv(14, 20));

    const res = await book(b.cookie, slot.id);

    expect(res.status).toBe(201);
    const { booking, serverTime } = res.body as BookingResponse;
    expect(booking.status).toBe('active');
    expect(booking.room.id).toBe(room.id);
    expect(booking.slot).toEqual({ id: slot.id, startsAt: iso(kyiv(14)), endsAt: iso(kyiv(15)) });
    expect(booking.deadline).toBe(iso(kyiv(14, 35)));
    expect(serverTime).toBe(iso(kyiv(14, 20)));

    const row = await stored(booking.id);
    expect(row.userId).toBe(b.userId);
    expect(row.status).toBe('active');
    expect(row.deadline.toISOString()).toBe(iso(kyiv(14, 35)));
    expect((await stored(aBookingId)).status).toBe('auto_cancelled');
  });

  it('US-2.6-AC-03, SYS-AC-06: паралельне бронювання звільненого слота двома студентами → рівно один 201', async () => {
    const { slot } = await releasedSlot();
    const b = await registerStudent(app, 'Богдан');
    const c = await registerStudent(app, 'Віра');
    clock(kyiv(14, 20));

    const results = await Promise.all([book(b.cookie, slot.id), book(c.cookie, slot.id)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    const loser = results.find((res) => res.status === 409);
    expect(loser?.body.error.code).toBe('SLOT_ALREADY_BOOKED');
    expect(await liveOnSlot(slot.id)).toHaveLength(1);
  });

  it('US-2.6 (B1): слот, що завершився (15:05) → 409 SLOT_NOT_BOOKABLE, запису немає', async () => {
    const { slot } = await slotOfScenario();
    const b = await registerStudent(app, 'Богдан');
    clock(kyiv(15, 5));

    const res = await book(b.cookie, slot.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_NOT_BOOKABLE');
    expect(await prisma.booking.count({ where: { slotId: slot.id } })).toBe(0);
  });

  it('US-2.6 (B1): рівно в endsAt (15:00) → 409 SLOT_NOT_BOOKABLE', async () => {
    const { slot } = await slotOfScenario();
    const b = await registerStudent(app, 'Богдан');
    clock(kyiv(15));

    const res = await book(b.cookie, slot.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_NOT_BOOKABLE');
    expect(await prisma.booking.count({ where: { slotId: slot.id } })).toBe(0);
  });

  it('US-2.6 (B1): за мить до endsAt (14:59:59.999) → 201, дедлайн дорівнює endsAt', async () => {
    const { slot } = await slotOfScenario();
    const b = await registerStudent(app, 'Богдан');
    clock(kyiv(14, 59, 59_999));

    const res = await book(b.cookie, slot.id);

    expect(res.status).toBe(201);
    expect((res.body as BookingResponse).booking.deadline).toBe(iso(kyiv(15)));
    expect(await prisma.booking.count({ where: { slotId: slot.id } })).toBe(1);
  });
});

describe('US-3.2b-AC-01, SYS-AC-01: дедлайн бронювання (B2)', () => {
  useClock();

  it('US-3.2b-AC-01, SYS-AC-01: бронювання до початку слота (13:00) → дедлайн startsAt + 15 хв (14:15)', async () => {
    const { slot } = await slotOfScenario();
    const a = await registerStudent(app, 'Олена');
    clock(kyiv(13));

    const created = await book(a.cookie, slot.id);
    expect(created.status).toBe(201);
    const { booking } = created.body as BookingResponse;
    expect(booking.deadline).toBe(iso(kyiv(14, 15)));

    const details = await request(app).get(`/api/bookings/${booking.id}`).set('Cookie', a.cookie);
    expect(details.status).toBe(200);
    expect((details.body as BookingResponse).booking.deadline).toBe(iso(kyiv(14, 15)));
    expect((await stored(booking.id)).deadline.toISOString()).toBe(iso(kyiv(14, 15)));
  });

  it('US-3.2b-AC-01, SYS-AC-01: бронювання розпочатого слота о 14:50 (залишок 10 хв) → дедлайн endsAt (15:00)', async () => {
    const { slot } = await slotOfScenario();
    const b = await registerStudent(app, 'Богдан');
    clock(kyiv(14, 50));

    const res = await book(b.cookie, slot.id);

    expect(res.status).toBe(201);
    const { booking } = res.body as BookingResponse;
    expect(booking.deadline).toBe(iso(kyiv(15)));
    expect((await stored(booking.id)).deadline.toISOString()).toBe(iso(kyiv(15)));
  });
});

describe('US-2.4: доступність розпочатих і завершених слотів (B3)', () => {
  useClock();

  it('US-2.4-AC-01, US-2.4-AC-02: о 14:20 видно розпочатий вільний і майбутній слоти з releasedByAutoCancel: false; завершений і зайняті — ні', async () => {
    const room = await createRoom();
    const ended = await createSlot(room.id, kyiv(12));
    const startedFree = await createSlot(room.id, kyiv(14));
    // Розпочаті слоти з живими бронюваннями: `active` з дедлайном 14:25 (створено о 14:10) і `confirmed`.
    const startedActive = await createSlot(room.id, kyiv(14, 10));
    await createBookingRow('active', {
      slotId: startedActive.id,
      deadline: kyiv(14, 25),
      createdAt: kyiv(14, 10),
    });
    const startedConfirmed = await createSlot(room.id, kyiv(14, 5));
    await createBookingRow('confirmed', { slotId: startedConfirmed.id });
    const future = await createSlot(room.id, kyiv(16));
    const student = await registerStudent(app, 'Богдан');
    clock(kyiv(14, 20));

    const list = await availableSlots(student.cookie, room.id);

    expect(list.serverTime).toBe(iso(kyiv(14, 20)));
    expect(list.slots.map((s) => [s.id, s.releasedByAutoCancel])).toEqual([
      [startedFree.id, false],
      [future.id, false],
    ]);
    expect(list.slots.map((s) => s.id)).not.toContain(ended.id);
  });

  it('US-2.4-AC-03: о 14:20 у кімнаті лише завершений і зайнятий слоти → slots: []', async () => {
    const room = await createRoom();
    await createSlot(room.id, kyiv(12));
    const occupied = await createSlot(room.id, kyiv(14));
    await createBookingRow('confirmed', { slotId: occupied.id });
    const student = await registerStudent(app, 'Богдан');
    clock(kyiv(14, 20));

    const list = await availableSlots(student.cookie, room.id);

    expect(list.roomId).toBe(room.id);
    expect(list.date).toBe(DATE);
    expect(list.slots).toEqual([]);
  });
});

describe('SYS-AC-10, B4: повторне звільнення й повторне бронювання', () => {
  useClock();

  it('SYS-AC-10: нове бронювання Б теж автоскасувалось (14:36) → слот знову з releasedByAutoCancel: true; А бронює повторно (B4)', async () => {
    const { room, slot, a, aBookingId, b, bBooking } = await rebookedByB();
    expect(bBooking.deadline).toBe(iso(kyiv(14, 35)));

    clock(kyiv(14, 36));
    const list = await availableSlots(b.cookie, room.id);
    expect(list.slots.find((s) => s.id === slot.id)?.releasedByAutoCancel).toBe(true);
    expect((await stored(bBooking.id)).status).toBe('auto_cancelled');

    clock(kyiv(14, 40));
    const again = await book(a.cookie, slot.id);
    expect(again.status).toBe(201);
    const { booking } = again.body as BookingResponse;
    expect(booking.status).toBe('active');
    expect(booking.deadline).toBe(iso(kyiv(14, 55)));

    const aRows = await prisma.booking.findMany({
      where: { slotId: slot.id, userId: a.userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(aRows.map((row) => [row.id, row.status])).toEqual([
      [aBookingId, 'auto_cancelled'],
      [booking.id, 'active'],
    ]);
    expect(await liveOnSlot(slot.id)).toHaveLength(1);
  });
});

describe('B5: вікно підтвердження нового бронювання розпочатого слота', () => {
  useClock();

  it('B5, SYS-AC-03: інший студент о 14:30 сканує QR → confirmed; після дедлайну запис не автоскасовується', async () => {
    const { room, slot, b, bBooking } = await rebookedByB();
    const c = await registerStudent(app, 'Віра');

    clock(kyiv(14, 30));
    const res = await checkIn(c.cookie, room.qrToken);
    expect(res.status).toBe(200);
    const result = res.body as CheckInResult;
    expect(result.result).toBe('confirmed');
    expect(result.booking.id).toBe(bBooking.id);
    expect(result.booking.status).toBe('confirmed');

    clock(kyiv(14, 40));
    expect((await availableSlots(b.cookie, room.id)).slots.map((s) => s.id)).not.toContain(slot.id);
    const row = await stored(bBooking.id);
    expect(row.status).toBe('confirmed');
    expect(row.userId).toBe(b.userId);
    expect(row.cancelledAt).toBeNull();
  });

  it('B5, SYS-AC-02: скан після дедлайну нового бронювання (14:36) → 422 CHECK_IN_WINDOW_CLOSED, запис не відновлено', async () => {
    const { room, b, bBooking } = await rebookedByB();

    clock(kyiv(14, 36));
    const res = await checkIn(b.cookie, room.qrToken);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CHECK_IN_WINDOW_CLOSED');
    const row = await stored(bBooking.id);
    expect(row.status).toBe('auto_cancelled');
    expect(row.confirmedAt).toBeNull();
  });

  it('B5: нове бронювання розпочатого слота лежить у scope=past зі статусом active, а не в upcoming', async () => {
    const { b, bBooking } = await rebookedByB();

    const past = await request(app).get('/api/bookings').query({ scope: 'past' }).set('Cookie', b.cookie);
    expect(past.status).toBe(200);
    const pastItem = (past.body as BookingListResponse).bookings.find((item) => item.id === bBooking.id);
    expect(pastItem?.status).toBe('active');

    const upcoming = await request(app)
      .get('/api/bookings')
      .query({ scope: 'upcoming' })
      .set('Cookie', b.cookie);
    expect(upcoming.status).toBe(200);
    expect((upcoming.body as BookingListResponse).bookings.map((item) => item.id)).not.toContain(bBooking.id);
  });
});

describe('SYS-AC-02: ліниве автоскасування перед списком доступності', () => {
  useClock();

  it('SYS-AC-02: прострочене active ще не скасоване до запиту, GET available-slots скасовує його й повертає слот звільненим', async () => {
    const { room, slot } = await slotOfScenario();
    const a = await registerStudent(app, 'Олена');
    clock(kyiv(13));
    const created = await book(a.cookie, slot.id);
    expect(created.status).toBe(201);
    const aBookingId = (created.body as BookingResponse).booking.id;

    clock(kyiv(14, 16));
    expect((await stored(aBookingId)).status).toBe('active');

    const list = await availableSlots(a.cookie, room.id);

    expect(list.slots.find((s) => s.id === slot.id)?.releasedByAutoCancel).toBe(true);
    const row = await stored(aBookingId);
    expect(row.status).toBe('auto_cancelled');
    expect(row.cancelledAt?.toISOString()).toBe(iso(kyiv(14, 16)));
  });
});
