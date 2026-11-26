"""Idempotent database seed script creating roles and, optionally, demo accounts/project."""

import asyncio

from sqlalchemy import select

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.defaults import DEFAULT_STO_MARKDOWN, build_title_config_for_user
from app.models import BibliographySource, Project, Role, User
from app.security import hash_password


async def seed_database() -> None:
    settings = get_settings()

    async with AsyncSessionLocal() as db:
        # 1. Roles are required for the application to function.
        existing_roles = (await db.execute(select(Role))).scalars().all()
        role_map = {r.code: r for r in existing_roles}

        if "student" not in role_map:
            student_role = Role(code="student", name="Студент")
            db.add(student_role)
            await db.flush()
            role_map["student"] = student_role

        if "admin" not in role_map:
            admin_role = Role(code="admin", name="Администратор")
            db.add(admin_role)
            await db.flush()
            role_map["admin"] = admin_role

        if settings.SEED_DEMO:
            # 2. Test student account with a sample project and personal bibliography library.
            student_res = await db.execute(select(User).where(User.email == "student@ssau.ru"))
            student = student_res.scalar_one_or_none()
            if not student:
                student = User(
                    email="student@ssau.ru",
                    password_hash=hash_password("Student123!"),
                    full_name="Иванов Иван Иванович",
                    student_group="6401-010302D",
                    institute="Институт информатики и кибернетики",
                    faculty="Факультет информатики",
                    department="Кафедра программных систем",
                    role_id=role_map["student"].id,
                    is_active=True,
                )
                db.add(student)
                await db.flush()

                # Create sample STO SGAU project for test student
                demo_title_cfg = build_title_config_for_user(
                    full_name=student.full_name,
                    student_group=student.student_group,
                    institute=student.institute,
                    faculty=student.faculty,
                    department=student.department,
                )
                demo_project = Project(
                    owner_id=student.id,
                    title="Курсовая работа: Конструктор документов СТО СГАУ",
                    work_type="КУРСОВАЯ РАБОТА",
                    markdown_content=DEFAULT_STO_MARKDOWN,
                    title_page_config=demo_title_cfg,
                    use_uploaded_title=False,
                )
                db.add(demo_project)
                await db.flush()

                # Seed sample bibliography entries in student's personal library
                src1 = BibliographySource(
                    owner_id=student.id,
                    cite_key="stosgau2018",
                    source_type="gost",
                    gost_number="СТО СГАУ 02068410-004-2018",
                    title="Общие требования к учебным текстовым документам",
                    city="Самара",
                    publisher="Самар. ун-т",
                    year="2019",
                    pages="37",
                )
                src2 = BibliographySource(
                    owner_id=student.id,
                    cite_key="milchin2003",
                    source_type="book",
                    authors="Мильчин А. Э., Чельцова Л. К.",
                    title="Справочник издателя и автора. Редакционно-издательское оформление издания",
                    city="М.",
                    publisher="ОЛМА-Пресс",
                    year="2003",
                    pages="800",
                )
                db.add_all([src1, src2])
                await db.flush()

            # 3. Test admin account
            admin_res = await db.execute(select(User).where(User.email == "admin@ssau.ru"))
            admin = admin_res.scalar_one_or_none()
            if not admin:
                admin = User(
                    email="admin@ssau.ru",
                    password_hash=hash_password("Admin123!"),
                    full_name="Администратор Системы",
                    student_group=None,
                    institute="Самарский университет",
                    faculty=None,
                    department="Отдел цифровизации",
                    role_id=role_map["admin"].id,
                    is_active=True,
                )
                db.add(admin)

        await db.commit()


if __name__ == "__main__":
    asyncio.run(seed_database())
