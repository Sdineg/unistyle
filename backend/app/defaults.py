"""Default STO SGAU 02068410-004-2018 title page configuration and demo Markdown."""

from copy import deepcopy


from app.services.sto_parser import format_person_name

DEFAULT_TITLE_PAGE_CONFIG: dict = {
    "enabled": True,
    "useUploadedDocx": False,
    "uploadedFileName": None,
    "uploadedHtmlPreview": None,
    "ministry": "МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ",
    "university": (
        "ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ АВТОНОМНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ "
        "ВЫСШЕГО ОБРАЗОВАНИЯ\n"
        "«САМАРСКИЙ НАЦИОНАЛЬНЫЙ ИССЛЕДОВАТЕЛЬСКИЙ УНИВЕРСИТЕТ\n"
        "ИМЕНИ АКАДЕМИКА С. П. КОРОЛЕВА»\n"
        "(Самарский университет)"
    ),
    "institute": "Институт информатики и кибернетики",
    "faculty": "",
    "department": "Кафедра программных систем",
    "workType": "КУРСОВАЯ РАБОТА",
    "direction": "по направлению подготовки 09.03.04 Программная инженерия",
    "educationLevel": "(уровень бакалавриата)",
    "profile": "направленность (профиль) «Разработка программно-информационных систем»",
    "topic": "Разработка веб-сервиса автоматического форматирования текстовых документов по стандарту СТО 02068410-004-2018",
    "studentName": "И. И. Иванов",
    "studentGroup": "6401-010302D",
    "supervisorName": "П. П. Петров",
    "supervisorTitle": "канд. техн. наук, доцент",
    "consultantName": "",
    "normocontrolName": "",
    "city": "Самара",
    "year": "2026",
}


def build_title_config_for_user(
    full_name: str | None = None,
    student_group: str | None = None,
    institute: str | None = None,
    faculty: str | None = None,
    department: str | None = None,
    topic: str | None = None,
    work_type: str | None = None,
) -> dict:
    """Create a STO SGAU title page configuration pre-filled from the student's profile."""
    cfg = deepcopy(DEFAULT_TITLE_PAGE_CONFIG)
    if full_name:
        cfg["studentName"] = format_person_name(full_name, "initials-first")
    if student_group:
        cfg["studentGroup"] = student_group
    if institute is not None:
        cfg["institute"] = institute.strip() if institute else ""
    # Never fall back to a placeholder faculty when the user's profile leaves it empty.
    cfg["faculty"] = faculty.strip() if faculty else ""
    if department is not None:
        cfg["department"] = department.strip() if department else ""
    if topic:
        cfg["topic"] = topic
    if work_type:
        cfg["workType"] = work_type
    return cfg


DEFAULT_STO_MARKDOWN = """# РЕФЕРАТ

Пояснительная записка: 18 с., 1 рисунок, 1 таблица, 8 источников, 1 приложение.

СТАНДАРТ ОРГАНИЗАЦИИ, АВТОМАТИЗАЦИЯ ОФОРМЛЕНИЯ, ТЕКСТОВЫЙ ДОКУМЕНТ, MARKDOWN, ЭКСПОРТ DOCX, САМАРСКИЙ УНИВЕРСИТЕТ

Объектом разработки является веб-сервис подготовки учебных текстовых документов.

Цель работы – автоматизация приведения текстовых материалов к требованиям стандарта организации СТО 02068410-004-2018 с последующим экспортом в форматы DOCX и PDF.

:::toc

# ВВЕДЕНИЕ

Актуальность темы обусловлена необходимостью снижения трудозатрат студентов при оформлении пояснительных записок к курсовым и выпускным квалификационным работам. Оформление учебных текстовых документов в Самарском университете регламентируется стандартом организации СТО 02068410-004-2018 [@stosgau2018] с учётом правил библиографического описания [@gost70100] и редакционно-издательских нормативов [@milchin2003].

Целью настоящей работы является проектирование и реализация веб-сервиса автоматизированного форматирования Markdown-текста в документ стандарта СТО 02068410-004-2018 с сохранением готовых результатов в личном кабинете пользователя [@krylova2010].

Для достижения поставленной цели требуется решить следующие задачи:
а) выполнить анализ требований СТО 02068410-004-2018 к структуре и оформлению документов;
б) разработать программные модули разбора и валидации расширенной разметки Markdown:
  1) проверка заголовков разделов и структурных элементов;
  2) контроль оформления многоуровневых перечислений, таблиц и иллюстраций;
в) реализовать серверную генерацию документов DOCX и PDF-превью в изолированном личном кабинете студента.

# Анализ требований стандарта СТО 02068410-004-2018

## Общие требования к оформлению текста

Согласно пунктам 3.1 и 3.2 стандарта СТО 02068410-004-2018, учебный текстовый документ выполняется на листах белой бумаги формата А4 с использованием шрифта Times New Roman (кегль 12–14 pt), полуторным межстрочным интервалом и выравниванием по ширине страницы. Абзацный отступ составляет 1,25 см. Размеры полей: левое – 30 мм, правое – 15 мм, верхнее и нижнее – 20 мм.

Нумерация страниц является сквозной и проставляется арабскими цифрами в середине нижней части листа без точки. Титульный лист включают в общую нумерацию страниц, но номер на нем не проставляют [@stosgau2018]. Современные методы автоматизированного анализа текстовых и биомедицинских данных показывают важность строгой стандартизации представления результатов [@khazova2026; @gaidel2018].

## Сравнение способов подготовки учебных документов

В таблице 1 приведено сопоставление традиционного ручного редактирования и разработанного конструктора документов.

:::table [title="Сравнение способов подготовки учебных текстовых документов", widths="30%,35%,35%", size="12"]
Критерий сравнения, Ручное оформление в Word, Конструктор СниуДок
Контроль отступов и полей, Ручная настройка каждого стиля, Автоматически по СТО 02068410-004-2018
Нумерация таблиц и рисунков, Ручное обновление перекрестных ссылок, Сквозная автонумерация при сборке
Проверка перечислений и знаков, Поиск ошибок вручную, Встроенный валидатор и автоисправление
Формат итогового файла, Только локальный DOCX, DOCX + PDF-просмотр + архив Markdown
:::

# Архитектура и математическое обеспечение сервиса

## Модель оценки соответствия документа стандарту

Интегральный показатель корректности оформления документа вычисляется по следующей формуле:

$$ Q = 100 \\cdot \\left(1 - \\sum_{i=1}^{n} w_i \\cdot \\frac{e_i}{N_{total}}\\right) $$

где $w_i$ – весовой коэффициент значимости нарушения правила $i$; $e_i$ – число зафиксированных нарушений типа $i$; $N_{total}$ – общее количество структурных блоков документа. Подобный подход к количественной оценке качества широко применяется в интеллектуальных системах анализа [@wang2024; @alzaiti2023].

## Схема конвейера обработки документа

На рисунке 1 показана общая схема преобразования входного Markdown-текста в готовый документ формата DOCX и PDF-превью.

![Схема конвейера обработки и экспорта учебного документа](data:image/png;base64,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)

В соответствии с рисунком 1 исходный текст проходит этап лексического разбора, затем формируется документ DOCX с подстановкой титульного листа и выполняется конвертация в PDF для быстрого просмотра в личном кабинете.

# ЗАКЛЮЧЕНИЕ

В ходе работы спроектирован и реализован веб-сервис автоматического оформления учебных текстовых документов по требованиям СТО 02068410-004-2018. Применение API-first архитектуры с FastAPI и PostgreSQL обеспечивает надежное хранение проектов студентов, загрузку иллюстраций и титульных листов, а также доступ к готовым файлам DOCX и PDF в личном кабинете.

:::bib
- key: stosgau2018
  type: gost
  gostNumber: СТО СГАУ 02068410-004-2018
  title: Общие требования к учебным текстовым документам
  city: Самара
  publisher: Самар. ун-т
  year: 2019
  pages: 37

- key: gost70100
  type: gost
  gostNumber: ГОСТ Р 7.0.100-2018
  title: Система стандартов по информации, библиотечному и издательскому делу. Библиографическая запись. Библиографическое описание. Общие требования и правила составления
  city: М.
  publisher: Стандартинформ
  year: 2018
  pages: 124

- key: milchin2003
  type: book
  authors: Мильчин А. Э., Чельцова Л. К.
  title: Справочник издателя и автора. Редакционно-издательское оформление издания
  city: М.
  publisher: ОЛМА-Пресс
  year: 2003
  pages: 800

- key: krylova2010
  type: web
  authors: Крылова В. С., Григорьевская С. М., Кичигина Е. Ю.
  title: Библиографическое описание документа. Общие требования и правила составления
  url: http://www.lib.tsu.ru/win/produkzija/metodichka/1.html
  accessDate: 10.05.2026

- key: khazova2026
  type: article
  authors: Хазова Е. В., Шулаева П. А., Савзиханова Р. Р., Малкова М. И.
  title: Интеграция технологий искусственного интеллекта в анализ электрокардиограммы: современные тенденции и перспективы
  journal: Российский кардиологический журнал
  year: 2026
  volume: 31
  issue: 2S
  pages: 6835
  doi: 10.15829/1560-4071-2026-6835

- key: gaidel2018
  type: article
  authors: Гайдель А. В., Храмов А. Г., Капишников А. В., Пышкина Ю. С., Колсанов А. В.
  title: Метод анализа динамических изображений нефросцинтиграфии
  journal: Компьютерная оптика
  year: 2018
  volume: 42
  issue: 4
  pages: 688–694
  doi: 10.18287/2412-6179-2018-42-4-688-694

- key: wang2024
  type: article
  authors: Wang J., Wu M., Ruan X., Chen L.
  title: Simultaneous segmentation and classification of 99mTc-DMSA renal scintigraphic images with a deep learning approach
  journal: EJNMMI Reports
  year: 2024
  volume: 8
  issue: 1
  pages: 35
  doi: 10.1186/s41824-024-00223-7
  url: https://link.springer.com/article/10.1186/s41824-024-00223-7
  accessDate: 18.11.2026

- key: alzaiti2023
  type: article
  authors: Al-Zaiti S. S., Martin-Gill C., Zègre-Hemsey J. K., Bouzid Z., Faramand Z.
  title: Machine learning for ECG diagnosis and risk stratification of occlusion myocardial infarction
  journal: Nature Medicine
  year: 2023
  volume: 29
  issue: 7
  pages: 1804–1813
  doi: 10.1038/s41591-023-02396-3
  url: https://www.nature.com/articles/s41591-023-02396-3
  accessDate: 18.11.2026
:::

:::appendix [type="справочное", title="Краткая памятка по синтаксису разметки"]
Для вставки таблиц используется блок :::table с параметрами title, widths и size.
Для библиографии предусмотрен блок :::bib с ключами формата ГОСТ 7.1-2003 и ссылками вида [@key].
Для формул применяются стандартные конструкции LaTeX с автоматической нумерацией справа.
:::
"""
