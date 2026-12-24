"""Stands in for api.razorpay.com. It speaks HTTP, so the tests go through the real library.

The answers have the form that the test mode of Razorpay gave in December 2026.
"""

import base64
import hashlib
import hmac
import itertools
import json
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from typing import Any

KEY_ID = "rzp_test_standin"
SECRET = "stand-in-secret-0123456789"


class Razorpay:
    def __init__(self) -> None:
        self.orders: dict[str, dict[str, Any]] = {}
        self.payments: dict[str, list[dict[str, Any]]] = {}
        self.calls: list[tuple[str, str]] = []
        self.failure: tuple[int, dict[str, Any]] | None = None
        """Every request gets this answer."""
        self._numbers = itertools.count(1)

    def pay(self, order_id: str, status: str = "captured", **changes: Any) -> dict[str, Any]:
        """What happens in the payment window."""
        order = self.orders[order_id]
        payment = {
            "id": f"pay_{next(self._numbers):014}",
            "entity": "payment",
            "amount": order["amount"],
            "currency": order["currency"],
            "status": status,
            "order_id": order_id,
            "refund_status": None,
        } | changes
        self.payments[order_id].insert(0, payment)
        order["status"] = "paid" if status in {"captured", "refunded"} else "attempted"
        return payment

    def report(self, payment: dict[str, Any]) -> dict[str, str]:
        """What the browser is handed, and passes on."""
        signed = f"{payment['order_id']}|{payment['id']}".encode()
        return {
            "razorpay_order_id": payment["order_id"],
            "razorpay_payment_id": payment["id"],
            "razorpay_signature": hmac.new(SECRET.encode(), signed, hashlib.sha256).hexdigest(),
        }

    def answer(self, method: str, path: str, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        if self.failure:
            return self.failure
        match path.removeprefix("/v1/").split("/"):
            case ["orders"] if method == "POST":
                if body["amount"] < 100:
                    return refused("Order amount less than minimum amount allowed")
                order = {
                    "id": f"order_{next(self._numbers):014}",
                    "entity": "order",
                    "status": "created",
                    **body,
                }
                self.orders[order["id"]], self.payments[order["id"]] = order, []
                return 200, order
            case ["refunds"]:
                return 200, {"entity": "collection", "count": 0, "items": []}
            case ["orders", order_id]:
                if order_id not in self.orders:
                    return refused("The id provided does not exist")
                return 200, self.orders[order_id]
            case ["orders", order_id, "payments"]:
                items = self.payments.get(order_id, [])  # the real one does not complain about unknown orders
                return 200, {"entity": "collection", "count": len(items), "items": items}
            case ["payments", payment_id, "capture"]:
                [payment] = [
                    one for all_ in self.payments.values() for one in all_ if one["id"] == payment_id
                ]
                if payment["status"] != "authorized":
                    return refused("This payment has already been captured")
                assert (body["amount"], body["currency"]) == (payment["amount"], payment["currency"])
                payment["status"] = "captured"
                self.orders[payment["order_id"]]["status"] = "paid"
                return 200, payment
        raise AssertionError(f"{method} {path}")


def refused(description: str, status: int = 400) -> tuple[int, dict[str, Any]]:
    return status, {"error": {"code": "BAD_REQUEST_ERROR", "description": description}}


@contextmanager
def serve(razorpay: Razorpay) -> Iterator[str]:
    authorization = "Basic " + base64.b64encode(f"{KEY_ID}:{SECRET}".encode()).decode()

    class Handler(BaseHTTPRequestHandler):
        def handle_one(self) -> None:
            path = self.path.partition("?")[0]
            razorpay.calls.append((self.command, path))
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            if self.headers.get("Authorization") != authorization:
                status, answer = refused("Authentication failed", 401)
            else:
                status, answer = razorpay.answer(self.command, path, body)
            content = json.dumps(answer).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        do_GET = do_POST = handle_one

        def log_message(self, format: str, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
