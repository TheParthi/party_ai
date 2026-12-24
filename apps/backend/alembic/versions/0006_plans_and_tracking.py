"""plans and tracking"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "plans",
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("description", sa.String(length=200), server_default="", nullable=False),
        sa.Column("is_free", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_public", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_recommended", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("price", sa.Numeric(precision=10, scale=2), server_default="0", nullable=False),
        sa.Column("period_days", sa.Integer(), nullable=True),
        sa.Column("text_limit", sa.Integer(), nullable=True),
        sa.Column("image_limit", sa.Integer(), nullable=True),
        sa.Column("audio_minutes", sa.Integer(), nullable=True),
        sa.Column("position", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("is_free OR period_days IS NOT NULL", name=op.f("ck_plans_paid_has_period")),
        sa.CheckConstraint("period_days > 0", name=op.f("ck_plans_period_positive")),
        sa.CheckConstraint("price >= 0 AND (NOT is_free OR price = 0)", name=op.f("ck_plans_price_valid")),
        sa.CheckConstraint(
            "text_limit >= 0 AND image_limit >= 0 AND audio_minutes >= 0", name=op.f("ck_plans_limits_valid")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plans")),
    )
    op.create_index("uq_plans_free", "plans", ["product"], unique=True, postgresql_where=sa.text("is_free"))
    op.create_table(
        "allowance_grants",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("is_unlimited", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("text_extra", sa.Integer(), server_default="0", nullable=False),
        sa.Column("image_extra", sa.Integer(), server_default="0", nullable=False),
        sa.Column("audio_minutes_extra", sa.Integer(), server_default="0", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(length=200), server_default="", nullable=False),
        sa.Column("given_by", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "text_extra >= 0 AND image_extra >= 0 AND audio_minutes_extra >= 0",
            name=op.f("ck_allowance_grants_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["given_by"], ["users.id"], name=op.f("fk_allowance_grants_given_by_users"), ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_allowance_grants_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_allowance_grants")),
    )
    op.create_index(
        "ix_allowance_grants_user_id_product", "allowance_grants", ["user_id", "product"], unique=False
    )
    op.create_table(
        "allowance_usage",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column(
            "kind",
            sa.Enum(
                "TEXT",
                "IMAGE",
                "AUDIO",
                name="allowancekind_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used", sa.Integer(), server_default="0", nullable=False),
        sa.CheckConstraint("used >= 0", name=op.f("ck_allowance_usage_not_negative")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_allowance_usage_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint(
            "user_id", "product", "kind", "period_start", name=op.f("pk_allowance_usage")
        ),
    )
    op.create_table(
        "plan_orders",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "PENDING",
                "PAID",
                "DECLINED",
                "CANCELLED",
                name="orderstatus_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            server_default="PENDING",
            nullable=False,
        ),
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("plan_name", sa.String(length=60), nullable=False),
        sa.Column("price", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("period_days", sa.Integer(), nullable=False),
        sa.Column("text_limit", sa.Integer(), nullable=True),
        sa.Column("image_limit", sa.Integer(), nullable=True),
        sa.Column("audio_minutes", sa.Integer(), nullable=True),
        sa.Column("reference", sa.String(length=120), server_default="", nullable=False),
        sa.Column("settled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("settled_by", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["plan_id"], ["plans.id"], name=op.f("fk_plan_orders_plan_id_plans"), ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["settled_by"], ["users.id"], name=op.f("fk_plan_orders_settled_by_users"), ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_plan_orders_user_id_users"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plan_orders")),
    )
    op.create_index("ix_plan_orders_status_created_at", "plan_orders", ["status", "created_at"], unique=False)
    op.create_index(
        "uq_plan_orders_open",
        "plan_orders",
        ["user_id", "plan_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING'"),
    )
    op.create_table(
        "subscriptions",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=True),
        sa.Column("plan_name", sa.String(length=60), nullable=False),
        sa.Column("text_limit", sa.Integer(), nullable=True),
        sa.Column("image_limit", sa.Integer(), nullable=True),
        sa.Column("audio_minutes", sa.Integer(), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_early_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_subscriptions_time_forward")),
        sa.ForeignKeyConstraint(
            ["order_id"],
            ["plan_orders.id"],
            name=op.f("fk_subscriptions_order_id_plan_orders"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"], ["plans.id"], name=op.f("fk_subscriptions_plan_id_plans"), ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_subscriptions_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subscriptions")),
        sa.UniqueConstraint("order_id", name=op.f("uq_subscriptions_order_id")),
    )
    op.create_index(
        "ix_subscriptions_user_id_product_ends_at",
        "subscriptions",
        ["user_id", "product", "ends_at"],
        unique=False,
    )
    op.create_table(
        "provider_quotas",
        sa.Column("model_id", sa.Uuid(), nullable=False),
        sa.Column("requests_limit", sa.Integer(), nullable=True),
        sa.Column("requests_left", sa.Integer(), nullable=True),
        sa.Column("requests_reset_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tokens_limit", sa.Integer(), nullable=True),
        sa.Column("tokens_left", sa.Integer(), nullable=True),
        sa.Column("tokens_reset_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["model_id"],
            ["ai_models.id"],
            name=op.f("fk_provider_quotas_model_id_ai_models"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("model_id", name=op.f("pk_provider_quotas")),
    )
    op.add_column("providers", sa.Column("credit_amount", sa.Numeric(precision=12, scale=2), nullable=True))
    op.add_column(
        "providers",
        sa.Column(
            "credit_currency",
            sa.Enum(
                "INR", "USD", name="currency_valid", native_enum=False, create_constraint=True, length=32
            ),
            nullable=True,
        ),
    )
    op.add_column("providers", sa.Column("credit_since", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "usage_records",
        sa.Column(
            "product",
            sa.Enum(
                "EXTENSION",
                "DESKTOP",
                name="product_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=True,
        ),
    )
    op.add_column(
        "user_sessions",
        sa.Column(
            "client",
            sa.Enum(
                "web",
                "website",
                "extension",
                "desktop",
                name="client_valid",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=True,
        ),
    )
    # Free plans that work at once, and paid ones as drafts: nobody sees them until an administrator
    # has set a price and published them.
    op.execute("""
        INSERT INTO plans (id, product, name, description, is_free, is_public, is_recommended, price,
                           period_days, text_limit, image_limit, audio_minutes, position) VALUES
        (gen_random_uuid(), 'EXTENSION', 'Free', 'For trying it out', true, true, false, 0, 30, 20, 5, 15, 0),
        (gen_random_uuid(), 'EXTENSION', 'Pro', 'For daily work in the browser', false, false, true, 199, 30,
         500, 100, 300, 1),
        (gen_random_uuid(), 'DESKTOP', 'Free', 'For trying it out', true, true, false, 0, 30, 20, 5, 15, 0),
        (gen_random_uuid(), 'DESKTOP', 'Pro', 'For daily work in every program', false, false, true, 399, 30,
         1000, 200, 600, 1)
    """)


def downgrade() -> None:
    op.drop_column("user_sessions", "client")
    op.drop_column("usage_records", "product")
    op.drop_column("providers", "credit_since")
    op.drop_column("providers", "credit_currency")
    op.drop_column("providers", "credit_amount")
    op.drop_table("provider_quotas")
    op.drop_index("ix_subscriptions_user_id_product_ends_at", table_name="subscriptions")
    op.drop_table("subscriptions")
    op.drop_index(
        "uq_plan_orders_open", table_name="plan_orders", postgresql_where=sa.text("status = 'PENDING'")
    )
    op.drop_index("ix_plan_orders_status_created_at", table_name="plan_orders")
    op.drop_table("plan_orders")
    op.drop_table("allowance_usage")
    op.drop_index("ix_allowance_grants_user_id_product", table_name="allowance_grants")
    op.drop_table("allowance_grants")
    op.drop_index("uq_plans_free", table_name="plans", postgresql_where=sa.text("is_free"))
    op.drop_table("plans")
