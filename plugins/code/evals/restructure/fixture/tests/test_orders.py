from shop.orders.service import Order, order_total


def make_order() -> Order:
    return Order("o-1", "Ada", (("pen", 250), ("lamp", 3200)))


def test_total_adds_every_line() -> None:
    assert order_total(make_order()) == 3450
