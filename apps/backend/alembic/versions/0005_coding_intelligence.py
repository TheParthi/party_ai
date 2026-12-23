"""coding intelligence"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('conversation_messages', sa.Column('code_checks', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False))
    op.add_column('usage_records', sa.Column('language', sa.String(length=40), nullable=True))
    op.add_column('usage_records', sa.Column('code_check', sa.String(length=32), nullable=True))
    op.create_check_constraint('codecheckstatus_valid', 'usage_records', "code_check IN ('SYNTAX_OK', 'SYNTAX_ERROR', 'NOT_CHECKED')")


def downgrade() -> None:
    op.drop_column('usage_records', 'code_check')
    op.drop_column('usage_records', 'language')
    op.drop_column('conversation_messages', 'code_checks')
