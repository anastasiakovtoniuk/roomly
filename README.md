# Назва проєкту: Roomly

##  Склад команди

* Ковтонюк Анастасія (*PM, Frontend Dev*)
* Дерменжи Валентина (*Backend Dev*)
* Зінченко Вероніка (*Frontend Dev, UI/UX*)
* Малій Олександра (*Backend Dev, DevOps*)
* Рахманова Вікторія (*Frontend Dev, Backend Dev*)

## Quickstart

| Інструмент | Версія | Навіщо |
| --- | --- | --- |
| Git | будь-яка сучасна | Клонувати репозиторій |
| Node.js | 22 LTS (`>=22.12 <23`, [.nvmrc](.nvmrc)) | Сервер, клієнт, збірка |
| npm | іде з Node.js | Залежності й команди |
| Браузер | сучасний | Застосунок; мобільний вигляд — вікно ~375 px |

**Не потрібні:** Docker, окрема СУБД (база — файл SQLite), Java, Python. **Необов'язково:** ngrok, лише для камери телефона ([як налаштувати](docs/code-freeze/dev-guide.md#перевірка-на-телефоні-через-https)).

```bash
git clone https://github.com/anastasiakovtoniuk/roomly.git
```

```bash
cd roomly
```

```bash
npm install
```

```bash
npm run dev
```

**Що станеться:** `.env` створюється з [.env.example](.env.example), якщо його немає (наявний не змінюється); застосовуються міграції; seed створює адміністратора, демо-студента й 4 демо-кімнати зі слотами на сьогодні та 3 наступні дні; запускаються сервер і клієнт. Повторний запуск нічого не видаляє й не дублює.

| Що | Адреса |
| --- | --- |
| Застосунок (UI) | http://localhost:5173 |
| Перевірка здоров'я через клієнт | http://localhost:5173/api/health |
| API напряму | http://localhost:3000/api/health |

Очікувана відповідь health: `{ "status": "ok", "database": "ok", "serverTime": "…" }`.

**Демо-акаунти** — публічні значення з `.env.example`, лише для локальної розробки:

| Роль | Пошта | Пароль |
| --- | --- | --- |
| Студент | `student@roomly.local` | `roomly-student-dev` |
| Адміністратор | `admin@roomly.local` | `roomly-admin-dev` |

**Перші 60 секунд:** відкрийте UI → увійдіть студентом → оберіть кімнату й завтрашню дату → «Забронювати» → деталі з дедлайном підтвердження. Повні кроки — [Як перевірити застосунок](#як-перевірити-застосунок).

**Якщо щось пішло не так:**

- **Порт зайнятий** — змініть `SERVER_PORT` або `CLIENT_PORT` у `.env`.
- **`npm warn EBADENGINE`** — версія Node не 22. Підтримується Node 22 LTS: `nvm use` або `fnm use` (читають `.nvmrc`). На Node 24 `npm install` ще й змінює `package-lock.json` — не комітьте ці зміни.
- **`.env` зі старого клону** — додайте з `.env.example` змінні, яких бракує (`DEMO_STUDENT_*`); без них seed пропускає демо-студента з підказкою. Усі змінні — [Змінні середовища](#змінні-середовища).
- **Перевірити запуск автоматично** — `npm run verify:quickstart` (тимчасова база, ваш `.env` і `dev.db` не змінюються).
- **Почати з нуля** — зупиніть застосунок і видаліть лише `server/prisma/dev.db` (усі локальні дані буде втрачено); наступний `npm run dev` створить базу знову. Базу не зберігайте в репозиторії й не комітьте.
- **Зупинка** — `Ctrl+C` у терміналі.

## Статус MVP (Scope Status)

Із 31 фінальної історії MVP реалізовано всі 31: 24 без застережень і 7 із застереженнями. Ще 44 історії з початкового пулу в 70 свідомо перенесено в Post-MVP.

**Легенда.** ✅ — реалізовано: є автотест з ID історії чи критерію в назві й/або пройдений ручний пункт SM-xx ([звіт про тестування](docs/testing/testing-report.md) §2). ◐ — реалізовано із застереженням: що саме не підтверджено. ⏭ — перенесено в Post-MVP (див. нижче). Тести сервера — у `server/test/`, клієнта — у `client/src/`.

| ID | Історія | Статус | Доказ | Застереження |
| --- | --- | --- | --- | --- |
| US-1.2 | Реєстрація за особистою поштою | ✅ | `auth.test.ts`, `schemas.test.ts`, `auth/fieldErrors.test.ts`; SM-02 | — |
| US-1.3 | Список кімнат після входу | ✅ | `rooms.test.ts`, `components/EmptyState.test.tsx`; SM-02 | — |
| US-2.1 | Кількість місць | ✅ | `rooms.test.ts`, `schemas.test.ts` | — |
| US-2.2 | Перелік обладнання | ✅ | `rooms.test.ts` | — |
| US-2.3 | Корпус і поверх | ✅ | `rooms.test.ts` | — |
| US-2.4 | Вільні слоти на обрану дату | ✅ | `rooms.test.ts`, `releasedSlots.ac.test.ts`, `lib/dateTime.test.ts` | — |
| US-2.6 | Слоти після автоскасування | ◐ | `releasedSlots.ac.test.ts`, `bookings.test.ts`, `computeDeadline.test.ts`, `rooms.test.ts` | Сервер і AC-тести є; екран каталогу з позначкою звільненого слота — issue #113, ще не злито |
| US-3.1 | Створення бронювання | ✅ | `bookings.test.ts`, `releasedSlots.ac.test.ts`, `api/api.test.ts`; SM-06 | — |
| US-3.2a | Деталі власного бронювання | ✅ | `bookings.read-cancel.test.ts`, `schemas.test.ts` | — |
| US-3.2b | Дедлайн підтвердження | ◐ | `bookings.read-cancel.test.ts`, `computeDeadline.test.ts`, `autoCancel.test.ts` | Grace period 15 хв — гіпотеза H01 |
| US-3.4 | Слот зайняли до підтвердження | ✅ | `bookings.test.ts` (паралельне бронювання, обмеження БД) | — |
| US-4.1 | Нагадування за 24 години | ◐ | `lib/bookingTiming.test.ts` (тести названо за H02); SM-20 | Лише в застосунку, без push; межа 24 год — гіпотеза H02, Q05/G10 відкрите |
| US-4.2 | Майбутні бронювання | ✅ | `bookings.read-cancel.test.ts`, `lib/bookingTiming.test.ts`, `pages/BookingsPage.test.tsx` | — |
| US-4.3 | Скасування власного активного бронювання | ✅ | `bookings.read-cancel.test.ts`, `pages/BookingDetailsPage.test.tsx` | — |
| US-5.1 | QR-підтвердження присутності | ◐ | `checkIns.ac.test.ts`, `checkIns.test.ts`, `lib/checkIn.test.ts`; SM-13, SM-28 | Камера справжнього телефона через HTTPS не перевірена (SM-29) |
| US-5.2 | Підтвердження іншим студентом | ◐ | `checkIns.ac.test.ts`, `checkIns.test.ts`; SM-15 | Те саме, що US-5.1: SM-29 не перевірено |
| US-5.3 | Таймер підтвердження | ◐ | `lib/countdown.test.ts`, `components/BookingCheckInPrompt.test.tsx`; SM-22, SM-23 | Тривалість 15 хв — гіпотеза H01 |
| US-5.4 | Повідомлення на початку бронювання | ✅ | `lib/bookingTiming.test.ts`, `components/BookingCheckInPrompt.test.tsx`; SM-21 | AC-03 (без push) — лише вручну, SM-20 |
| US-5.6a | Відсутність інтернету при підтвердженні | ✅ | `checkIns.ac.test.ts`, `lib/checkIn.test.ts`, `pages/CheckInPage.test.tsx`; SM-19 | — |
| US-5.6b | Повтор підтвердження після помилки | ✅ | `checkIns.ac.test.ts`, `lib/checkIn.test.ts`, `pages/CheckInPage.test.tsx`; SM-19 | — |
| US-X.1a | Вхід і доступ до власних бронювань | ✅ | `auth.test.ts`, `bookings.read-cancel.test.ts`, `api/api.test.ts`; SM-03 | — |
| US-X.1b | Вихід з акаунта | ✅ | `auth.test.ts`, `api/api.test.ts`; SM-03 | — |
| US-X.3 | Історія бронювань | ✅ | `bookings.read-cancel.test.ts`, `autoCancel.ac.test.ts`, `adminCancel.ac.test.ts`, `lib/bookingView.test.ts`; SM-23 | — |
| US-A.1a | Створення кімнати | ✅ | `admin.ac.test.ts`, `adminRooms.test.ts`, `lib/adminForms.test.ts`; SM-07 | — |
| US-A.1b | Редагування кімнати | ✅ | `admin.ac.test.ts`, `adminRooms.test.ts`, `lib/adminForms.test.ts`; SM-08 | — |
| US-A.2 | Створення слотів | ✅ | `admin.ac.test.ts`, `adminRooms.test.ts`, `lib/adminForms.test.ts`; SM-09 | Лише створення: редагування й видалення слотів немає (Q17/G6) |
| US-A.4a | Генерація QR кімнати | ✅ | `admin.ac.test.ts`, `adminRooms.test.ts`; SM-10 | — |
| US-A.4b | Друк QR на папері | ◐ | `admin.ac.test.ts`, `adminRooms.test.ts` (AC-03); SM-11 | Друк у PDF перевірено; зчитування з паперу — SM-12 не перевірено, Q14 |
| US-A.5 | Усі бронювання зі статусами | ✅ | `admin.ac.test.ts`, `adminBookings.test.ts`, `lib/adminBookings.test.ts`; SM-01, SM-25 | AC-03 (порожній список) — лише вручну, SM-01 |
| US-A.6 | Скасування адміністратором | ✅ | `adminCancel.ac.test.ts`, `adminCancel.test.ts`, `pages/AdminBookingsPage.test.tsx`, `lib/adminBookings.test.ts` | Скасовується лише активне бронювання; без причини й сповіщень |
| US-A.7 | Ручне підтвердження адміністратором | ✅ | `admin.ac.test.ts`, `adminBookings.test.ts`, `lib/adminBookings.test.ts`; SM-26 | — |

### Перенесено в Post-MVP

44 історії перенесено в Post-MVP, щоб першим пройти наскрізний шлях: бронювання → підтвердження за QR → автоскасування. Повний перелік із причинами — [requirements.md](docs/requirements/requirements.md), розділ 2, підрозділ «Out of Scope (Post-MVP)».

| Група | Історії | Причина |
| --- | --- | --- |
| ⏭ Канали й онбординг | US-1.1, US-1.4, US-1.7, US-1.8 | Канали поза застосунком і вхід через університетський акаунт потребують зовнішніх інтеграцій; онбординг доцільний після перевірки механіки |
| ⏭ Пошук, фільтри й вигляд каталогу | US-2.5, US-2.9, US-2.10, US-2.11, US-3.3, US-3.9 | Зручність і контент, а не механіка; базово покривають US-2.4 і US-3.2b |
| ⏭ Сповіщення й push | US-2.7, US-4.7, US-5.9, US-X.4, US-X.5 | Потрібні push, підписки й канал звернення; спершу базові повідомлення в застосунку |
| ⏭ Групи й запрошення | US-1.6, US-3.5, US-4.4, US-4.5, US-4.6, US-5.5 | Залежать від прив'язки студентів до бронювання; у MVP QR належить кімнаті, підтвердити може будь-який студент |
| ⏭ Ліміти й санкції | US-1.5, US-3.6, US-X.6, US-A.13 | Ні правил бібліотеки, ні санкцій у MVP немає |
| ⏭ Керування бронюванням | US-2.8, US-3.7, US-3.8, US-4.8, US-5.7, US-5.8, US-5.10, US-5.11 | Черги, суміжні слоти, перенесення, продовження й дострокове завершення — нова логіка; частину потреб покривають US-4.3, US-A.7 і статуси в US-4.2 |
| ⏭ Розширення адміністрування | US-2.12, US-4.9, US-A.3, US-A.8, US-A.9, US-A.10, US-A.11, US-A.12 | Grace period у MVP — одна константа; закриття кімнат, статистика, перевипуск QR і модерація акаунтів — окремі заходи після MVP |
| ⏭ Профіль, мова, видалення акаунта | US-X.2, US-X.7, US-X.8 | Ім'я й пошту вже збирає US-1.2; одна мова; приватність не критична для демо |

**Свідомі обмеження в межах MVP:** редагування й видалення слотів (Q17/G6), перевипуск QR (US-A.11), push-сповіщення.

**Відкриті питання, що впливають на готовність:** Q01 (момент рівно в дедлайн: робоче рішення є, тести межу не фіксують), Q05/G10 (нагадування за добу), Q14 (друк і зчитування з паперу), гіпотези H01 (15 хв) і H02 (24 год). Q03/Q18 (адміністративне скасування) для MVP закрито рішенням команди Code Freeze (#107).

## Специфікація вимог

[Вимоги до MVP: шлях користувача, карта історій, межі скоупу та критерії приймання](docs/requirements/requirements.md)

## Технічна документація

* [Технічний аналіз вимог](docs/early-stages/requirements_digest.md): сутності, життєвий цикл бронювання, бізнес-правила, заборони, припущення
* [Архітектурні рішення (ADR)](docs/architecture/adr/)
* Контракти: [схема даних](docs/architecture/contracts/data_model.md), [API](docs/architecture/contracts/api_spec.md), [формат помилок](docs/architecture/contracts/error_format.md)
* Наскрізні сценарії: [Бронювання слота студентом](docs/requirements/scenarios/booking_flow.md), [Підтвердження присутності, автоскасування й адміністрування](docs/requirements/scenarios/checkin_admin_flow.md)
* Якість: [тестова стратегія](docs/testing/testing-strategy.md), [звіт про тестування](docs/testing/testing-report.md)
* [Демо-сценарій](docs/code-freeze/demo_script.md)
* Інструкції для ШІ: [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md)
* Промпти етапів: [prompts/](prompts/)

## Змінні середовища

Усі змінні задаються в одному файлі `.env` у корені репозиторію; його читають і сервер, і клієнт (ADR-0007). Шаблон — [.env.example](.env.example): кожна змінна там має коментар, а значення працюють без редагування. Реальних секретів у шаблоні немає: пароль адміністратора публічний і лише для локальної розробки.

| Змінна | Типове значення | Обов'язкова | Хто читає | Призначення |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | `file:./prisma/dev.db` | ні | `server/src/config/env.ts` (сервер, Prisma, міграції) | Файл бази SQLite; відносний шлях рахується від `server/`. Тести використовують окрему `prisma/test.db` |
| `SERVER_PORT` | `3000` | ні | `server/src/config/env.ts`, `client/vite.config.ts` (проксі `/api`) | Порт API-сервера; ціле число 1…65535, некоректне значення зупиняє сервер із поясненням. Порожнє значення сервер і проксі клієнта приймають як `3000` |
| `CLIENT_PORT` | `5173` | ні | `client/vite.config.ts`, `scripts/dev-tunnel.mjs` | Порт клієнта Vite: застосунок відкривається на `http://localhost:5173`; на нього ж веде тунель. Порожнє значення — `5173` |
| `APP_TIMEZONE` | `Europe/Kyiv` | ні | `server/src/config/env.ts`, `client/vite.config.ts` | Часовий пояс університету для дати слота й часу на екрані (G9, гіпотеза); невідома назва зупиняє запуск |
| `TUNNEL_DOMAIN` | порожнє | лише для `npm run dev:tunnel` | `scripts/dev-tunnel.mjs`, `client/vite.config.ts` | Статичний домен ngrok без `https://`; Vite приймає звернення лише з нього |
| `ADMIN_EMAIL` | `admin@roomly.local` | так (для seed) | `server/prisma/seed.ts` | Пошта адміністратора, якого створює seed під час `npm run dev` |
| `ADMIN_PASSWORD` | `roomly-admin-dev` | так (для seed) | `server/prisma/seed.ts`, `scripts/dev-tunnel.mjs` | Пароль адміністратора, щонайменше 8 символів; тунель попереджає, якщо пароль лишився з шаблону |
| `ADMIN_NAME` | `Адміністратор Roomly` | так (для seed) | `server/prisma/seed.ts` | Ім'я адміністратора |
| `DEMO_STUDENT_EMAIL` | `student@roomly.local` | ні | `server/prisma/seed-demo.ts` | Пошта демо-студента (роль `student`), якого створює демо-seed під час `npm run dev`; без змінних `DEMO_STUDENT_*` демо-seed пропускає студента з підказкою |
| `DEMO_STUDENT_PASSWORD` | `roomly-student-dev` | ні | `server/prisma/seed-demo.ts`, `scripts/dev-tunnel.mjs` | Пароль демо-студента, щонайменше 8 символів; тунель попереджає, якщо пароль лишився з шаблону |
| `DEMO_STUDENT_NAME` | `Демо Студент` | ні | `server/prisma/seed-demo.ts` | Ім'я демо-студента |

- **Наявний `.env` не оновлюється.** `npm run dev` копіює шаблон у `.env`, лише якщо `.env` ще немає. Якщо в `.env.example` з'явилась нова змінна, додайте її у свій `.env` вручну. Seed не змінює вже створеного адміністратора.
- **`.env` не комітиться:** `.gitignore` ігнорує `.env` і `.env.*` (крім `.env.example`) та файли баз `*.db`. Токен ngrok зберігається лише в локальній конфігурації ngrok, а не в `.env` чи шаблоні.
- **Синхронність перевіряє тест** `server/test/envExample.test.ts` (входить у `npm test`): кожна змінна, яку читає код, є в шаблоні, мертвих змінних немає, типові значення збігаються з кодом, схожих на секрет значень немає. Нову змінну додавайте одночасно в код, `.env.example` і цю таблицю.

## Як перевірити застосунок

Запустіть застосунок за [Quickstart](#quickstart). Покрокові сценарії (бронювання слота, збереження після перезапуску, підтвердження присутності й автоскасування) і автоматичні перевірки — у [довіднику розробника](docs/code-freeze/dev-guide.md#покрокові-сценарії).

## Документація

Покажчик усіх документів — [docs/README.md](docs/README.md). Довідник розробника (команди, CI, перевірка на телефоні через HTTPS, нотатки реалізації) — [docs/code-freeze/dev-guide.md](docs/code-freeze/dev-guide.md); матеріали перших етапів (проблема, аудиторія, ідея, результати дослідження) — [docs/early-stages/project-background.md](docs/early-stages/project-background.md).
