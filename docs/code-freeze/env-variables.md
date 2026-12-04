# Змінні середовища

Таблиця всіх змінних `.env`. Запуск з нуля — у [Quickstart](../../README.md#quickstart).

Усі змінні задаються в одному файлі `.env` у корені репозиторію; його читають і сервер, і клієнт (ADR-0007). Шаблон — [.env.example](../../.env.example): кожна змінна там має коментар, а значення працюють без редагування. Реальних секретів у шаблоні немає: пароль адміністратора публічний і лише для локальної розробки.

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
