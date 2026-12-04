import type { AvailableSlot } from '@roomly/shared';

// Відображення вільного слота в каталозі (US-2.4, US-2.6; code_freeze.md, рішення B1–B3).
// Чи бронюється слот і який буде дедлайн, вирішує лише сервер: тут тільки підписи.

type SlotTiming = Pick<AvailableSlot, 'startsAt' | 'releasedByAutoCancel'>;

export interface SlotView {
  // Слот уже почався, але ще не завершився: завершених сервер не повертає (B3).
  started: boolean;
  // На слоті було автоскасування й немає живого бронювання (B3).
  released: boolean;
}

// serverTime — з відповіді available-slots, а не клієнтський годинник (AGENTS.md §7).
// Некоректна дата дає «не почався»: сервер усе одно вирішить, чи можна бронювати.
export function slotView(slot: SlotTiming, serverTime: string): SlotView {
  return {
    started: Date.parse(slot.startsAt) <= Date.parse(serverTime),
    released: slot.releasedByAutoCancel === true,
  };
}

export const SLOT_STARTED_LABEL = 'Триває';
export const SLOT_RELEASED_LABEL = 'Щойно звільнився';
export const SLOT_RELEASED_DESCRIPTION = 'Попереднє бронювання автоскасоване: слот знову вільний.';
// Точного залишку не обіцяємо: дедлайн нового бронювання показують деталі за даними сервера (B2).
export const SLOT_STARTED_HINT =
  'Слот уже триває: після бронювання підтвердь присутність до часу, який покаже бронювання.';
