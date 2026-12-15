"""Add voluntary per-pool display names and an opt-in prompt.

Revision ID: 0004
Revises: 0003
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE tenants ADD COLUMN display_name_prompt_enabled BOOLEAN NOT NULL DEFAULT false")
    op.execute("""
        ALTER TABLE tenant_members
          ADD COLUMN display_name VARCHAR(40),
          ADD COLUMN display_name_prompt_dismissed BOOLEAN NOT NULL DEFAULT false
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE tenant_members
          DROP COLUMN display_name_prompt_dismissed,
          DROP COLUMN display_name
    """)
    op.execute("ALTER TABLE tenants DROP COLUMN display_name_prompt_enabled")
