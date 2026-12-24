"""online payment"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plan_orders", sa.Column("payment_started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("plan_orders", sa.Column("razorpay_order_id", sa.String(length=40), nullable=True))
    op.add_column("plan_orders", sa.Column("razorpay_payment_id", sa.String(length=40), nullable=True))
    op.create_unique_constraint(
        op.f("uq_plan_orders_razorpay_order_id"), "plan_orders", ["razorpay_order_id"]
    )
    op.create_unique_constraint(
        op.f("uq_plan_orders_razorpay_payment_id"), "plan_orders", ["razorpay_payment_id"]
    )


def downgrade() -> None:
    op.drop_constraint(op.f("uq_plan_orders_razorpay_payment_id"), "plan_orders", type_="unique")
    op.drop_constraint(op.f("uq_plan_orders_razorpay_order_id"), "plan_orders", type_="unique")
    op.drop_column("plan_orders", "razorpay_payment_id")
    op.drop_column("plan_orders", "razorpay_order_id")
    op.drop_column("plan_orders", "payment_started_at")
