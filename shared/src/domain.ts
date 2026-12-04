// Значення й константи з docs/architecture/contracts/data_model.md §2 та api_spec.md §11.

export const BOOKING_STATUSES = [
  'active',
  'confirmed',
  'cancelled_by_student',
  'cancelled_by_admin',
  'auto_cancelled',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

// US-A.6, рішення Code Freeze #107 (A1–A2): адміністратор переводить у `cancelled_by_admin` лише
// `active` (будь-яке, зокрема те, що триває); `confirmed` не скасовується (BR-9). Умова оновлення
// на сервері береться лише звідси (api_spec.md §9).
export const ADMIN_CANCEL_STATUS = 'cancelled_by_admin' satisfies BookingStatus;
export const ADMIN_CANCELLABLE_STATUSES = ['active'] as const satisfies readonly BookingStatus[];

// Статуси, що утримують слот (BR-1); та сама умова — у частковому індексі схеми Prisma.
export const LIVE_BOOKING_STATUSES = ['active', 'confirmed'] as const satisfies readonly BookingStatus[];

export const USER_ROLES = ['student', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CHECK_IN_RESULTS = ['confirmed', 'already_confirmed'] as const;
export type CheckInResultKind = (typeof CHECK_IN_RESULTS)[number];

export const BOOKING_SCOPES = ['upcoming', 'past'] as const;
export type BookingScope = (typeof BOOKING_SCOPES)[number];

// [Гіпотеза] H01: 15 хв; єдина константа для всіх кімнат — рішення команди.
export const GRACE_PERIOD_MINUTES = 15;

// TA-14; відкрите питання Q08.
export const PASSWORD_MIN_LENGTH = 8;

export const SESSION_COOKIE_NAME = 'roomly_session';
