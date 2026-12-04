# Статус MVP (Scope Status)

Підсумок за 31 фінальною історією MVP. Короткий перелік функцій — у [README](../../README.md#реалізований-функціонал-фінальний-mvp).

Із 31 фінальної історії MVP реалізовано всі 31: 25 без застережень і 6 із застереженнями. Ще 44 історії з початкового пулу в 70 свідомо перенесено в Post-MVP.

**Легенда.** ✅ — реалізовано: є автотест з ID історії чи критерію в назві й/або пройдений ручний пункт SM-xx ([звіт про тестування](../testing/testing-report.md) §2). ◐ — реалізовано із застереженням: що саме не підтверджено. ⏭ — перенесено в Post-MVP (див. нижче). Тести сервера — у `server/test/`, клієнта — у `client/src/`.

| ID | Історія | Статус | Доказ | Застереження |
| --- | --- | --- | --- | --- |
| US-1.2 | Реєстрація за особистою поштою | ✅ | `auth.test.ts`, `schemas.test.ts`, `auth/fieldErrors.test.ts`; SM-02 | — |
| US-1.3 | Список кімнат після входу | ✅ | `rooms.test.ts`, `components/EmptyState.test.tsx`; SM-02 | — |
| US-2.1 | Кількість місць | ✅ | `rooms.test.ts`, `schemas.test.ts` | — |
| US-2.2 | Перелік обладнання | ✅ | `rooms.test.ts` | — |
| US-2.3 | Корпус і поверх | ✅ | `rooms.test.ts` | — |
| US-2.4 | Вільні слоти на обрану дату | ✅ | `rooms.test.ts`, `releasedSlots.ac.test.ts`, `lib/dateTime.test.ts` | — |
| US-2.6 | Слоти після автоскасування | ✅ | `releasedSlots.ac.test.ts`, `bookings.test.ts`, `computeDeadline.test.ts`, `rooms.test.ts`, `lib/slotView.test.ts`, `pages/RoomsPage.test.tsx` | Позначки «Триває» й «Щойно звільнився» рахуються за `serverTime` останньої відповіді; без оновлення слотів не з'являються |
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

## Перенесено в Post-MVP

44 історії перенесено в Post-MVP, щоб першим пройти наскрізний шлях: бронювання → підтвердження за QR → автоскасування. Повний перелік із причинами — [requirements.md](../requirements/requirements.md), розділ 2, підрозділ «Out of Scope (Post-MVP)».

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
