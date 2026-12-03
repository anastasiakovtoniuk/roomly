import type { ErrorCode } from '@roomly/shared';
import { ApiError, NetworkError } from './http';

const ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: 'Перевір введені дані та спробуй ще раз.',
  UNAUTHENTICATED: 'Увійди в акаунт, щоб продовжити.',
  INVALID_CREDENTIALS: 'Неправильна пошта або пароль.',
  FORBIDDEN: 'У цього акаунта немає доступу до цієї дії.',
  ROOM_NOT_FOUND: 'Кімнату не знайдено. Онови список кімнат.',
  SLOT_NOT_FOUND: 'Слот не знайдено. Онови список доступного часу.',
  BOOKING_NOT_FOUND: 'Бронювання не знайдено або воно недоступне цьому акаунту.',
  ENDPOINT_NOT_FOUND: 'Сторінка або дія недоступна.',
  EMAIL_ALREADY_REGISTERED: 'Ця пошта вже зареєстрована. Спробуй увійти.',
  SLOT_ALREADY_BOOKED: 'Слот щойно зайняли. Обери інший час.',
  // Розпочатий незавершений слот бронюється (code_freeze.md, B1): код лишився лише для завершеного.
  SLOT_NOT_BOOKABLE: 'Цей слот уже завершився. Обери інший час.',
  SLOT_OVERLAP: 'Цей час перетинається з іншим слотом.',
  BOOKING_STATUS_CONFLICT: 'Стан бронювання змінився. Онови його перед наступною дією.',
  // Тексти підтвердження робочі (Q13, Q15); спільні для студента (#43) й адміністратора (#46).
  QR_UNKNOWN: 'QR-код не розпізнано: він не належить жодній кімнаті.',
  NO_CURRENT_BOOKING: 'У цій кімнаті зараз немає бронювання, яке можна підтвердити.',
  CHECK_IN_WINDOW_CLOSED: 'Час підтвердження присутності минув, бронювання автоскасоване.',
  CHECK_IN_TOO_EARLY: 'Бронювання ще не почалося, підтвердити присутність поки не можна.',
  INTERNAL_ERROR: 'Не вдалося виконати дію. Спробуй пізніше.',
};

export function getErrorMessageByCode(code: ErrorCode): string {
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.INTERNAL_ERROR;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof NetworkError) {
    // Втрата відповіді не доводить, що запису немає (Q11).
    return 'Немає відповіді від сервера. Перевір з’єднання. Якщо ти виконував дію, перевір її результат перед повтором.';
  }
  if (error instanceof ApiError) {
    return ERROR_MESSAGES[error.code] ?? ERROR_MESSAGES.INTERNAL_ERROR;
  }
  return ERROR_MESSAGES.INTERNAL_ERROR;
}
