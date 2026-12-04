# Документація Roomly

Покажчик: що лежить у `docs/` і куди дивитися. Продукт, запуск і короткий сценарій перевірки описано в [README](../README.md) у корені репозиторію.

| Папка | Що там | Для кого |
| --- | --- | --- |
| [code-freeze/](code-freeze/README.md) | Усе, що викладач перевіряє на фінальному етапі: межі етапу й рішення команди ([spec.md](code-freeze/spec.md)), довідник розробника ([dev-guide.md](code-freeze/dev-guide.md)), демо-сценарій ([demo_script.md](code-freeze/demo_script.md)), [план виступу](code-freeze/presentation_plan.md), [змінні середовища](code-freeze/env-variables.md), [статус MVP за 31 історією](code-freeze/scope-status.md) | Починайте звідси |
| [requirements/](requirements/requirements.md) | Що робить продукт: специфікація MVP, фінальні історії й критерії приймання ([requirements.md](requirements/requirements.md)); наскрізні сценарії ([scenarios/](requirements/scenarios/)) | Вимоги |
| [architecture/](architecture/) | Як побудовано: [архітектурні рішення (ADR)](architecture/adr/) і контракти — [схема даних](architecture/contracts/data_model.md), [API](architecture/contracts/api_spec.md), [формат помилок](architecture/contracts/error_format.md) | Розробка |
| [testing/](testing/) | Як перевірено: [тестова стратегія](testing/testing-strategy.md) і [звіт про тестування](testing/testing-report.md) | Якість |
| [early-stages/](early-stages/project-background.md) | Матеріали перших етапів курсу: [передісторія проєкту](early-stages/project-background.md), [контекст](early-stages/project_context.md), [зведення етапів](early-stages/project_digest.md), [технічний аналіз вимог](early-stages/requirements_digest.md). Історія проєкту, не для оцінювання | Лише для довідки |

Поза `docs/` у корені репозиторію лежать:

- [prompts/](../prompts/) — збережені промпти етапів роботи, результати ШІ-рев'ю й записи про виправлення;
- [results/](../results/) — результати аналізу, історії й критерії приймання перших етапів;
- [AGENTS.md](../AGENTS.md) і [CLAUDE.md](../CLAUDE.md) — інструкції для ШІ-асистентів.
