// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminBooking, AdminBookingListResponse, BookingStatus } from '@roomly/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminBookingsPage } from './AdminBookingsPage';

// Скасування адміністратором на /admin/bookings (US-A.6, #112). Мокається лише fetch: стан після дії
// береться з перечитаного списку, а не з припущення клієнта. Вигляд і 375 px — ручна перевірка.

const fetchMock = vi.fn<typeof fetch>();
const SERVER_TIME = '2099-11-03T12:05:00.000Z';

function adminBooking(id: string, status: BookingStatus, name: string): AdminBooking {
  return {
    id,
    status,
    room: { id: `room-${id}`, name: `Кімната ${id}`, building: 'Корпус 1', floor: 2 },
    slot: { id: `slot-${id}`, startsAt: '2099-11-03T12:00:00.000Z', endsAt: '2099-11-03T13:00:00.000Z' },
    deadline: '2099-11-03T12:15:00.000Z',
    createdAt: '2099-11-01T09:30:00.000Z',
    confirmedAt: status === 'confirmed' ? '2099-11-03T12:03:00.000Z' : null,
    confirmedBy: status === 'confirmed' ? 'student' : null,
    cancelledAt: status === 'cancelled_by_admin' ? SERVER_TIME : null,
    student: { id: `student-${id}`, name, email: `${id}@example.com` },
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function list(...bookings: AdminBooking[]): Response {
  const body: AdminBookingListResponse = { bookings, serverTime: SERVER_TIME };
  return json(body);
}

function requests(method: string, suffix: string) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => String(url).endsWith(suffix) && (init?.method ?? 'GET') === method,
  );
}

function card(roomName: string): HTMLElement {
  return screen.getByRole('heading', { name: roomName }).closest('li') as HTMLElement;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Скасування бронювання адміністратором', () => {
  it('US-A.6-AC-01: кнопка скасування лише для active; підтвердження перед запитом; після успіху список оновлено', async () => {
    const active = adminBooking('a', 'active', 'Олена');
    const confirmed = adminBooking('c', 'confirmed', 'Ігор');
    let listCalls = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/cancel') && init?.method === 'POST') {
        return json({ booking: { ...active, status: 'cancelled_by_admin' }, serverTime: SERVER_TIME });
      }
      listCalls += 1;
      return listCalls === 1
        ? list(active, confirmed)
        : list(adminBooking('a', 'cancelled_by_admin', 'Олена'), confirmed);
    });

    render(<AdminBookingsPage />);
    await screen.findByRole('heading', { name: 'Кімната a' });

    expect(within(card('Кімната c')).queryByRole('button', { name: 'Скасувати бронювання' })).toBeNull();
    fireEvent.click(within(card('Кімната a')).getByRole('button', { name: 'Скасувати бронювання' }));

    // Перший клік лише відкриває підтвердження: запиту ще немає.
    const ask = within(card('Кімната a')).getByRole('group', { name: 'Підтвердження скасування' });
    expect(requests('POST', '/cancel')).toHaveLength(0);

    fireEvent.click(within(ask).getByRole('button', { name: 'Так, скасувати' }));

    await waitFor(() =>
      expect(within(card('Кімната a')).getByText('Скасовано адміністратором')).toBeTruthy(),
    );
    expect(requests('POST', '/admin/bookings/a/cancel')).toHaveLength(1);
    expect(requests('POST', '/admin/bookings/a/cancel')[0]?.[1]?.body).toBeUndefined();
    expect(requests('GET', '/admin/bookings')).toHaveLength(2);
    expect(within(card('Кімната a')).getByRole('status').textContent).toContain('Бронювання скасовано');
    expect(within(card('Кімната a')).queryByRole('button', { name: 'Скасувати бронювання' })).toBeNull();
  });

  it('US-A.6-AC-01: повторне натискання під час запиту не надсилає другий', async () => {
    const active = adminBooking('a', 'active', 'Олена');
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation((url, init) => {
      if (String(url).endsWith('/cancel') && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      }
      return Promise.resolve(list(active));
    });

    render(<AdminBookingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Скасувати бронювання' }));
    const confirm = screen.getByRole('button', { name: 'Так, скасувати' });

    // Два кліки до наступного render: кнопка ще не disabled, захищає лише синхронний замок.
    act(() => {
      confirm.click();
      confirm.click();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Скасовуємо…' }));

    expect(requests('POST', '/cancel')).toHaveLength(1);
    expect((screen.getByRole('button', { name: 'Скасовуємо…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Залишити' }) as HTMLButtonElement).disabled).toBe(true);

    release(json({ booking: { ...active, status: 'cancelled_by_admin' }, serverTime: SERVER_TIME }));
    await screen.findByRole('status');
    expect(requests('POST', '/cancel')).toHaveLength(1);
  });

  it('US-A.6-AC-01: BOOKING_STATUS_CONFLICT → список перечитується й показано поточний статус', async () => {
    let listCalls = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/cancel') && init?.method === 'POST') {
        return json(
          {
            error: {
              code: 'BOOKING_STATUS_CONFLICT',
              message: 'текст сервера',
              details: { currentStatus: 'confirmed' },
            },
          },
          409,
        );
      }
      listCalls += 1;
      return list(adminBooking('a', listCalls === 1 ? 'active' : 'confirmed', 'Олена'));
    });

    render(<AdminBookingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Скасувати бронювання' }));
    fireEvent.click(screen.getByRole('button', { name: 'Так, скасувати' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('«Підтверджене»');
    expect(alert.textContent).not.toContain('текст сервера');
    await waitFor(() => expect(requests('GET', '/admin/bookings')).toHaveLength(2));
    await waitFor(() =>
      expect(within(card('Кімната a')).queryByRole('button', { name: 'Скасувати бронювання' })).toBeNull(),
    );
    expect(document.activeElement).toBe(alert);
  });

  it('US-A.6: «Залишити» закриває підтвердження без запиту', async () => {
    fetchMock.mockImplementation(async () => list(adminBooking('a', 'active', 'Олена')));

    render(<AdminBookingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Скасувати бронювання' }));
    fireEvent.click(screen.getByRole('button', { name: 'Залишити' }));

    expect(screen.queryByRole('group', { name: 'Підтвердження скасування' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Скасувати бронювання' })).toBeTruthy();
    expect(requests('POST', '/cancel')).toHaveLength(0);
  });
});
