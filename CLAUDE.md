# CLAUDE.md — Roomly

Основні інструкції для ШІ-асистентів лежать в [AGENTS.md](AGENTS.md): суть проєкту, джерела істини, структура, команди, правила кодогенерації, інваріанти й заборони. Claude Code підключає його нижче; не дублюй правила тут, а змінюй їх в AGENTS.md.

@AGENTS.md

## Технічні контракти

Перед кодом, що торкається даних, API чи помилок, звіряйся з `docs/architecture/contracts/`:

- [data_model.md](docs/architecture/contracts/data_model.md) — таблиці, поля, зв'язки, обмеження;
- [api_spec.md](docs/architecture/contracts/api_spec.md) — ендпоінти, вхідні дані, відповіді, статус-коди;
- [error_format.md](docs/architecture/contracts/error_format.md) — єдине тіло помилки й перелік кодів.

Коди помилок і HTTP-статуси бери лише з `error_format.md`; нового коду не додавай без оновлення цього файлу.
