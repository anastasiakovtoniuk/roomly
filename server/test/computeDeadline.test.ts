import { describe, expect, it } from 'vitest';
import { computeDeadline } from '../src/modules/bookings/bookings.service';
import { at } from './helpers/time';

// Рішення Code Freeze B2 (#107): дедлайн бронювання до початку слота — `startsAt + 15 хв` (H01);
// після початку — `min(момент бронювання + 15 хв, endsAt)`, мінімального залишку немає.
// Слот 10:00–11:00 за Києвом. Момент рівно на початку слота тут не фіксується (code_freeze.md §6).
const slot = {
  startsAt: new Date('2026-11-03T08:00:00.000Z'),
  endsAt: new Date('2026-11-03T09:00:00.000Z'),
};

describe('computeDeadline (B2)', () => {
  it('US-3.2b-AC-01, SYS-AC-01: бронювання до початку слота — дедлайн = початок + 15 хв', () => {
    expect(computeDeadline(slot, at(slot.startsAt, -180)).toISOString()).toBe('2026-11-03T08:15:00.000Z');
    expect(computeDeadline(slot, at(slot.startsAt, -1)).toISOString()).toBe('2026-11-03T08:15:00.000Z');
  });

  it('US-2.6 (B2): бронювання після початку з великим залишком — дедлайн = момент бронювання + 15 хв', () => {
    expect(computeDeadline(slot, at(slot.startsAt, 30)).toISOString()).toBe('2026-11-03T08:45:00.000Z');
  });

  it('US-2.6 (B2): залишок слота менший за 15 хв — дедлайн = endsAt', () => {
    expect(computeDeadline(slot, at(slot.startsAt, 50)).toISOString()).toBe('2026-11-03T09:00:00.000Z');
    expect(computeDeadline(slot, at(slot.startsAt, 59)).toISOString()).toBe('2026-11-03T09:00:00.000Z');
  });

  it('US-2.6 (B2): рівно за 15 хв до кінця — дедлайн = endsAt, обидві частини min збігаються', () => {
    expect(computeDeadline(slot, at(slot.startsAt, 45)).toISOString()).toBe('2026-11-03T09:00:00.000Z');
  });
});
