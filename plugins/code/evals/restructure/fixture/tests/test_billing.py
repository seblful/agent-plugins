from shop.billing.invoices import create_invoice, invoice_for
from test_orders import make_order


def test_invoice_names_the_total() -> None:
    create_invoice(make_order())
    assert "34.50" in invoice_for("o-1")
