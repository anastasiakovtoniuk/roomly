import { ADMIN_CANCELLABLE_STATUSES, type CheckInResult, type UserRole } from '@roomly/shared';
import { getErrorMessage } from '../api/errorMessages';
import { ApiError, NetworkError } from '../api/http';
import { bookingStatusLabel } from './bookingView';

// Чиста логіка списку бронювань адміністратора (US-A.5, US-A.6, US-A.7). Чи можна виконати дію,
// остаточно вирішує сервер: клієнт лише пропонує її для відповідного статусу.

export function canConfirmManually(status: string): boolean {
  return status === 'active';
}

// US-A.6: перелік береться з shared/ (рішення Code Freeze #107, A2), а не копіюється тут.
export function canCancelByAdmin(status: string): boolean {
  return (ADMIN_CANCELLABLE_STATUSES as readonly string[]).includes(status);
}

const CONFIRMED_BY_LABELS: Readonly<Record<UserRole, string>> = {
  student: 'за QR',
  admin: 'вручну',
};

export function confirmedByLabel(confirmedBy: string | null): string | null {
  if (confirmedBy === 'student' || confirmedBy === 'admin') return CONFIRMED_BY_LABELS[confirmedBy];
  return null;
}

export type AdminActionOutcome = {
  tone: 'ok' | 'error';
  message: string;
  // Статус міг змінитися на сервері (автоскасування, конкурентна дія, втрачена відповідь):
  // список треба перечитати, а не вгадувати стан на клієнті.
  refresh: boolean;
};

// Обидва результати успішні (BR-10, Q06).
export function manualConfirmSuccess(response: CheckInResult): AdminActionOutcome {
  return response.result === 'already_confirmed'
    ? { tone: 'ok', message: 'Бронювання вже було підтверджене, нічого не змінилося.', refresh: true }
    : { tone: 'ok', message: 'Присутність підтверджено вручну.', refresh: true };
}

// Текст — за кодом помилки (error_format.md §1). Після мережевої помилки результат невідомий (Q11),
// тому список перечитується, а не показується «не збережено».
export function manualConfirmFailure(error: unknown): AdminActionOutcome {
  const refresh =
    error instanceof NetworkError ||
    (error instanceof ApiError &&
      (error.code === 'CHECK_IN_WINDOW_CLOSED' ||
        error.code === 'BOOKING_STATUS_CONFLICT' ||
        error.code === 'BOOKING_NOT_FOUND'));
  return { tone: 'error', message: getErrorMessage(error), refresh };
}

// US-A.6: статус після успіху показує перечитаний список, а не припущення клієнта.
export function adminCancelSuccess(): AdminActionOutcome {
  return {
    tone: 'ok',
    message: 'Бронювання скасовано. Студент бачить статус «Скасовано адміністратором».',
    refresh: true,
  };
}

// BOOKING_STATUS_CONFLICT несе details.currentStatus (api_spec.md §9): показуємо, на що змінився
// статус. Мережева помилка — результат невідомий (Q11), тому список перечитується.
export function adminCancelFailure(error: unknown): AdminActionOutcome {
  if (error instanceof ApiError && error.code === 'BOOKING_STATUS_CONFLICT') {
    const current = error.details?.currentStatus;
    return {
      tone: 'error',
      message:
        typeof current === 'string'
          ? `Статус уже змінився: «${bookingStatusLabel(current)}». Скасування не виконано.`
          : getErrorMessage(error),
      refresh: true,
    };
  }
  const refresh =
    error instanceof NetworkError || (error instanceof ApiError && error.code === 'BOOKING_NOT_FOUND');
  return { tone: 'error', message: getErrorMessage(error), refresh };
}
