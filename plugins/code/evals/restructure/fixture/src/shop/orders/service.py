from dataclasses import dataclass

from shop.billing.invoices import create_invoice
from shop.utils.helpers import parse_lines


@dataclass(frozen=True)
class Order:
    id: str
    customer: str
    lines: tuple[tuple[str, int], ...]


def order_total(order: Order) -> int:
    return sum(cents for _, cents in order.lines)


def place_order(id: str, customer: str, text: str) -> Order:
    order = Order(id, customer, parse_lines(text))
    create_invoice(order)
    return order
