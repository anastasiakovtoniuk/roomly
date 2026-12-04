// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import type {
  AvailableSlot,
  AvailableSlotListResponse,
  Booking,
  BookingResponse,
  Room,
  User,
} from '@roomly/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { RoomsPage } from './RoomsPage';

// US-2.6 (code_freeze.md, B1–B3): каталог показує розпочаті незавершені слоти й позначку
// releasedByAutoCancel. Мокаються лише fetch, годинник і matchMedia (jsdom його не має).

const SERVER_TIME = '2026-11-03T12:30:00.000Z';
// Годинник клієнта на 2 год позаду сервера: «Триває» має братися з serverTime, а не з нього.
const CLIENT_TIME = '2026-11-03T10:30:00.000Z';

const student: User = { id: 'user-1', name: 'Олена', email: 'olena@example.com', role: 'student' };

const room: Room = {
  id: 'room-1',
  name: 'R101',
  capacity: 6,
  building: 'Корпус 1',
  floor: 2,
  equipment: ['Проєктор'],
};

// Почався о 12:00 і звільнився після автоскасування.
const releasedSlot: AvailableSlot = {
  id: 'slot-released',
  roomId: room.id,
  startsAt: '2026-11-03T12:00:00.000Z',
  endsAt: '2026-11-03T13:00:00.000Z',
  releasedByAutoCancel: true,
};

// Почався о 12:15, бронювань на ньому не було.
const startedSlot: AvailableSlot = {
  id: 'slot-started',
  roomId: room.id,
  startsAt: '2026-11-03T12:15:00.000Z',
  endsAt: '2026-11-03T13:15:00.000Z',
  releasedByAutoCancel: false,
};

const upcomingSlot: AvailableSlot = {
  id: 'slot-upcoming',
  roomId: room.id,
  startsAt: '2026-11-03T14:00:00.000Z',
  endsAt: '2026-11-03T15:00:00.000Z',
  releasedByAutoCancel: false,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function bookingFor(slot: AvailableSlot): Booking {
  return {
    id: `booking-${slot.id}`,
    status: 'active',
    room: { id: room.id, name: room.name, building: room.building, floor: room.floor },
    slot: { id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt },
    // Дедлайн рахує лише сервер (B2); клієнт його не обчислює.
    deadline: '2026-11-03T12:45:00.000Z',
    createdAt: SERVER_TIME,
    confirmedAt: null,
    confirmedBy: null,
    cancelledAt: null,
  };
}

const fetchMock = vi.fn<typeof fetch>();
// Відповіді available-slots по черзі; останню повторюємо для наступних запитів.
let slotResponses: AvailableSlot[][] = [];
let bookingHandler: (slotId: string) => Response = () => json({}, 500);

function slotsRequests(): number {
  return fetchMock.mock.calls.filter(([input]) => String(input).includes('/available-slots')).length;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(CLIENT_TIME));
  vi.stubGlobal(
    'matchMedia',
    (query: string): MediaQueryList =>
      ({
        matches: true,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  slotResponses = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/api/auth/me') return json({ user: student });
    if (url.pathname === '/api/rooms') return json({ rooms: [room] });
    if (url.pathname === `/api/rooms/${room.id}/available-slots`) {
      const slots = (slotResponses.length > 1 ? slotResponses.shift() : slotResponses[0]) ?? [];
      const body: AvailableSlotListResponse = {
        roomId: room.id,
        date: url.searchParams.get('date') ?? '',
        serverTime: SERVER_TIME,
        slots,
      };
      return json(body);
    }
    if (url.pathname === '/api/bookings' && method === 'POST') {
      const { slotId } = JSON.parse(String(init?.body)) as { slotId: string };
      return bookingHandler(slotId);
    }
    return json({ error: { code: 'ENDPOINT_NOT_FOUND', message: 'not mocked' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function BookingDetailsStub() {
  const { id } = useParams();
  return <p>Деталі бронювання {id}</p>;
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/rooms']}>
      <AuthProvider>
        <Routes>
          <Route path="/rooms" element={<RoomsPage />} />
          <Route path="/bookings/:id" element={<BookingDetailsStub />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function findSlotItem(time: string): Promise<HTMLElement> {
  const list = await screen.findByRole('list', { name: 'Вільні слоти' });
  const item = within(list)
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(time));
  if (!item) throw new Error(`Слот ${time} не знайдено`);
  return item;
}

describe('Каталог: слоти після автоскасування (US-2.6)', () => {
  it('US-2.6-AC-01: звільнений слот видно з позначкою «Щойно звільнився»', async () => {
    slotResponses = [[releasedSlot, upcomingSlot]];
    renderPage();

    // 12:00Z — 14:00 у поясі університету (Europe/Kyiv, UTC+2 у листопаді).
    const item = await findSlotItem('14:00');
    expect(within(item).getByText('Щойно звільнився')).toBeTruthy();
    // Позначка — текст, і вона входить у доступний опис кнопки бронювання.
    const button = within(item).getByRole('button', { name: 'Забронювати' });
    const describedBy = button.getAttribute('aria-describedby') ?? '';
    const description = describedBy
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(description).toContain('Щойно звільнився');
  });

  it('US-2.4-AC-02: слот без позначки показано як звичайний', async () => {
    slotResponses = [[releasedSlot, upcomingSlot]];
    renderPage();

    // 14:00Z — 16:00 за Києвом; ще не почався й не звільнявся.
    const item = await findSlotItem('16:00');
    expect(within(item).queryByText('Щойно звільнився')).toBeNull();
    expect(within(item).queryByText('Триває')).toBeNull();
    expect(item.textContent).toContain('16:00 — 17:00');
    expect(within(item).getByRole('button', { name: 'Забронювати' })).toBeTruthy();
  });

  it('US-2.6: «Триває» береться з serverTime, а не з годинника клієнта', async () => {
    slotResponses = [[startedSlot, upcomingSlot]];
    renderPage();

    // За годинником клієнта (10:30Z) слот 12:15Z ще не почався; за serverTime (12:30Z) — триває.
    const started = await findSlotItem('14:15');
    expect(within(started).getByText('Триває')).toBeTruthy();
    expect(started.textContent).toContain('з 14:15 до 15:15');
    expect(started.textContent).toContain('Слот уже триває');
    expect(within(await findSlotItem('16:00')).queryByText('Триває')).toBeNull();
  });

  it('US-2.6-AC-03: розпочатий слот бронюється тією самою кнопкою й веде до деталей', async () => {
    slotResponses = [[startedSlot, upcomingSlot]];
    bookingHandler = (slotId) => {
      const slot = [startedSlot, upcomingSlot].find((s) => s.id === slotId);
      if (!slot) return json({ error: { code: 'SLOT_NOT_FOUND', message: 'no slot' } }, 404);
      const body: BookingResponse = { booking: bookingFor(slot), serverTime: SERVER_TIME };
      return json(body, 201);
    };
    renderPage();

    const item = await findSlotItem('14:15');
    fireEvent.click(within(item).getByRole('button', { name: 'Забронювати' }));

    expect(await screen.findByText(`Деталі бронювання booking-${startedSlot.id}`)).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ slotId: startedSlot.id });
  });

  it('US-2.6-AC-02, US-3.4-AC-01: слот щойно зайняли — повідомлення, оновлення, слот зникає', async () => {
    slotResponses = [[releasedSlot, upcomingSlot], [upcomingSlot]];
    bookingHandler = () =>
      json({ error: { code: 'SLOT_ALREADY_BOOKED', message: 'Slot already booked' } }, 409);
    renderPage();

    const item = await findSlotItem('14:00');
    expect(slotsRequests()).toBe(1);
    fireEvent.click(within(item).getByRole('button', { name: 'Забронювати' }));

    expect(await screen.findByText('Слот щойно зайняли. Обери інший час.')).toBeTruthy();
    await waitFor(() => expect(slotsRequests()).toBe(2));
    await findSlotItem('16:00');
    expect(screen.queryByText('Щойно звільнився')).toBeNull();
    expect(screen.queryByText(/14:00/)).toBeNull();
  });
});
