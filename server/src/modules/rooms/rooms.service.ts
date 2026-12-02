import {
  LIVE_BOOKING_STATUSES,
  type AvailableSlot,
  type AvailableSlotListResponse,
  type Room,
} from '@roomly/shared';
import { prisma } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { AppError } from '../../lib/appError';
import { now } from '../../lib/clock';
import { toLocalDate, utcRangeCovering } from '../../lib/localDate';
import { cancelExpiredBookings } from '../bookings/autoCancel';

// qrToken навмисно не вибирається з бази: його немає в Room ні для кого (FB-12).
export const ROOM_FIELDS = {
  id: true,
  name: true,
  capacity: true,
  building: true,
  floor: true,
  equipment: true,
} as const satisfies Prisma.RoomSelect;

export type RoomRecord = Prisma.RoomGetPayload<{ select: typeof ROOM_FIELDS }>;

// Абетка української мови: SQLite порівнює байти, тож велика й мала літери та «і», «ї», «є»
// опинялися б не на своїх місцях. Кімнат десятки (TA-13), тому сортування в пам'яті дешеве.
const roomNameOrder = new Intl.Collator('uk', { numeric: true });

// equipment зберігається JSON-масивом рядків (data_model.md §3.2). Зіпсоване значення —
// помилка даних, а не порожній перелік: інакше студент побачив би кімнату без обладнання (US-2.2-AC-01).
function parseEquipment(record: RoomRecord): string[] {
  const value: unknown = JSON.parse(record.equipment);
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`Некоректне обладнання кімнати ${record.id}`);
  }
  return value;
}

export function toApiRoom(record: RoomRecord): Room {
  return {
    id: record.id,
    name: record.name,
    capacity: record.capacity,
    building: record.building,
    floor: record.floor,
    equipment: parseEquipment(record),
  };
}

// US-1.3, US-2.1…2.3: усі кімнати за назвою ([Пропозиція] api_spec.md §6), без фільтрів (FB-15).
export async function listRooms(): Promise<Room[]> {
  const records = await prisma.room.findMany({ select: ROOM_FIELDS });
  return records
    .sort((a, b) => roomNameOrder.compare(a.name, b.name) || a.id.localeCompare(b.id))
    .map(toApiRoom);
}

export async function getRoom(roomId: string): Promise<Room> {
  const record = await prisma.room.findUnique({ where: { id: roomId }, select: ROOM_FIELDS });
  if (!record) {
    throw new AppError('ROOM_NOT_FOUND', 'Кімнату не знайдено');
  }
  return toApiRoom(record);
}

// US-2.4, US-2.6: вільні слоти кімнати, що починаються в дату університету `date`.
// Вільний (TA-11, BR-11, data_model.md §5): немає бронювання active/confirmed і слот не завершився —
// рішення Code Freeze B1, B3 (#107): розпочатий слот повертається до `endsAt`. Та сама межа
// `endsAt > now` у createBooking (SLOT_NOT_BOOKABLE), тож список і бронювання узгоджені.
// Перед відповіддю виконується ліниве автоскасування (BR-5, ADR-0006): прострочене `active` уже
// `auto_cancelled`, тож звільнений ним слот повертається з позначкою.
export async function listAvailableSlots(roomId: string, date: string): Promise<AvailableSlotListResponse> {
  const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
  if (!room) {
    throw new AppError('ROOM_NOT_FOUND', 'Кімнату не знайдено');
  }

  const serverTime = now();
  await cancelExpiredBookings(serverTime);
  const { from, to } = utcRangeCovering(date);
  const records = await prisma.slot.findMany({
    where: {
      roomId,
      startsAt: { gte: from, lt: to },
      endsAt: { gt: serverTime },
      bookings: { none: { status: { in: [...LIVE_BOOKING_STATUSES] } } },
    },
    select: {
      id: true,
      roomId: true,
      startsAt: true,
      endsAt: true,
      // Ознака для releasedByAutoCancel у тому самому запиті (G8: позначка, а не окремий запит).
      // Живих бронювань у вибраних слотів немає за умовою вище, тож вистачає одного auto_cancelled.
      bookings: { where: { status: 'auto_cancelled' }, select: { id: true }, take: 1 },
    },
    orderBy: { startsAt: 'asc' },
  });

  const slots: AvailableSlot[] = records
    .filter((slot) => toLocalDate(slot.startsAt) === date)
    .map((slot) => ({
      id: slot.id,
      roomId: slot.roomId,
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      // US-2.6, B3: true, коли на слоті є auto_cancelled і немає живого бронювання; інакше false.
      releasedByAutoCancel: slot.bookings.length > 0,
    }));

  return { roomId, date, serverTime: serverTime.toISOString(), slots };
}
