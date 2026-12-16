# AGENTS.md

Инструкции для агентных сессий (OpenCode и др.), работающих в этом репозитории.

## Что это

Переносимая сборка модифицированного Claude Code CLI на Bun: GPT — через локальный mux-шлюз (авторизация Codex), GLM — через ключ Z.ai. `source/` — исходники самого CLI (один пакет, не монорепо), корневые скрипты — обвязка запуска. Общение и документация — на русском; коммиты — conventional (`feat:` / `fix:` / `docs:` / `test:`).

## Граница изменений: только этот проект

Все правки делаются в файлах этого репозитория. **Не изменяйте конфигурацию агентов и внешние пользовательские файлы**: `~/.claude/` (settings.json, плагины ECC), `~/.config/opencode/`, `~/.codex/`, `~/.local/share/claude-cli-portable/` (ключи, состояние mux). Поведение CLI меняется кодом в `source/`, а не правкой настроек на машине пользователя. Пример: отключение атрибуции `Co-Authored-By` реализовано дефолтом в `source/utils/attribution.ts`, а не флагом в `~/.claude/settings.json`.

## Команды

- Установка: `./install.sh` (Bun 1.3+, `rg`, curl, python3, `shasum`; ставит зависимости в `source/` через `bun.lock` и mux с проверкой SHA-256).
- Запуск: `./claude-portable` — сам поднимет mux в фоне, если шлюз `127.0.0.1:18766` не работает. Стоп mux: `pkill claude-code-mux`.
- Изолированный запуск для разработки: `./claude-portable --isolate` — конфиг CLI в `.isolate/` (CLAUDE_CONFIG_DIR), глобальные `~/.claude*` не читаются и не меняются; `.isolate/` не коммитится.
- Дымовая проверка: `./claude-portable --version`; полные проверки `-p 'Ответь ровно OK'` для `gpt-*` и `glm-5.4` — в README.md, раздел «Проверка» (расходуют квоту; GLM может вернуть 429).
- Тесты: из `source/` — `bun test` (все) или `bun test utils/attribution.test.ts` (один файл). Линтера, typecheck-конфигурации и CI нет; не выдумывайте их.

## Тонкости тестов

- `cc-oss-features` и `@ant/*` — не npm-пакеты: это `paths`-алиасы из `source/tsconfig.json` на локальные файлы/стабы. Bun резолвит их нативно, Node — нет.
- Тесты, задевающие настройки или модель, обязаны:
  - выставить `CLAUDE_CONFIG_DIR` во временный каталог **до** импортов (изоляция от реального `~/.claude`; envUtils мемоизирует по значению переменной);
  - задать плейсхолдер `ANTHROPIC_API_KEY` — в `NODE_ENV=test` auth-слой (`source/utils/auth.ts`) выбрасывает ошибку без кредов; сети при этом нет;
  - между записями настроек вызывать `resetSettingsCache()` из `source/utils/settings/settingsCache.js`.

## Git

- Remotes: `origin` = kuleshov01/claude-cli-portable (апстрим), `fork` = Vatai1/claude-cli-portable (SSH). PR-ветки (например `connect-command`) трекают fork.
- Одна ветка — один топик: не подмешивайте посторонние коммиты в ветку, предназначенную для PR.
- Не добавляйте `Co-Authored-By: Claude…` в сообщения коммитов — атрибуция по дефолту отключена.
- `.opencode/` — артефакты сессий OpenCode: не коммитить и не изменять.
- Не пушить и не форсить на remote без явного запроса пользователя.
- Секреты всегда вне репо: ключ GLM — `~/.local/share/claude-cli-portable/env` (0600) или `GLM_ZAI_CODING_PLAN_KEY`; вход Codex — `~/.codex/auth.json`. `.env*` уже в `.gitignore`.

## Рантайм-обвязка

- Вход запуска: `./claude-portable` → `bun run source/claude-oss.tsx` → `source/entrypoints/cli.tsx`.
- Launcher экспортирует: `ANTHROPIC_BASE_URL` (Z.ai), `ANTHROPIC_MODEL` = `glm-5.4` (переопределяется `GLM_MODEL`), `CLAUDE_CODE_CODEX_MODELS` (каталог GPT из шлюза), `USE_BUILTIN_RIPGREP=0` (нужен системный `rg`).
- Прокси задаётся **до** запуска (mux наследует окружение); `NO_PROXY=127.0.0.1,localhost`.
- Обновление каталога моделей: `update-models.py` требует новой сессии; `/connect` (r) внутри CLI и launcher — нет.
