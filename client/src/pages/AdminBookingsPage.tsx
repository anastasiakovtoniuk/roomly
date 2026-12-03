import { useEffect, useRef, useState } from 'react';
import type { AdminBooking } from '@roomly/shared';
import { cancelBooking, confirmBooking, listAdminBookings } from '../api/adminBookings';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { Loader } from '../components/Loader';
import {
  adminCancelFailure,
  adminCancelSuccess,
  canCancelByAdmin,
  canConfirmManually,
  confirmedByLabel,
  manualConfirmFailure,
  manualConfirmSuccess,
  type AdminActionOutcome,
} from '../lib/adminBookings';
import { bookingStatusLabel, bookingStatusTone } from '../lib/bookingView';
import { formatDate, formatTime } from '../lib/dateTime';
import { useFocusRequest } from '../lib/useFocusRequest';
import bookingStyles from './Bookings.module.css';
import styles from './AdminBookingsPage.module.css';

type ListState =
  { kind: 'loading' } | { kind: 'ready'; bookings: AdminBooking[] } | { kind: 'error'; error: unknown };

type AdminAction = 'confirm' | 'cancel';

// /admin/bookings: усі бронювання зі статусами (US-A.5), ручне підтвердження (US-A.7) і скасування
// адміністратором (US-A.6). Чи можна виконати дію, вирішує сервер; після відповіді список
// перечитується з сервера.
export function AdminBookingsPage() {
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState<{ bookingId: string; action: AdminAction } | null>(null);
  // Скасування незворотне: спершу питаємо підтвердження (двокроковий патерн, як у деталях бронювання).
  const [askCancelId, setAskCancelId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ bookingId: string; result: AdminActionOutcome } | null>(null);
  // Синхронний замок: поки триває одна дія, друга (або повторна) не надсилається.
  const actionLock = useRef(false);
  const pageVersion = useRef(0);
  const requestFocus = useFocusRequest();

  useEffect(() => {
    return () => {
      pageVersion.current += 1;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void listAdminBookings(controller.signal).then(
      ({ bookings }) => {
        if (!controller.signal.aborted) setList({ kind: 'ready', bookings });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setList({ kind: 'error', error });
      },
    );
    return () => controller.abort();
  }, [version]);

  // Попередній список лишається на екрані під час оновлення, щоб картки не стрибали.
  function refresh() {
    setVersion((value) => value + 1);
  }

  async function runAction(
    booking: AdminBooking,
    action: AdminAction,
    request: () => Promise<AdminActionOutcome>,
  ) {
    if (actionLock.current) return;
    actionLock.current = true;
    const page = pageVersion.current;
    setPending({ bookingId: booking.id, action });
    setOutcome(null);
    let result: AdminActionOutcome;
    try {
      result = await request();
    } finally {
      actionLock.current = false;
    }
    if (page !== pageVersion.current) return;
    setPending(null);
    setAskCancelId(null);
    setOutcome({ bookingId: booking.id, result });
    requestFocus(() => document.getElementById(outcomeId(booking.id)));
    if (result.refresh) refresh();
  }

  function handleConfirm(booking: AdminBooking) {
    if (!canConfirmManually(booking.status)) return;
    void runAction(booking, 'confirm', () =>
      confirmBooking(booking.id).then(manualConfirmSuccess, manualConfirmFailure),
    );
  }

  function handleCancel(booking: AdminBooking) {
    if (!canCancelByAdmin(booking.status)) return;
    void runAction(booking, 'cancel', () =>
      cancelBooking(booking.id).then(adminCancelSuccess, adminCancelFailure),
    );
  }

  function askCancel(booking: AdminBooking) {
    setOutcome(null);
    setAskCancelId(booking.id);
    requestFocus(() => document.getElementById(cancelConfirmId(booking.id)));
  }

  return (
    <div className={styles.page}>
      <header className={bookingStyles.heading}>
        <p className={bookingStyles.eyebrow}>Адміністрування</p>
        <h1>Усі бронювання</h1>
        <p className={bookingStyles.intro}>
          Бронювання всіх студентів, нові зверху. Активне бронювання можна підтвердити вручну до дедлайну або
          скасувати.
        </p>
      </header>

      {list.kind === 'loading' && <Loader label="Завантажуємо бронювання…" />}
      {list.kind === 'error' && (
        <ErrorMessage
          error={list.error}
          onRetry={() => {
            setList({ kind: 'loading' });
            refresh();
          }}
        />
      )}
      {list.kind === 'ready' && list.bookings.length === 0 && (
        <EmptyState title="Бронювань поки немає" description="Тут з'являться бронювання студентів." />
      )}
      {list.kind === 'ready' && list.bookings.length > 0 && (
        <ul className={bookingStyles.list}>
          {list.bookings.map((booking) => {
            const byLabel = booking.status === 'confirmed' ? confirmedByLabel(booking.confirmedBy) : null;
            const bookingOutcome = outcome?.bookingId === booking.id ? outcome.result : null;
            const busy = pending !== null;
            const asking = askCancelId === booking.id && canCancelByAdmin(booking.status);
            return (
              <li key={booking.id} className={bookingStyles.card}>
                <div className={bookingStyles.cardHead}>
                  <h2 className={styles.room}>{booking.room.name}</h2>
                  <span
                    className={`${bookingStyles.status} ${bookingStyles[bookingStatusTone(booking.status)]}`}
                  >
                    {bookingStatusLabel(booking.status)}
                    {byLabel && ` · ${byLabel}`}
                  </span>
                </div>
                <p className={bookingStyles.meta}>
                  {booking.room.building} · поверх {booking.room.floor}
                </p>
                <p className={bookingStyles.when}>
                  <time dateTime={booking.slot.startsAt}>{formatDate(booking.slot.startsAt)}</time>,{' '}
                  <time dateTime={booking.slot.startsAt}>{formatTime(booking.slot.startsAt)}</time>–
                  <time dateTime={booking.slot.endsAt}>{formatTime(booking.slot.endsAt)}</time>
                </p>
                <p className={styles.student}>
                  <span>{booking.student.name}</span>
                  <span className={styles.email}>{booking.student.email}</span>
                </p>

                {bookingOutcome && (
                  <p
                    id={outcomeId(booking.id)}
                    tabIndex={-1}
                    className={bookingOutcome.tone === 'ok' ? styles.ok : styles.error}
                    role={bookingOutcome.tone === 'ok' ? 'status' : 'alert'}
                  >
                    {bookingOutcome.message}
                  </p>
                )}

                {!asking && (canConfirmManually(booking.status) || canCancelByAdmin(booking.status)) && (
                  <div className={styles.cardActions}>
                    {canConfirmManually(booking.status) && (
                      <button
                        type="button"
                        className={styles.confirm}
                        disabled={busy}
                        onClick={() => handleConfirm(booking)}
                      >
                        {pending?.bookingId === booking.id && pending.action === 'confirm'
                          ? 'Підтверджуємо…'
                          : 'Підтвердити вручну'}
                      </button>
                    )}
                    {canCancelByAdmin(booking.status) && (
                      <button
                        type="button"
                        className={bookingStyles.dangerOutline}
                        disabled={busy}
                        onClick={() => askCancel(booking)}
                      >
                        Скасувати бронювання
                      </button>
                    )}
                  </div>
                )}

                {asking && (
                  <div
                    className={`${bookingStyles.confirmBox} ${styles.cancelBox}`}
                    role="group"
                    aria-label="Підтвердження скасування"
                  >
                    <p>
                      Скасувати бронювання студента {booking.student.name}? Студент побачить статус «Скасовано
                      адміністратором». Дію не можна відмінити.
                    </p>
                    <div className={bookingStyles.actions}>
                      <button
                        id={cancelConfirmId(booking.id)}
                        type="button"
                        className={bookingStyles.danger}
                        disabled={busy}
                        onClick={() => handleCancel(booking)}
                      >
                        {pending?.bookingId === booking.id && pending.action === 'cancel'
                          ? 'Скасовуємо…'
                          : 'Так, скасувати'}
                      </button>
                      <button
                        type="button"
                        className={bookingStyles.secondary}
                        disabled={busy}
                        onClick={() => setAskCancelId(null)}
                      >
                        Залишити
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function outcomeId(bookingId: string): string {
  return `admin-booking-outcome-${bookingId}`;
}

function cancelConfirmId(bookingId: string): string {
  return `admin-booking-cancel-${bookingId}`;
}
