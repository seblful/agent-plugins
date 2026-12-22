from __future__ import annotations

from typing import TYPE_CHECKING

from shop.utils.helpers import format_money, invoice_email

if TYPE_CHECKING:
    from shop.orders.service import Order

_INVOICES: dict[str, str] = {}


def create_invoice(order: Order) -> None:
    from shop.orders.service import order_total

    _INVOICES[order.id] = invoice_email(
        order.customer, format_money(order_total(order))
    )


def invoice_for(order_id: str) -> str:
    return _INVOICES[order_id]
