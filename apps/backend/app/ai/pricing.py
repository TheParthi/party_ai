"""Turns tokens into money. An unknown price stays unknown: it never becomes zero."""

from decimal import ROUND_UP, Decimal

from app.ai.adapters.base import TokenUsage
from app.ai.errors import UnpricedModelError
from app.ai.types import Prices
from app.models.enums import Currency, UnpricedPolicy
from app.services.settings import RuntimeSettings

_MILLION = Decimal(1_000_000)
_SMALLEST = Decimal("0.000001")


class CostEstimator:
    def __init__(self, settings: RuntimeSettings) -> None:
        self._settings = settings

    def cost(self, prices: Prices | None, usage: TokenUsage) -> Decimal | None:
        """In INR, or ``None`` when the price or the exchange rate is missing."""
        if prices is None:
            return None
        amount = (prices.input * usage.input_tokens + prices.output * usage.output_tokens) / _MILLION
        if prices.currency is Currency.USD:
            if self._settings.usd_to_inr_rate is None:
                return None
            amount *= self._settings.usd_to_inr_rate
        return amount.quantize(_SMALLEST, ROUND_UP)

    def budget_charge(self, prices: Prices | None, usage: TokenUsage) -> Decimal:
        """The cost plus the safety margin, or the fixed allowance when the cost is unknown."""
        cost = self.cost(prices, usage)
        if cost is None:
            return self._settings.unpriced_request_charge
        margin = 1 + Decimal(self._settings.safety_margin_percent) / 100
        return (cost * margin).quantize(_SMALLEST, ROUND_UP)

    def worst_case(self, prices: Prices | None, usage: TokenUsage) -> Decimal:
        """What to reserve before calling. ``usage`` holds the most tokens the call can use."""
        if self.cost(prices, usage) is None and self._settings.unpriced_policy is UnpricedPolicy.BLOCK:
            raise UnpricedModelError
        return self.budget_charge(prices, usage)
