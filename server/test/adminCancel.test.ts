import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_CANCEL_STATUS,
  ADMIN_CANCELLABLE_STATUSES,
  BOOKING_STATUSES,
  type AdminBookingResponse,
  type BookingListResponse,
  type BookingResponse,
  type BookingStatus,
  type ErrorBody,
} from '@roomly/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { setClock } from '../src/lib/clock';
import { adminSession, registerStudent } from './helpers/auth';
import { createBookingRow, createRoom, createSlot } from './helpers/factories';
import { at, useClock } from './helpers/time';

// Тести реалізації #110: POST /api/admin/bookings/:bookingId/cancel (api_spec.md §9, рішення Code Freeze
// #107, A1–A3) і узгодженість інших гілок статусів. AC-тести з вимог — окремо в #114.

const app = createApp();

// Слот о 10:00 за Києвом; дедлайн — початок + grace period (15 хв, H01) за createBookingRow.
const SLOT_START = '2026-11-03T08:00:00.000Z';
const BEFORE_START = at(SLOT_START, -60);
const IN_GRACE = at(SLOT_START, 5);

const MISSING_BOOKING_ID = '00000000-0000-4000-8000-000000000000';

function errorBody(res: request.Response) {
  return (res.body as ErrorBody).error;
}

// Тіло порожнє, але JSON: requireJson інакше відповів би VALIDATION_ERROR раніше за перевірку ролі.
function adminCancel(cookie: string | null, bookingId: string) {
  const req = request(app).post(`/api/admin/bookings/${bookingId}/cancel`);
  if (cookie) req.set('Cookie', cookie);
  return req.send({});
}

// Бронювання на власному слоті власної кімнати, щоб тести не залежали від чужих записів спільної БД.
async function bookingWith(status: BookingStatus, userId?: string) {
  const room = await createRoom();
  const slot = await createSlot(room.id, SLOT_START);
  const booking = await createBookingRow(status, { slotId: slot.id, ...(userId ? { userId } : {}) });
  return { room, slot, booking };
}

async function statusInDb(bookingId: string) {
  return prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { status: true, cancelledAt: true },
  });
}

describe('POST /api/admin/bookings/:bookingId/cancel', () => {
  useClock(BEFORE_START);

  it('US-A.6 (реалізація): 200, статус cancelled_by_admin і cancelledAt у БД', async () => {
    const { cookie } = await adminSession(app);
    const student = await registerStudent(app);
    const { booking } = await bookingWith('active', student.userId);

    const res = await adminCancel(cookie, booking.id);

    expect(res.status).toBe(200);
    const body = res.body as AdminBookingResponse;
    expect(body.serverTime).toBe(BEFORE_START.toISOString());
    expect(body.booking).toMatchObject({
      id: booking.id,
      status: 'cancelled_by_admin',
      cancelledAt: BEFORE_START.toISOString(),
      student: { id: student.userId, name: 'Олена' },
    });
    expect(Object.keys(body.booking.student).sort()).toEqual(['email', 'id', 'name']);
    expect(await statusInDb(booking.id)).toEqual({ status: 'cancelled_by_admin', cancelledAt: BEFORE_START });
  });

  it('US-A.6 (реалізація): confirmed → 409 BOOKING_STATUS_CONFLICT, статус не змінено', async () => {
    const { cookie } = await adminSession(app);
    const { booking } = await bookingWith('confirmed');

    const res = await adminCancel(cookie, booking.id);

    expect(res.status).toBe(409);
    expect(errorBody(res)).toMatchObject({
      code: 'BOOKING_STATUS_CONFLICT',
      details: { currentStatus: 'confirmed' },
    });
    expect(await statusInDb(booking.id)).toEqual({ status: 'confirmed', cancelledAt: null });
  });

  it('US-A.6 (реалізація): cancelled_by_student, auto_cancelled і вже cancelled_by_admin → 409 з currentStatus', async () => {
    const { cookie } = await adminSession(app);
    for (const status of ['cancelled_by_student', 'auto_cancelled', 'cancelled_by_admin'] as const) {
      const { booking } = await bookingWith(status);
      const before = await statusInDb(booking.id);

      const res = await adminCancel(cookie, booking.id);

      expect(res.status, status).toBe(409);
      expect(errorBody(res), status).toMatchObject({
        code: 'BOOKING_STATUS_CONFLICT',
        details: { currentStatus: status },
      });
      expect(await statusInDb(booking.id), status).toEqual(before);
    }

    // Повторне скасування того самого запису через API: перше виграє, друге — конфлікт.
    const { booking } = await bookingWith('active');
    expect((await adminCancel(cookie, booking.id)).status).toBe(200);
    const repeat = await adminCancel(cookie, booking.id);
    expect(repeat.status).toBe(409);
    expect(errorBody(repeat).details).toEqual({ currentStatus: 'cancelled_by_admin' });
  });

  it('US-A.6 (реалізація): невідомий id → 404 BOOKING_NOT_FOUND, не UUID → 400 VALIDATION_ERROR', async () => {
    const { cookie } = await adminSession(app);

    const missing = await adminCancel(cookie, MISSING_BOOKING_ID);
    expect(missing.status).toBe(404);
    expect(errorBody(missing).code).toBe('BOOKING_NOT_FOUND');

    const invalid = await adminCancel(cookie, 'not-a-uuid');
    expect(invalid.status).toBe(400);
    expect(errorBody(invalid)).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fields: [expect.objectContaining({ path: 'params.bookingId' })] },
    });
  });

  it('US-A.6 (реалізація): студент → 403, гість → 401, запис active', async () => {
    const owner = await registerStudent(app);
    const { booking } = await bookingWith('active', owner.userId);

    const asOwner = await adminCancel(owner.cookie, booking.id);
    expect(asOwner.status).toBe(403);
    expect(errorBody(asOwner).code).toBe('FORBIDDEN');

    const asGuest = await adminCancel(null, booking.id);
    expect(asGuest.status).toBe(401);
    expect(errorBody(asGuest).code).toBe('UNAUTHENTICATED');

    expect(await statusInDb(booking.id)).toEqual({ status: 'active', cancelledAt: null });
  });

  it('US-A.6 (реалізація): після скасування QR кімнати → NO_CURRENT_BOOKING, ручне підтвердження → BOOKING_STATUS_CONFLICT', async () => {
    // Бронювання, що вже триває: адміністратор скасовує будь-яке active (A2), зокрема в grace period.
    setClock(() => IN_GRACE);
    const admin = await adminSession(app);
    const scanner = await registerStudent(app, 'Сканер');
    const { room, booking } = await bookingWith('active');
    expect((await adminCancel(admin.cookie, booking.id)).status).toBe(200);

    const scan = await request(app)
      .post('/api/check-ins')
      .set('Cookie', scanner.cookie)
      .send({ qrToken: room.qrToken });
    expect(scan.status).toBe(422);
    expect(errorBody(scan).code).toBe('NO_CURRENT_BOOKING');

    const confirm = await request(app)
      .post(`/api/admin/bookings/${booking.id}/confirm`)
      .set('Cookie', admin.cookie)
      .send({});
    expect(confirm.status).toBe(409);
    expect(errorBody(confirm)).toMatchObject({
      code: 'BOOKING_STATUS_CONFLICT',
      details: { currentStatus: 'cancelled_by_admin' },
    });

    expect(await statusInDb(booking.id)).toEqual({ status: 'cancelled_by_admin', cancelledAt: IN_GRACE });
  });

  it('US-A.6 (реалізація): студентські GET і scope=past показують статус cancelled_by_admin', async () => {
    const { cookie } = await adminSession(app);
    const student = await registerStudent(app);
    const { booking } = await bookingWith('active', student.userId);
    expect((await adminCancel(cookie, booking.id)).status).toBe(200);

    const past = await request(app).get('/api/bookings?scope=past').set('Cookie', student.cookie);
    expect(past.status).toBe(200);
    expect((past.body as BookingListResponse).bookings).toEqual([
      expect.objectContaining({ id: booking.id, status: 'cancelled_by_admin' }),
    ]);

    const upcoming = await request(app).get('/api/bookings?scope=upcoming').set('Cookie', student.cookie);
    expect(upcoming.status).toBe(200);
    expect((upcoming.body as BookingListResponse).bookings).toEqual([]);

    const details = await request(app).get(`/api/bookings/${booking.id}`).set('Cookie', student.cookie);
    expect(details.status).toBe(200);
    expect((details.body as BookingResponse).booking).toMatchObject({
      id: booking.id,
      status: 'cancelled_by_admin',
      cancelledAt: BEFORE_START.toISOString(),
    });
    // Студентська відповідь, як і раніше, без даних власника (BR-8).
    expect(details.body).not.toHaveProperty('booking.student');

    // Студент не може скасувати скасований адміністратором запис (FB-1).
    const studentCancel = await request(app)
      .post(`/api/bookings/${booking.id}/cancel`)
      .set('Cookie', student.cookie)
      .send({});
    expect(studentCancel.status).toBe(409);
    expect(errorBody(studentCancel).details).toEqual({ currentStatus: 'cancelled_by_admin' });
  });
});

// Пункт issue «схема Zod shared приймає новий статус» замінено перевіркою констант: схеми зі статусом
// бронювання в shared/src/schemas.ts немає, а нових схем у Code Freeze не додаємо (рішення в PR #110).
describe('shared: константи адмін-скасування', () => {
  it('US-A.6 (реалізація): cancelled_by_admin серед статусів, скасовується лише active', () => {
    expect(BOOKING_STATUSES).toContain('cancelled_by_admin');
    expect(ADMIN_CANCEL_STATUS).toBe('cancelled_by_admin');
    expect([...ADMIN_CANCELLABLE_STATUSES]).toEqual(['active']);
  });
});
