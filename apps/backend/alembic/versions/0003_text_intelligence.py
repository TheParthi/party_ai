"""text intelligence"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('preferences', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False))
    op.add_column('conversations', sa.Column('summary', sa.Text(), nullable=True))
    op.add_column('conversations', sa.Column('summary_through', sa.Integer(), server_default='0', nullable=False))
    op.add_column('conversation_messages', sa.Column('task_type', sa.String(length=32), nullable=True))
    op.create_check_constraint('tasktype_valid', 'conversation_messages', "task_type IN ('GENERAL_TEXT', 'CODING', 'IMAGE', 'MEETING_STT', 'RESUME')")
    op.add_column('conversation_messages', sa.Column('details', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column('usage_records', sa.Column('category', sa.String(length=40), nullable=True))
    op.add_column('usage_records', sa.Column('prompt_template', sa.String(length=60), nullable=True))


def downgrade() -> None:
    op.drop_column('usage_records', 'prompt_template')
    op.drop_column('usage_records', 'category')
    op.drop_column('conversation_messages', 'details')
    op.drop_column('conversation_messages', 'task_type')
    op.drop_column('conversations', 'summary_through')
    op.drop_column('conversations', 'summary')
    op.drop_column('users', 'preferences')
