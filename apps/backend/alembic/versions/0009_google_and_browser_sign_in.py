"""google and browser sign in"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("users", "password_hash", existing_type=sa.String(length=255), nullable=True)
    op.add_column("users", sa.Column("google_id", sa.String(length=255), nullable=True))
    op.create_unique_constraint(op.f("uq_users_google_id"), "users", ["google_id"])
    op.create_table(
        "browser_sign_ins",
        sa.Column("client", sa.String(length=32), nullable=False),
        sa.Column("code", sa.String(length=8), nullable=False),
        sa.Column("secret_hash", sa.LargeBinary(length=32), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "client IN ('web', 'website', 'extension', 'desktop')", name=op.f("ck_browser_sign_ins_client_valid")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_browser_sign_ins_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_browser_sign_ins")),
        sa.UniqueConstraint("secret_hash", name=op.f("uq_browser_sign_ins_secret_hash")),
    )


def downgrade() -> None:
    op.drop_table("browser_sign_ins")
    op.drop_constraint(op.f("uq_users_google_id"), "users", type_="unique")
    op.drop_column("users", "google_id")
    # Not a hash of anything: nobody can sign in with it, but a forgotten password can be replaced.
    op.execute("UPDATE users SET password_hash = '!' WHERE password_hash IS NULL")
    op.alter_column("users", "password_hash", existing_type=sa.String(length=255), nullable=False)
