# Handoff: unistyle / СниуДок

Дата: 2026-11-26  
Репозиторий: `D:\git_projects\unistyle`  
Ветка: `feat/code-polish`  
База: `main` = `c723beb` (она же `origin/main`)  
Публикация: `origin/feat/code-polish` существует на `f96e131` (пуш/переименование выполнены пользователем). Локальный handoff-коммит (`HEAD`) **не запушен**; в этой сессии `git push` не выполнялся.

Этот файл — контекст для продолжения работы на другой машине. Он описывает, что это за проект, что уже сделано, какие коммиты есть, как проверить и что осталось.

---

## 1. Кратко о проекте

Полностековый веб-сервис **«СниуДок»** для оформления учебных текстовых документов по стандарту **СТО СГАУ 02068410-004-2018** (Самарский университет).

- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS, KaTeX, `docx`, `mammoth`.
- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2 async, PostgreSQL 16, Alembic.
- **Документы:** `python-docx`, `docxcompose`, `latex2mathml`, LibreOffice headless, `pypdf`, `cairosvg`, `defusedxml`.
- **Инфраструктура:** Docker Compose: `sniudoc_db`, `sniudoc_backend`, `sniudoc_frontend`; nginx.
- **Возможности:** гостевой Markdown-редактор, предпросмотр А4, линтер/автофикс СТО, таблицы CSV, формулы LaTeX, библиография ГОСТ 7.1-2003, титульник, DOCX/PDF/ZIP/MD, личный кабинет, роли `student`/`admin`.

Репозиторий на GitHub (`Sdineg/unistyle`) при попытке открыть публично отдавал **404/private**, поэтому Issues/PR с GitHub не анализировались. В локальном клоне были только `main` и два merged PR (`#1 fix/docker-startup`, `#2 docs/readme-deployment-guide`).

---

## 2. Состояние Git

Базовая ветка `main` не тронута. Все изменения — в локальной ветке:

```text
feat/code-polish
```

Коммиты (Conventional Commits):

| Хеш | Сообщение |
|---|---|
| `50b09d4` | `feat(parser): harden STO Markdown and autofix rules` |
| `52bd558` | `feat(docx): add SVG support and robust title page export` |
| `00db8f6` | `chore(db): remove unused project bibliography table` |
| `df2dac1` | `feat(security): harden auth, uploads and API exposure` |
| `81f6c02` | `feat(ui): add server-backed validation and safer editor workflows` |
| `5111358` | `chore(deploy): run services unprivileged and harden nginx` |
| `fda9333` | `test: add backend and frontend regression suites` |
| `4a9459b` | `ci: add build, test and Docker image checks` |
| `f96e131` | `docs: document security, testing and deployment` |
| `HEAD` | `docs: add cross-machine handoff notes` (этот файл; локально, не запушен) |

Проверка:

```bash
git switch feat/code-polish
git log --oneline main..HEAD
git status
```

Ветка отслеживает `origin/feat/code-polish` и локально опережает его на 1 коммит (`HEAD`, handoff).  
Позже, если понадобится опубликовать именно handoff-коммит:

```bash
# НЕ выполнять без явного разрешения
git push -u origin feat/sto-sgau-production-hardening
```

### Как перенести на другую машину, если ветка не запушена

Вариант A — скопировать папку целиком, **включая `.git`**.

Вариант B — сделать bundle:

```bash
git bundle create unistyle-handoff.bundle --all
```

На другой машине:

```bash
git clone unistyle-handoff.bundle unistyle
cd unistyle
git switch feat/code-polish
```

---

## 3. Исходный аудит: что было найдено

До изменений были выявлены, в частности:

1. Демо-рисунок был SVG `data:image/svg+xml;utf8`, а DOCX-генераторы понимали только base64 — рисунок пропадал в DOCX.
2. Дефолтные `SECRET_KEY` и демо-аккаунты; не было смены пароля/управления пользователями.
3. Не было тестов и CI.
4. Логика parser/linter/formatter/DOCX дублировалась frontend/backend; `apiLintDocument` не использовался.
5. Таблица `project_bibliography` была мёртвой: библиография хранилась в Markdown `:::bib`.
6. Autosave молча терял ошибки, не было защиты от конфликтов и `localStorage` quota.
7. Загруженный `.docx`-титульник не проверялся на 1 страницу; guest/import расходились с сервером.
8. Linter был недоступен на экранах <1280 px.
9. Автофикс мог ломать имена собственные (`Москва` → `москва`) и заменял запрещённые буквы.
10. Parser/CSV имели edge-cases: `:::`-fence, `#`-ячейки, comment-title, `;`, multiline quotes, дубли подписи таблицы.
11. Пагинация/TOC были приблизительными.
12. Слабая валидация title-config/caption/import.
13. Security/ops: localStorage JWT, отсутствие CSP, root-контейнеры, rate limit, SVG allowlist, MIME mismatch, PDF в память, threadpool, `.dockerignore`, unpinned docs.

---

## 4. Что сделано по пунктам

### 4.1. Parser, CSV, autofix, пагинация

- `backend/app/services/sto_parser.py`
- `backend/app/services/sto_linter.py`
- `src/core/parser.ts`
- `src/core/csvTableParser.ts`
- `src/core/gostFormatter.ts`
- `src/core/gostLinter.ts`
- `src/core/tableCaption.ts`
- `src/components/Modals/TableModal.tsx`
- `src/types/document.ts`

Сделано:

- Закрытие `:::`-блока только точной строкой `:::`, новый opener обрывает незакрытый блок.
- `#`-ячейка в валидной таблице — данные, а не заголовок.
- Comment-title таблицы: `# Название` / `// Название`.
- `formatTableCaption`: `Таблица N` без title, `Таблица N – Название` с title.
- CSV: `,`/`;`, quoted multiline, `5"` не включает multiline.
- Автофикс: whitelist безопасных первых слов; «Москва», «Россия», аббревиатуры не трогаются; запрещённые буквы не заменяются автоматически.
- `estimateBlockLines`/`paginateBlocks`; TOC и номера страниц из `headingPages`; пометка «разбивка ориентировочная».

### 4.2. DOCX, SVG, титульник

- `backend/app/services/data_uri.py`
- `backend/app/services/docx_builder.py`
- `backend/app/services/docx_inspect.py`
- `backend/app/defaults.py`
- `src/data/defaultDocument.ts`
- `src/core/docxExporter.ts`
- `src/core/markdownCleanup.ts`
- `src/components/Modals/ExportModal.tsx`

Сделано:

- Демо-рисунок заменён на PNG base64.
- Поддержка `data:image/...;base64`, `;utf8`, `;charset=utf-8`.
- SVG растеризуется через `cairosvg` (backend) или canvas (frontend).
- Inline SVG санитизируется перед импортом/растеризацией.
- ZIP/import понимают inline base64/utf8.
- Title-DOCX: точная проверка LibreOffice + `pypdf`; fallback `docx_inspect` на `python-docx`; `MAX_TITLE_DOCX_PAGES`.
- Синхронизация `use_uploaded_title` / `useUploadedDocx`; guest/import предупреждают о непереносе титульника.

### 4.3. Безопасность и аккаунты

- `backend/app/config.py`
- `backend/app/main.py`
- `backend/app/rate_limit.py`
- `backend/app/rate_limit_rules.py`
- `backend/app/schemas.py`
- `backend/app/routers/auth.py`
- `backend/app/routers/admin.py`
- `backend/app/routers/assets.py`
- `backend/app/routers/files.py`
- `backend/app/routers/documents.py`
- `backend/app/routers/projects.py`
- `backend/app/services/svg_sanitizer.py`
- `backend/app/services/image_format.py`
- `backend/requirements.txt`
- `.env.example`

Сделано:

- `ENVIRONMENT`, `ALLOW_INSECURE_DEFAULTS`, `SEED_DEMO`.
- Production fail-fast при дефолтном `SECRET_KEY`; warning при `SEED_DEMO=true`/`ENABLE_DOCS=true`.
- Rate limit: auth 10/60, docs 120/60, env-настраиваемый, per-process.
- `ENABLE_DOCS=false` отключает `/docs`, `/redoc`, `/openapi.json`.
- `POST /auth/change-password`; `PATCH /admin/users/{id}` (роль/активность, защита себя).
- SVG allowlist на `defusedxml`: script/style/foreignObject/image/animate/on*/внешние href отклоняются; `url()` только `url(#id)`; `version`/`baseProfile` разрешены.
- Raster MIME определяется по байтам (`image_format.py`), а не по `Content-Type`.
- PDF preview через `FileResponse`; list files/admin users с `limit/offset`; mammoth/PDF-сборка в threadpool.
- `expected_updated_at` → 409; sanitize title-config; лимиты import; cleanup файлов при ошибках; caption ≤255.

### 4.4. База данных

- `backend/app/models.py`
- `backend/app/seed.py`
- `backend/alembic/versions/0002_drop_project_bibliography.py`

Сделано:

- Удалены `ProjectBibliography`, связи и seed-вставки.
- Миграция `0002_drop_project_bibliography` с downgrade.
- Библиография проекта остаётся в Markdown `:::bib`; `bibliography_sources` — личная библиотека.

### 4.5. Frontend UX/autosave

- `src/api/client.ts`
- `src/App.tsx`
- `src/context/AuthContext.tsx`
- `src/components/CabinetView.tsx`
- `src/components/Header.tsx`
- `src/components/LinterPanel.tsx`
- `src/components/PreviewPane.tsx`
- `src/components/Modals/FilePreviewModal.tsx`

Сделано:

- Server lint/autofix для авторизованных, локальный fallback; `apiLintDocument`/`apiAutofixDocument`.
- Autosave: очередь PATCH, `expected_updated_at`, 409 без потери локального текста, keepalive на unload/hidden, flush перед logout, ошибки toast’ом.
- `localStorage` quota обрабатывается.
- Кнопка валидатора на <xl.
- Смена пароля → logout и повторный вход.
- Админка: роль/блокировка, защита своей учётки.
- Ошибки загрузки изображения/скачивания.
- Approximate A4 pagination + caption.

### 4.6. Deploy/security

- `Dockerfile.frontend`
- `docker-compose.yml`
- `nginx.conf`
- `.dockerignore`
- `backend/.dockerignore`
- `backend/Dockerfile`
- `index.html`
- `src/main.tsx`

Сделано:

- Backend non-root `USER app`, `HOME=/tmp`.
- Frontend `nginxinc/nginx-unprivileged`, UID 101, 8080.
- Compose: `read_only`, `cap_drop: ALL`, `no-new-privileges`, tmpfs, лимиты (backend 2g, frontend 128m, db 512m), `3000:8080`, backend `127.0.0.1:8000`.
- nginx: CSP SPA + scoped docs CSP, security headers, HSTS map, gzip, cache, `client_max_body_size 60M`.
- KaTeX CSS/шрифты бандлятся Vite; CDN KaTeX убран.
- `papaparse`/`@types/papaparse` удалены.
- `AUTH_EXPIRED_EVENT` в `client.ts`/`AuthContext`.
- `SECURITY.md`, README §5–6.

---

## 5. Тесты и CI

### Backend

```powershell
$env:PYTHONPATH='backend'
python -B -X utf8 -m unittest discover -s backend/tests -v
```

Ожидается: **100 tests OK** при установленных `defusedxml`, `python-docx`, `Pillow`.  
Без них часть классов skip, но импорт не падает.

### Frontend

```bash
npm ci
npm test
npm run build
```

Ожидается: **76 tests / 7 files**, production build успешен.

### CI

`.github/workflows/ci.yml`:

- backend: Python 3.12, `defusedxml==0.7.1`, `python-docx==1.1.2`, `Pillow==11.0.0`, все 100 тестов;
- frontend: Node 22, `npm ci`, `npm run build`, `npm test`, `npm audit --omit=dev` (report only);
- `docker-build`: сборка backend и frontend образов без push, timeout 30 min.

### Фактические результаты перед коммитами

- Backend: **100 tests OK**.
- Frontend: **76 tests / 7 files passed**.
- `npm run build`: успешно; warning chunk >500 kB.
- `npm ci --dry-run`: lock согласован.
- `git diff --check`: exit 0.
- `npm audit --omit=dev`: 1 low — KaTeX prototype pollution (GHSA-238p-pmpm-9mq7), fix только `katex@0.19.1` (breaking).
- Полный `npm audit` (dev): 7 уязвимостей в Vite/Vitest-цепочке; production-зависимости — только low KaTeX.

---

## 6. Проверка на другой машине

### 6.1. Зависимости

- Docker Desktop + Docker Compose.
- Git.
- Node.js 22 + npm (для локального frontend).
- Python 3.12 (для backend-тестов).
- Свободные порты 3000/8000.

### 6.2. Запуск

```bash
cp .env.example .env
# обязательно поменять SECRET_KEY и пароли для production
docker compose up -d --build
docker compose ps
```

Ожидаемые контейнеры: `sniudoc_db`, `sniudoc_backend`, `sniudoc_frontend`.  
Frontend: `http://localhost:3000`; API/docs: `http://localhost:8000` (только loopback) и `http://localhost:3000/docs` при `ENABLE_DOCS=true`.

### 6.3. Что проверить в Docker runtime

- `nginx -t` внутри frontend-контейнера.
- `docker compose ps` / healthcheck.
- `curl -I` на 3000: CSP/security headers/HSTS.
- PDF-экспорт при `read_only` + `tmpfs` + non-root.
- Загрузку SVG/PNG/JPEG/WebP, особенно SVG с `version`/`style`/`foreignObject`.
- Загрузку title-DOCX (1 страница и 2 страницы).
- `ENABLE_DOCS=false`: `/docs` → 404.
- Rate limit: серия POST на `/auth/login`.
- 409-autosave в двух вкладках.
- Смену пароля и logout.
- `storage_data` volume: если он создан старой root-версией, может потребоваться `chown -R app:app` или пересоздание.

---

## 7. Важные env-переменные

См. `.env.example`.

- `ENVIRONMENT=development|production`
- `SEED_DEMO=true|false`
- `ALLOW_INSECURE_DEFAULTS=false`
- `SECRET_KEY=...`
- `ENABLE_DOCS=true|false`
- `RATE_LIMIT_ENABLED`, `RATE_LIMIT_AUTH_*`, `RATE_LIMIT_DOCUMENTS_*`
- `TRUST_PROXY_HEADERS=true` только за доверенным nginx
- `CORS_ORIGINS`
- `STORAGE_DIR=/app/storage`
- `LIBREOFFICE_BIN=soffice`
- `MAX_ASSET_SIZE_BYTES=15728640`
- `MAX_IMPORT_TOTAL_BYTES=52428800`
- `MAX_TITLE_CONFIG_BYTES=200000`
- `MAX_TITLE_DOCX_PAGES=1`

Production checklist: TLS, случайный `SECRET_KEY`, `SEED_DEMO=false`, `ENABLE_DOCS=false`, смена демо-паролей, точный `CORS_ORIGINS`, `TRUST_PROXY_HEADERS` только за прокси, бэкапы `postgres_data`/`storage_data`, не публиковать 8000.

---

## 8. Известные ограничения и следующие шаги

1. **Docker/nginx/LibreOffice/PDF runtime не проверены** на исходной машине — Docker отсутствовал. Нужен первый `docker compose build/up` и проверка healthcheck/PDF/CSP.
2. **Нет E2E/API-тестов** для 409-autosave, rate-limit middleware, `ENABLE_DOCS=false`, admin UI, смены пароля, пагинации.
3. **Rate limit per-process**; при нескольких uvicorn workers/репликах нужен nginx `limit_req` или Redis.
4. **KaTeX low advisory**; dev-зависимости имеют 7 уязвимостей (Vite/Vitest), production — только low KaTeX.
5. **SVG strictness**: `style`, `foreignObject`, `image`, внешние `use` отклоняются; сложные Inkscape-файлы нужно упрощать.
6. **`docx_inspect` fallback** может завысить число страниц (section/page-break) → редкий ложный 400 в dev без LibreOffice.
7. **Access-токен после смены пароля** живёт до истечения `ACCESS_TOKEN_EXPIRE_MINUTES`; refresh-сессии отозваны, UI делает logout. Blocklist access-токенов нет.
8. **JWT в localStorage** — XSS-риск; CSP/санитайзеры снижают, но не устраняют.
9. **Пагинация предпросмотра приблизительная**; API `files`/`admin/users` по умолчанию 100 записей, UI-пагинации нет.
10. **`SECURITY.md`** содержит placeholder `security@example.com`; заменить.
11. **Bundle >500 kB** — warning, не ошибка.
12. **Ветка имеет `origin/feat/code-polish`** на `f96e131` (пуш выполнен пользователем). Локальный `HEAD` (handoff) не запушен; не пушить без явного разрешения.

---

## 9. Полезные команды

```bash
# состояние
git status
git log --oneline --decorate --graph -12
git log --oneline main..HEAD

# backend tests
cd backend
PYTHONPATH=. python -B -X utf8 -m unittest discover -s tests -v

# frontend
npm ci
npm test
npm run build

# поиск проблем
git diff --check
npm audit --omit=dev
```

---

## 10. Что не делать без отдельного решения

- Не пушить ветку и не открывать PR без явного разрешения.
- Не менять `main` напрямую.
- Не включать `SEED_DEMO=true`/`ENABLE_DOCS=true` в production.
- Не использовать дефолтный `SECRET_KEY`.
- Не отключать SVG allowlist ради «удобства» — это осознанная security-граница.
- Не убирать `expected_updated_at`: это защита от потери правок в двух вкладках.

---

## 11. Хронология диалога

1. **Запрос:** открыть и внимательно изучить GitHub-страницу `https://github.com/Sdineg/unistyle` — PR, issues, commits, всё.  
   **Результат:** страница отдаёт 404/private; в публичном профиле `Sdineg` только `AI-for-Sudoku`, `CompMath-Python`, `OOP-Java-2course`; GitHub Issues/PR недоступны. Пользователь дал локальную копию `D:\git_projects\unistyle`.

2. **Первичный аудит:** изучены 76 файлов, 8 коммитов, Docker, backend, frontend, README. Найдены проблемы 1–13 и отдельный блок security/ops. Сформирован подробный отчёт с приоритетами P0/P1/P2.

3. **Запрос:** локально исправить пункты 1–7, 9–13 (сначала вариант изменения, потом само изменение), ничего не коммитить.  
   **Результат:** создан план по каждому пункту; начата реализация.

4. **Запрос:** запустить трёх senior-субагентов, которые по плану пишут код, советуются, ищут и исправляют баги до устранения; затем выполнить security/ops и запустить ещё трёх субагентов по тому же циклу; в конце — проверка соответствия.  
   **Результат:**  
   - A — backend; B — frontend; C — tests/CI/audit.  
   - C нашёл 7 интеграционных дефектов; A/B/D исправили.  
   - D — backend security/ops; E — deploy/frontend security; F — docs/CI/final audit.  
   - F нашёл ещё 2 дефекта (inline SVG без санитайзера, MIME mismatch); A/D исправили.  
   - Финальные прогоны: **100 backend, 76 frontend, build OK**.

5. **Запрос:** создать новую ветку от `main`, перенести изменения и закоммитить порционно по Conventional Commits, с короткими телами.  
   **Результат:** ветка `feat/sto-sgau-production-hardening` (позже переименована пользователем), 9 логических коммитов.

6. **Запрос:** не публиковать на GitHub, оставить локально.  
   **Результат:** push из этой сессии не выполнялся. Позже пользователь сам переименовал ветку в `feat/code-polish` и запушил `f96e131`; локальный handoff-коммит остался ahead 1.

7. **Запрос:** предложить более живые названия ветки в стиле кода.  
   **Результат:** предложены варианты; рекомендован `feat/make-unistyle-production-ready`; фактическая ветка пользователя — `feat/code-polish`.

8. **Запрос:** составить файл со всем контекстом диалога для продолжения на другой машине.  
   **Результат:** этот `HANDOFF.md`.

---

## 12. Окружение исходной машины

- **ОС:** Windows, PowerShell.
- **Репозиторий:** `D:\git_projects\unistyle`.
- **Git:** 2.45.1.windows.1; user `Nickolay <karikh.nickolay@icloud.com>`.
- **Python:** 3.12.10.
  - Установлены: `Pillow 13.0.0`, `defusedxml 0.7.1`, `python-docx` (использовался тестами), `pytest` — нет.
  - Не установлены/не запускались: FastAPI, SQLAlchemy, asyncpg, LibreOffice runtime.
- **Node:** системного Node/npm нет; использовался portable:
  - `C:\Users\1\AppData\Local\Temp\opencode\node\node-v22.14.0-win-x64\node.exe`
  - `npm.cmd` оттуда же; npm 10.9.2.
  - Для запуска нужно добавить каталог в `PATH`.
- **Docker:** отсутствует (`docker --version` → CommandNotFoundException); Docker/Compose/nginx/LibreOffice/PDF runtime не проверялись.
- **`node_modules`:** установлены; `dist` собран; оба в `.gitignore`.
- **Статическая проверка nginx:** `crossplane` (0 ошибок).
- **Статическая проверка compose:** PyYAML (`yaml.safe_load`), 3 сервиса.
- **`npm audit --omit=dev`:** 1 low — KaTeX prototype pollution (GHSA-238p-pmpm-9mq7), fix `katex@0.19.1` breaking.
- **Полный `npm audit`:** 7 уязвимостей в dev-цепочке Vite/Vitest; production — только low KaTeX.
- **Bundle:** `vite build` предупреждает о chunk >500 kB; не ошибка.

---

## 13. Журнал найденных и исправленных багов

### Найдено C (первый аудит интеграции)

1. **`#`-ячейка в валидной таблице** обрезалась fence-логикой.  
   Исправлено A/B: `#` останавливает блок только при отсутствии валидного `:::`; добавлены тесты.
2. **Comment-title таблицы** поддерживался frontend, но не backend.  
   Исправлено A/B: `# Название`/`// Название` — explicit title; `titleExplicit`.
3. **Дубль подписи таблицы**: `Таблица 1 – Таблица 1`.  
   Исправлено A/B: `formatTableCaption`/`format_table_caption`; без title — только `Таблица N`.
4. **Rate-limit env игнорировался** (хардкод 10/60 и 120/60).  
   Исправлено D: `rate_limit_rules.py`, значения из `Settings`, fallback при неположительных значениях.
5. **Inline base64 data URI с текстом вокруг** не извлекался.  
   Исправлено A: `MARKDOWN_DATA_IMAGE_BASE64_RE` + `iter_markdown_data_images`, import/ZIP.
6. **Смена пароля не завершала текущую сессию.**  
   Исправлено B: после успеха UI делает logout и просит войти заново; refresh-сессии отозваны backend.
7. **Title-DOCX требовал LibreOffice** даже в dev.  
   Исправлено D: точная проверка LibreOffice+pypdf, fallback `docx_inspect` на python-docx.

### Найдено F (финальный аудит)

8. **Inline/base64 SVG обходил allowlist** при import и DOCX-растеризации.  
   Исправлено A: `sanitize_svg_bytes` перед `save_bytes`/`rasterize_svg_to_png`; при ошибке изображение пропускается/placeholder.
9. **MIME изображения не сверялся с фактическим форматом.**  
   Исправлено D: `image_format.detect_raster_mime`; PNG, отправленный как JPEG, сохраняется как `.png`/`image/png`; имя нормализуется.

### Найдено в ходе ревью A/B

10. `_collect_fenced_lines` останавливался на любом `#`, ломая appendix с заголовками.  
    Исправлено A: `allow_headings` + проверка валидного закрытия/нового opener.
11. Regex `data:image/[^)]+` обрезал SVG на первом `)`.  
    Исправлено A: line-aware + greedy до последней `)`; внутренние `()` сохраняются.
12. `advanceQuoteState` включал multiline на `5"` внутри незакавыченной ячейки.  
    Исправлено B: `atFieldStart`, delimiter-aware.
13. Keepalive-маркер был глобальным и давал ложный 409 между проектами.  
    Исправлено B: `Map<projectId, markdown>`, очистка при load/logout/delete.
14. Пагинация отрывала heading от первого содержательного блока.  
    Исправлено B: `keepHeadingWithFirstBlock`; тест.
15. `ExportModal` regex ломал SVG с `)` и несколькими картинками.  
    Исправлено B: `markdownCleanup.stripEmbeddedImageSources`.
16. Backend/frontend fence-логика расходились.  
    Синхронизировано A/B: exact `:::`, новый opener, `#`-правила, appendix.
17. Backend comment-title/caption/data URI и frontend caption/логout — исправлены в финальных раундах.

---

## 14. Принятые архитектурные решения

- **Демо-рисунок — PNG base64**, а не SVG utf8: гарантированный DOCX без внешнего растеризатора.
- **Inline SVG всегда санитизируется**; это осознанно строже, чем «просто отдать как есть».
- **`project_bibliography` удалена**, а не поддерживается вручную: текущий источник библиографии — Markdown `:::bib`; `bibliography_sources` — личная библиотека.
- **Server lint/autofix — авторитет для авторизованных**, локальный — fallback для offline/guest.
- **Autosave с `expected_updated_at`**; конфликт 409 останавливает autosave, не затирая локальный текст.
- **Rate limit in-memory**; для нескольких воркеров/реплик нужен nginx/Redis.
- **Non-root backend + unprivileged nginx + read_only/tmpfs/cap_drop**; это может потребовать правки прав на старый volume.
- **KaTeX CSS/шрифты бандлятся**; CDN убран.
- **`ENABLE_DOCS` по умолчанию true для dev**, в production рекомендуется false.
- **`SEED_DEMO` по умолчанию true для dev**, в production false.
- **Title-DOCX fallback приблизительный**, production должен иметь LibreOffice.

