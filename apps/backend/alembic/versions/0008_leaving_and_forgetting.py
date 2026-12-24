"""leaving and forgetting"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("userstatus_valid", "users", type_="check")
    op.create_check_constraint("userstatus_valid", "users", "status IN ('ACTIVE', 'DISABLED', 'DELETED')")
    # The log stays append-only. The one thing that can be done is to take out who a person was.
    op.execute("""
        CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            forgotten audit_logs%ROWTYPE;
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                forgotten := OLD;
                IF NEW.actor_email IS NULL THEN
                    forgotten.actor_email := NULL;
                END IF;
                IF NEW.ip_address IS NULL THEN
                    forgotten.ip_address := NULL;
                END IF;
                IF jsonb_typeof(OLD.details) = 'object' AND NEW.details = OLD.details - 'user' THEN
                    forgotten.details := NEW.details;
                END IF;
                IF NEW IS NOT DISTINCT FROM forgotten THEN
                    RETURN NEW;
                END IF;
            END IF;
            RAISE EXCEPTION 'audit_logs is append-only';
        END $$
    """)


def downgrade() -> None:
    op.execute("""
        CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'audit_logs is append-only';
        END $$
    """)
    op.execute("UPDATE users SET status = 'DISABLED' WHERE status = 'DELETED'")
    op.drop_constraint("userstatus_valid", "users", type_="check")
    op.create_check_constraint("userstatus_valid", "users", "status IN ('ACTIVE', 'DISABLED')")
