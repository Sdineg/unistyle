"""Drop the unused project_bibliography link table.

Project bibliographies are stored in the Markdown ``:::bib`` block, while the
personal ``bibliography_sources`` library is kept.

Revision ID: 0002_drop_project_bibliography
Revises: 0001_initial_schema
Create Date: 2026-11-26
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_drop_project_bibliography"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_table("project_bibliography")


def downgrade() -> None:
    op.create_table(
        "project_bibliography",
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_id"], ["bibliography_sources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("project_id", "source_id"),
    )
