import { describe, expect, it } from 'vitest';
import { slotView } from './slotView';

// Підписи слота в каталозі (US-2.4, US-2.6; code_freeze.md B1–B3). Межу рівно в startsAt тести
// не фіксують окремим правилом: «Триває» — коли serverTime не раніше за початок.

const SERVER_TIME = '2026-11-03T12:30:00.000Z';

describe('slotView', () => {
  it('US-2.4-AC-02: майбутній слот без позначки — звичайний', () => {
    expect(
      slotView({ startsAt: '2026-11-03T13:00:00.000Z', releasedByAutoCancel: false }, SERVER_TIME),
    ).toEqual({ started: false, released: false });
  });

  it('US-2.6: слот, що почався до serverTime, позначено як «триває»', () => {
    expect(
      slotView({ startsAt: '2026-11-03T12:00:00.000Z', releasedByAutoCancel: false }, SERVER_TIME),
    ).toEqual({ started: true, released: false });
  });

  it('US-2.6-AC-01: releasedByAutoCancel дає позначку «щойно звільнився» незалежно від початку', () => {
    expect(
      slotView({ startsAt: '2026-11-03T12:00:00.000Z', releasedByAutoCancel: true }, SERVER_TIME),
    ).toEqual({ started: true, released: true });
    expect(
      slotView({ startsAt: '2026-11-03T13:00:00.000Z', releasedByAutoCancel: true }, SERVER_TIME),
    ).toEqual({ started: false, released: true });
  });

  it('US-2.6: «триває» рахується від serverTime, а не від годинника клієнта', () => {
    const slot = { startsAt: '2026-11-03T12:00:00.000Z', releasedByAutoCancel: false };
    // Клієнтський годинник не бере участі: той самий слот за іншим serverTime — інший стан.
    expect(slotView(slot, '2026-11-03T11:59:00.000Z').started).toBe(false);
    expect(slotView(slot, '2026-11-03T12:01:00.000Z').started).toBe(true);
  });
});
