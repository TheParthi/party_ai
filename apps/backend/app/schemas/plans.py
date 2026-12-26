"""Plans, allowances and orders."""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Self

from pydantic import Field, StringConstraints, model_validator

from app.models.enums import AllowanceKind, OrderStatus, Product
from app.schemas.common import ApiInput, ApiModel

Limit = Annotated[int, Field(ge=0, le=10_000_000)]
Days = Annotated[int, Field(ge=1, le=3_660)]
PlanName = Annotated[str, StringConstraints(min_length=1, max_length=60)]
Note = Annotated[str, StringConstraints(max_length=200)]


class PlanOut(ApiModel):
    id: uuid.UUID
    product: Product
    name: str
    description: str
    is_free: bool
    is_public: bool
    is_recommended: bool
    price: Decimal
    """INR for one period."""
    period_days: int | None
    """Null on a free plan that is given once and never starts anew."""
    text_limit: int | None
    """Null means without limit, here and below."""
    image_limit: int | None
    audio_minutes: int | None
    position: int


class PlanDetail(PlanOut):
    active_subscriptions: int


class PlanFields(ApiInput):
    name: PlanName
    description: Note = ""
    is_public: bool = False
    is_recommended: bool = False
    price: Annotated[Decimal, Field(ge=0, le=1_000_000, decimal_places=2)] = Decimal(0)
    period_days: Days | None = None
    text_limit: Limit | None = None
    image_limit: Limit | None = None
    audio_minutes: Limit | None = None
    position: Annotated[int, Field(ge=0, le=1_000)] = 0


class PlanCreate(PlanFields):
    """A paid plan. The free plan of each product exists from the start."""

    product: Product

    @model_validator(mode="after")
    def check_paid(self) -> Self:
        if self.price <= 0 or self.period_days is None:
            raise ValueError("A paid plan needs a price and a number of days")
        return self


class AccessSource(StrEnum):
    """Why somebody may use a product as much as they may."""

    ADMINISTRATOR = "ADMINISTRATOR"
    FREE_FOR_ALL = "FREE_FOR_ALL"
    GIVEN = "GIVEN"
    """An administrator lifted the limits for this person."""
    PAID = "PAID"
    FREE = "FREE"
    NONE = "NONE"
    """There is no free plan and nothing was paid."""


class Allowance(ApiModel):
    kind: AllowanceKind
    used: int
    """Answers, or seconds of sound."""
    limit: int | None
    """In the same unit, with everything extra. Null means without limit."""
    extra: int
    """The part of the limit that an administrator added."""
    runs_out_at: datetime | None
    """At the pace so far, if that is before the allowance starts anew."""


class ProductAccess(ApiModel):
    product: Product
    source: AccessSource
    plan_name: str | None
    allowances: list[Allowance]
    """TEXT, IMAGE and AUDIO, in this order."""
    renews_at: datetime | None
    """When counting starts anew."""
    ends_at: datetime | None
    """When the paid plan ends."""


class OrderOut(ApiModel):
    id: uuid.UUID
    created_at: datetime
    status: OrderStatus
    product: Product
    plan_name: str
    price: Decimal
    period_days: int
    reference: str
    settled_at: datetime | None
    payment_started_at: datetime | None
    """When the payment window was last opened for it."""
    razorpay_payment_id: str | None
    """Set when it was paid on the website."""


class AdminOrder(OrderOut):
    user_id: uuid.UUID
    user_email: str
    user_name: str


class OrderInput(ApiInput):
    plan_id: uuid.UUID


class OnlinePayment(StrEnum):
    """How people pay on the website."""

    OFF = "OFF"
    """Not at all: they pay an administrator, who confirms the order."""
    TEST = "TEST"
    """With the test keys of Razorpay. No real money moves."""
    LIVE = "LIVE"


class PaymentOut(ApiModel):
    """What the payment window of Razorpay is opened with. Nothing in it is secret."""

    order_id: str
    """The order at Razorpay."""
    amount: int
    """In paise."""
    currency: str
    key_id: str


class PaymentProof(ApiInput):
    """What the payment window reports, word for word."""

    razorpay_order_id: Annotated[str, StringConstraints(max_length=200)] = ""
    razorpay_payment_id: Annotated[str, StringConstraints(max_length=200)] = ""
    razorpay_signature: Annotated[str, StringConstraints(max_length=200)] = ""


class PaymentProblem(StrEnum):
    KEYS_REFUSED = "KEYS_REFUSED"
    NOT_REACHED = "NOT_REACHED"


class PaymentStatus(ApiModel):
    mode: OnlinePayment
    """What the keys are for, also while an administrator has switched it off."""
    problem: PaymentProblem | None


class SettleInput(ApiInput):
    reference: Annotated[str, StringConstraints(max_length=120)] = ""
    """For example the number of the payment. The person sees it."""


class Account(ApiModel):
    """What the person sees about their own plans on the website."""

    access: list[ProductAccess]
    orders: list[OrderOut]
    payment_note: str
    support_email: str


class GrantInput(ApiInput):
    product: Product
    is_unlimited: bool = False
    text_extra: Limit = 0
    image_extra: Limit = 0
    audio_minutes_extra: Limit = 0
    days: Days | None = None
    """Null keeps it until it is taken back."""
    note: Note = ""

    @model_validator(mode="after")
    def check_something_is_given(self) -> Self:
        if not (self.is_unlimited or self.text_extra or self.image_extra or self.audio_minutes_extra):
            raise ValueError("Say what to give: more answers, more minutes, or no limits")
        return self


class GrantOut(ApiModel):
    id: uuid.UUID
    created_at: datetime
    product: Product
    is_unlimited: bool
    text_extra: int
    image_extra: int
    audio_minutes_extra: int
    expires_at: datetime | None
    note: str


class SubscriptionInput(ApiInput):
    plan_id: uuid.UUID
    days: Days | None = None
    """Null takes the time of the plan."""


class SubscriptionOut(ApiModel):
    id: uuid.UUID
    product: Product
    plan_name: str
    starts_at: datetime
    ends_at: datetime
    ended_early_at: datetime | None


class UserAccess(ApiModel):
    access: list[ProductAccess]
    grants: list[GrantOut]
    """Those that still count."""
    subscriptions: list[SubscriptionOut]
    """The newest first."""


class CustomerOut(ApiModel):
    """One person in the list of customers, with what they use."""

    id: uuid.UUID
    email: str
    full_name: str
    created_at: datetime
    last_asked_at: datetime | None
    requests: int
    """In the last 30 days, as the cost."""
    cost: Decimal
    access: list[ProductAccess]


class DownloadPlatform(StrEnum):
    WINDOWS = "WINDOWS"
    CHROME = "CHROME"
    EDGE = "EDGE"


class DownloadOut(ApiModel):
    product: Product
    platform: DownloadPlatform
    version: str
    file_name: str
    size: int
    sha256: str


class PublicProduct(ApiModel):
    product: Product
    free_for_all: bool
    plans: list[PlanOut]
    """The free plan first."""
    downloads: list[DownloadOut]
    store_url: str
    """The page in the Chrome Web Store, or empty."""


class PublicSite(ApiModel):
    """Everything the website shows to people who have not signed in."""

    signup_enabled: bool
    password_links: bool
    """Whether somebody who forgot their password gets a link to a new one by email."""
    google_sign_in: bool
    """Whether people can sign in with Google, on the website and through it in the programs."""
    online_payment: OnlinePayment
    website_url: str
    """Where people make an account. The programs lead there."""
    business_name: str
    """Who runs Party. This and the next four are empty until an administrator enters them."""
    business_address: str
    support_email: str
    support_phone: str
    complaints_person: str
    refund_days: int
    conversation_days: int | None
    """How long a conversation stays that nobody uses. Null: until its owner deletes it."""
    image_days: int
    """How long a picture stays when its owner has chosen to keep pictures."""
    ai_providers: list[str]
    """Who receives questions at the moment."""
    products: list[PublicProduct]
