# СниуДок — Конструктор учебных текстовых документов (СТО СГАУ 02068410-004-2018)

Веб-сервис для автоматического форматирования Markdown-текста в документы, соответствующие стандарту организации Самарского университета **СТО 02068410-004-2018** «Общие требования к учебным текстовым документам», с экспортом в `.docx`, `.pdf`, `.zip` (Markdown + изображения) и хранением готовых файлов в изолированном личном кабинете студента.

---

## 1. Архитектура проекта (API-first)

Система построена с чётким разделением на Frontend (SPA), Backend (REST API) и реляционную СУБД:

* **Frontend (`src/`, `Dockerfile.frontend`, `nginx.conf`)**:
  * React 18 + TypeScript + Vite + Tailwind CSS.
  * Двухпанельный редактор с мгновенным потоковым предпросмотром страниц формата А4 (поля 30/15/20/20 мм, Times New Roman 14 pt, интервал 1.5, отступ 1,25 см, нумерация страниц снизу по центру).
  * Гостевая песочница доступна сразу при открытии, с возможностью перенести черновик в аккаунт после входа.
  * Личный кабинет: управление проектами и архивом готовых файлов (`.docx`, `.pdf`, `.zip`, `.md`) — **просмотр PDF прямо в браузере**, скачивание и удаление.
* **Backend (`backend/app/`)**:
  * **Python 3.12 + FastAPI** (API-first).
  * Интерактивная документация: **Swagger UI** (`/docs`), **ReDoc** (`/redoc`), схема OpenAPI (`/openapi.json`).
  * Движок генерации `.docx` (`python-docx`, `docxcompose`, конвертация LaTeX → Word OMML, склейка загруженного одностраничного `.docx`-титульника) и конвертация в `.pdf` через **LibreOffice headless**.
  * Валидатор структуры и стилевой корректор по **СТО СГАУ 02068410-004-2018** и **ГОСТ 7.1-2003**.
  * Защищённое файловое хранилище в Docker volume (`/app/storage`) с проверкой владельца на каждом эндпоинте.
* **База данных (`PostgreSQL 16` + `SQLAlchemy 2.0` + `Alembic`)**:
  * Нормализованная схема (3НФ): `roles`, `users`, `refresh_sessions`, `projects`, `project_assets`, `generated_files`, `bibliography_sources`, `project_bibliography`.
  * Индексы для поиска и сортировки, внешние ключи (`Foreign Keys`) с каскадными правилами целостности, RBAC (`student`, `admin`) и строгая изоляция данных пользователей.

---

## 2. Локальный запуск через Docker (одна команда)

Требования: **Docker** и **Docker Compose**.

```bash
docker compose up --build
```

При старте контейнеров автоматически:
1. Поднимется PostgreSQL 16 и пройдёт healthcheck.
2. Выполнятся миграции БД (`alembic upgrade head`).
3. Запустится скрипт инициализации (`python -m app.seed`), создающий роли, тестовые учётные записи и демонстрационный проект по СТО СГАУ.
4. Соберётся и запустится Frontend (Nginx) с проксированием `/api/`, `/docs`, `/redoc`, `/openapi.json`.

### Адреса сервисов после запуска
* **Веб-приложение (Frontend)**: [http://localhost:3000](http://localhost:3000)
* **Swagger UI (интерактивное API)**: [http://localhost:8000/docs](http://localhost:8000/docs) (или [http://localhost:3000/docs](http://localhost:3000/docs))
* **ReDoc**: [http://localhost:8000/redoc](http://localhost:8000/redoc)
* **Healthcheck**: [http://localhost:8000/api/v1/health](http://localhost:8000/api/v1/health)

---

## 3. Роли пользователей и тестовые учётные записи

В системе реализована ролевая модель доступа (**RBAC**) с полной изоляцией пользовательских данных:

| Роль (`code`) | Описание прав | Email | Пароль |
| :--- | :--- | :--- | :--- |
| `student` | Создание/редактирование своих проектов, загрузка изображений и титульных `.docx`, генерация `.docx`/`.pdf`/`.zip`/`.md`, просмотр/скачивание/удаление своих файлов в ЛК | `student@ssau.ru` | `Student123!` |
| `admin` | Все возможности пользователя + доступ к эндпоинтам администрирования (`/api/v1/admin/users`, `/api/v1/admin/stats`) | `admin@ssau.ru` | `Admin123!` |

---

## 4. Примеры основных запросов к API

### Вход и получение JWT-токена
```bash
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "student@ssau.ru", "password": "Student123!"}'
```

### Проверка Markdown по СТО СГАУ 02068410-004-2018
```bash
curl -X POST http://localhost:8000/api/v1/documents/lint \
  -H "Content-Type: application/json" \
  -d '{"markdown": "# Введение.\n\nТекст:\n- Пункт 1"}'
```

### Получение списка проектов (с изоляцией по владельцу)
```bash
curl http://localhost:8000/api/v1/projects \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

### Создание нового проекта
```bash
curl -X POST http://localhost:8000/api/v1/projects \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"title": "Отчет по практике", "work_type": "ОТЧЕТ ПО ПРАКТИКЕ"}'
```

### Загрузка изображения в проект
```bash
curl -X POST http://localhost:8000/api/v1/projects/<PROJECT_ID>/assets/image \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -F "file=@diagram.png" \
  -F "caption=Архитектурная схема сервиса"
```

### Сборка DOCX (+ PDF-превью через LibreOffice) и сохранение в ЛК
```bash
curl -X POST http://localhost:8000/api/v1/projects/<PROJECT_ID>/export \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"format": "docx"}'
```

### Список файлов в Личном кабинете, просмотр, скачивание и удаление
```bash
# Список готовых файлов
curl http://localhost:8000/api/v1/files \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# Скачивание файла
curl -O -J http://localhost:8000/api/v1/files/<FILE_ID>/download \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# Предпросмотр PDF
curl http://localhost:8000/api/v1/files/<FILE_ID>/preview \
  -H "Authorization: Bearer <ACCESS_TOKEN>" --output preview.pdf

# Удаление файла
curl -X DELETE http://localhost:8000/api/v1/files/<FILE_ID> \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

### Выход из аккаунта (отзыв Refresh-сессии)
```bash
curl -X POST http://localhost:8000/api/v1/auth/logout \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"refresh_token": "<REFRESH_TOKEN>"}'
```
