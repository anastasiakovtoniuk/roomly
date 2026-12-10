// Підготовка даних для живого демо на захисті (лише гілка demo/final-defense, у main не потрапляє).
//
// Скрипт нічого не обходить: він робить ті самі запити до API, що й екрани застосунку
// (вхід адміністратора, «Нова кімната», «Новий слот», реєстрація й бронювання Олени).
// Автоскасування робить сам сервер своїм таймером; скрипт лише створює бронювання, яке ніхто не підтвердить.
//
// Запуск з кореня репозиторію, коли вже працює `npm run dev`:
//   node scripts/demo-prep.mjs setup        — кімнати для демо й Олена (можна будь-коли, повторно безпечно)
//   node scripts/demo-prep.mjs autocancel   — бронювання, яке сервер скасує сам (за 20+ хв до демо)
//   node scripts/demo-prep.mjs autocancel --fast — аварійний варіант: скасується за ~2 хв (див. DEMO.md)
//   node scripts/demo-prep.mjs checkin      — бронювання для підтвердження за QR (за 1–5 хв до демо)
//   node scripts/demo-prep.mjs status       — що зараз побачить аудиторія
//
// Необов'язкові прапорці: --api=http://localhost:3000/api, --olena-password=...
// Лише вбудовані модулі Node 22.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = existsSync(path.join(root, '.env')) ? '.env' : '.env.example';
const env = parseEnv(readFileSync(path.join(root, envFile), 'utf8'));

const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith('--')) ?? 'status';
function flag(name) {
  const hit = args.find((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
}

const SERVER_PORT = env.SERVER_PORT || '3000';
const CLIENT_PORT = env.CLIENT_PORT || '5173';
const API = String(flag('api') ?? `http://localhost:${SERVER_PORT}/api`);
const TZ = env.APP_TIMEZONE || 'Europe/Kyiv';
const MIN = 60_000;

// Демо-обліковка лише для локальної бази демо; пароль на екрані не показуємо.
const OLENA = {
  name: 'Олена Коваль',
  email: 'olena.koval@roomly.local',
  password: String(flag('olena-password') ?? 'olena-demo-2026'),
};

// Окремі кімнати без слотів демо-seed: інакше слот із довільним часом дає SLOT_OVERLAP (409).
const ROOM_AUTOCANCEL = {
  name: 'Переговорна 2.04',
  capacity: 4,
  building: 'Корпус 2',
  floor: 2,
  equipment: ['дошка'],
};
const ROOM_CHECKIN = {
  name: 'Лабораторія 4.12',
  capacity: 6,
  building: 'Корпус 4',
  floor: 4,
  equipment: ['проєктор', 'відеоконференція'],
};

const STATUS_LABEL = {
  active: 'Активне',
  confirmed: 'Підтверджене',
  cancelled_by_student: 'Скасоване студентом',
  cancelled_by_admin: 'Скасоване адміністратором',
  auto_cancelled: 'Автоскасоване',
};

const dateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const localDate = (ms) => dateFmt.format(new Date(ms));
const hhmm = (value) => timeFmt.format(new Date(value));
const floorMinute = (ms) => Math.floor(ms / MIN) * MIN;
const ceilMinute = (ms) => Math.ceil(ms / MIN) * MIN;
// «HH:MM сьогодні» в поясі університету → мілісекунди UTC (зсув пояса беремо з Intl на момент now).
function localTimeToday(now, hhmmText) {
  if (!/^\d{2}:\d{2}$/.test(hhmmText)) fail(`--ends очікує час у форматі HH:MM, отримано «${hhmmText}».`);
  const wall = Date.parse(new Date(now).toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T') + 'Z');
  const offset = Math.round((wall - now) / MIN) * MIN;
  return Date.parse(`${localDate(now)}T${hhmmText}:00Z`) - offset;
}
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, '.000Z');

class ApiFailure extends Error {
  constructor(status, code, message) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

class Session {
  cookie = null;

  async call(method, urlPath, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    let res;
    try {
      res = await fetch(`${API}${urlPath}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      fail(
        `Сервер не відповідає за адресою ${API}. Спершу запусти \`npm run dev\` і дочекайся рядка про старт сервера.`,
      );
    }
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('roomly_session='));
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiFailure(res.status, data?.error?.code ?? 'UNKNOWN', data?.error?.message ?? '');
    return data;
  }
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function say(message) {
  console.log(message);
}

async function loginAdmin() {
  const admin = new Session();
  try {
    await admin.call('POST', '/auth/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  } catch (error) {
    if (error instanceof ApiFailure) {
      fail(
        `Не вдалося увійти адміністратором ${env.ADMIN_EMAIL} (${error.code}). Перевір ADMIN_EMAIL/ADMIN_PASSWORD у ${envFile}.`,
      );
    }
    throw error;
  }
  return admin;
}

async function loginOlena() {
  const olena = new Session();
  try {
    await olena.call('POST', '/auth/login', { email: OLENA.email, password: OLENA.password });
    return olena;
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'INVALID_CREDENTIALS') throw error;
  }
  try {
    // Реєстрація відкриває сесію одразу (Q08), окремий вхід не потрібен.
    await olena.call('POST', '/auth/register', OLENA);
    say(`✔ Зареєстровано студентку ${OLENA.name} (${OLENA.email})`);
    return olena;
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'EMAIL_ALREADY_REGISTERED') {
      fail(
        `${OLENA.email} уже зареєстрована з іншим паролем. Запусти з --olena-password=<її пароль> ` +
          'або візьми свіжу базу (див. DEMO.md, «Скидання бази»).',
      );
    }
    throw error;
  }
}

async function ensureRoom(admin, spec) {
  const { rooms } = await admin.call('GET', '/rooms');
  const existing = rooms.find((room) => room.name === spec.name);
  if (existing) return existing;
  const { room } = await admin.call('POST', '/admin/rooms', spec);
  say(`✔ Створено кімнату «${room.name}»`);
  return room;
}

async function setup() {
  const admin = await loginAdmin();
  const autoRoom = await ensureRoom(admin, ROOM_AUTOCANCEL);
  const checkRoom = await ensureRoom(admin, ROOM_CHECKIN);
  const olena = await loginOlena();
  return { admin, olena, autoRoom, checkRoom };
}

async function myBookings(olena) {
  const [upcoming, past] = await Promise.all([
    olena.call('GET', '/bookings?scope=upcoming'),
    olena.call('GET', '/bookings?scope=past'),
  ]);
  return { bookings: [...upcoming.bookings, ...past.bookings], serverTime: Date.parse(past.serverTime) };
}

async function createSlot(admin, room, startsAt, endsAt) {
  if (localDate(startsAt) !== localDate(endsAt)) {
    fail(
      'Слот перетнув би північ за часом університету — сервер такого не приймає. Для демо вдень цього не буває.',
    );
  }
  try {
    const { slot } = await admin.call('POST', `/admin/rooms/${room.id}/slots`, {
      startsAt: iso(startsAt),
      endsAt: iso(endsAt),
    });
    return slot;
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'SLOT_OVERLAP') return null;
    throw error;
  }
}

async function book(olena, slot) {
  const { booking } = await olena.call('POST', '/bookings', { slotId: slot.id });
  return booking;
}

async function autocancel() {
  const { admin, olena, autoRoom } = await setup();
  const { bookings, serverTime: now } = await myBookings(olena);
  const today = localDate(now);
  const mine = bookings.filter(
    (b) => b.room.id === autoRoom.id && localDate(Date.parse(b.slot.startsAt)) === today,
  );

  const done = mine.find((b) => b.status === 'auto_cancelled');
  if (done && !flag('again')) {
    say(
      `✔ Уже готово: «${autoRoom.name}» ${hhmm(done.slot.startsAt)}–${hhmm(done.slot.endsAt)} — Автоскасоване.`,
    );
    say('  Нове бронювання не потрібне. (Створити ще одне: додай --again.)');
    return;
  }
  const waiting = mine.find((b) => b.status === 'active');
  if (waiting) {
    say(
      `… Бронювання вже є й чекає: дедлайн ${hhmm(waiting.deadline)}, сервер скасує його до ~${hhmm(Date.parse(waiting.deadline) + MIN)}.`,
    );
    return;
  }

  const fast = Boolean(flag('fast'));
  // Звичайний шлях: слот починається за хвилину-дві, дедлайн = початок + 15 хв (як у реальному житті).
  // --fast: слот уже йде й закінчується за 2 хв; за рішенням B2 дедлайн = min(бронювання + 15 хв, кінець слота),
  // тож сервер скасує бронювання одразу після кінця слота. Чесне автоскасування, але не «через 15 хвилин».
  const startsAt = fast ? floorMinute(now - 45 * MIN) : ceilMinute(now) + MIN;
  const endsAt = fast ? ceilMinute(now) + 2 * MIN : startsAt + 60 * MIN;
  const slot = await createSlot(admin, autoRoom, startsAt, endsAt);
  if (!slot) {
    fail(
      `У «${autoRoom.name}» на цей час уже є слот (мабуть, з репетиції). Зачекай, поки він закінчиться, ` +
        'або візьми свіжу базу (DEMO.md, «Скидання бази»).',
    );
  }
  const booking = await book(olena, slot);
  const cancelBy = Date.parse(booking.deadline) + MIN;
  say(`✔ Олена забронювала «${autoRoom.name}» ${hhmm(slot.startsAt)}–${hhmm(slot.endsAt)} і НЕ підтверджує.`);
  say(`  Дедлайн ${hhmm(booking.deadline)} → сервер сам переведе в «Автоскасоване» до ~${hhmm(cancelBy)}.`);
  if (fast)
    say('  Режим --fast: на демо кажіть «дедлайн минув — сервер скасував сам», без «через 15 хвилин».');
}

async function checkin() {
  const { admin, olena, checkRoom } = await setup();
  const { bookings, serverTime: now } = await myBookings(olena);
  const ongoing = bookings.filter(
    (b) =>
      b.room.id === checkRoom.id && Date.parse(b.slot.startsAt) <= now && Date.parse(b.slot.endsAt) > now,
  );

  const ready = ongoing.find((b) => b.status === 'active' && Date.parse(b.deadline) - now >= 4 * MIN);
  if (ready) {
    say(`✔ Уже готово: «${checkRoom.name}», вікно підтвердження відкрите до ${hhmm(ready.deadline)}.`);
    say('  Якщо демо почнеться пізніше — просто запусти цю команду ще раз ближче до початку.');
    return;
  }
  const soon = ongoing.find((b) => b.status === 'active');
  if (soon) {
    // Вікно майже закрилося: адміністратор звільняє слот (US-A.6), і Олена бронює його знову з новим дедлайном.
    await admin.call('POST', `/admin/bookings/${soon.id}/cancel`, {});
    say(`… Старе бронювання з дедлайном ${hhmm(soon.deadline)} скасовано адміністратором, бронюю наново.`);
  }

  // Вільний слот, що вже йде й триватиме ще щонайменше 20 хв (наприклад, звільнений автоскасуванням).
  const { slots } = await olena.call('GET', `/rooms/${checkRoom.id}/available-slots?date=${localDate(now)}`);
  // --ends=HH:MM (час університету): для репетиції, щоб її слот закінчився до справжнього демо.
  const endsFlag = flag('ends');
  const endsCap = typeof endsFlag === 'string' ? localTimeToday(now, endsFlag) : Infinity;
  let slot = slots.find(
    (s) =>
      Date.parse(s.startsAt) <= now &&
      Date.parse(s.endsAt) - now >= 20 * MIN &&
      Date.parse(s.endsAt) <= endsCap,
  );
  if (!slot) {
    // Кінець — рівні :00 або :30 щонайменше за годину, щоб слот на екрані виглядав природно.
    const HALF_HOUR = 30 * MIN;
    const endsAt = Math.min(Math.ceil((now + 60 * MIN) / HALF_HOUR) * HALF_HOUR, endsCap);
    if (endsAt - now < 16 * MIN)
      fail(`--ends=${endsFlag}: до кінця слота менше 16 хв, вікно для QR не вміститься.`);
    slot = await createSlot(admin, checkRoom, floorMinute(now - MIN), endsAt);
  }
  if (!slot) {
    const busy = ongoing.find((b) => b.status === 'confirmed');
    fail(
      `У «${checkRoom.name}» зараз триває інший слот${busy ? ` (уже підтверджений, до ${hhmm(busy.slot.endsAt)})` : ''}. ` +
        'Зачекай, поки він закінчиться, або візьми свіжу базу (DEMO.md, «Скидання бази»).',
    );
  }
  // Слот уже почався: дедлайн = min(бронювання + 15 хв, кінець слота) — рішення B2, US-2.6.
  const booking = await book(olena, slot);
  say(`✔ Олена забронювала «${checkRoom.name}» ${hhmm(slot.startsAt)}–${hhmm(slot.endsAt)}.`);
  say(`  Вікно підтвердження за QR відкрите до ${hhmm(booking.deadline)}. Демо має дійти до скану раніше.`);
}

async function status() {
  const admin = await loginAdmin();
  const { rooms } = await admin.call('GET', '/rooms');
  const olena = await loginOlena();
  const { bookings, serverTime: now } = await myBookings(olena);
  say(`Час сервера: ${hhmm(now)} (${TZ})\n`);

  const today = localDate(now);
  const relevant = bookings
    .filter((b) => localDate(Date.parse(b.slot.startsAt)) >= today)
    .sort((a, b) => Date.parse(a.slot.startsAt) - Date.parse(b.slot.startsAt));
  if (relevant.length === 0) say('У Олени немає бронювань на сьогодні й далі.');
  for (const b of relevant) {
    const when =
      localDate(Date.parse(b.slot.startsAt)) === today ? 'сьогодні' : localDate(Date.parse(b.slot.startsAt));
    const extra = b.status === 'active' ? `, дедлайн ${hhmm(b.deadline)}` : '';
    say(
      `  ${b.room.name.padEnd(18)} ${when} ${hhmm(b.slot.startsAt)}–${hhmm(b.slot.endsAt)}  ${STATUS_LABEL[b.status] ?? b.status}${extra}`,
    );
  }

  const auto = relevant.find((b) => b.room.name === ROOM_AUTOCANCEL.name && b.status === 'auto_cancelled');
  const check = relevant.find(
    (b) => b.room.name === ROOM_CHECKIN.name && b.status === 'active' && Date.parse(b.deadline) > now,
  );
  say('');
  say(
    auto
      ? '✔ Крок «Минулі»: автоскасоване бронювання є.'
      : '✖ Крок «Минулі»: автоскасованого ще немає (autocancel).',
  );
  say(
    check
      ? `✔ Крок QR: вікно відкрите до ${hhmm(check.deadline)}.`
      : '✖ Крок QR: немає відкритого вікна (checkin).',
  );

  const r101 = rooms.find((room) => room.name === 'R101');
  if (r101) {
    const tomorrow = localDate(now + 24 * 60 * MIN);
    const { slots } = await olena.call('GET', `/rooms/${r101.id}/available-slots?date=${tomorrow}`);
    say(
      slots.length
        ? `✔ Крок бронювання: у R101 на ${tomorrow} вільних слотів — ${slots.length}.`
        : `✖ У R101 на ${tomorrow} вільних слотів немає.`,
    );
  }
  for (const spec of [ROOM_CHECKIN]) {
    const room = rooms.find((r) => r.name === spec.name);
    if (room)
      say(`\nQR для скану: http://localhost:${CLIENT_PORT}/admin/rooms/${room.id}/qr (вікно адміністратора)`);
  }
}

const commands = {
  setup: async () => {
    const { checkRoom } = await setup();
    say(`✔ Кімнати для демо й Олена готові.`);
    say(`  QR Лабораторії 4.12 для телефона: http://localhost:${CLIENT_PORT}/admin/rooms/${checkRoom.id}/qr`);
  },
  autocancel,
  checkin,
  status,
};

if (!commands[command]) fail(`Невідома команда «${command}». Є: ${Object.keys(commands).join(', ')}.`);
commands[command]().catch((error) =>
  fail(error instanceof ApiFailure ? `API: ${error.message}` : String(error?.stack ?? error)),
);
