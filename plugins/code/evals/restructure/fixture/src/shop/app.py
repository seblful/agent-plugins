"""Assembles the application."""

from fastapi import FastAPI

from shop.billing.invoices import invoice_for
from shop.orders.service import place_order

app = FastAPI()
app.post("/orders")(place_order)
app.get("/orders/{order_id}/invoice")(invoice_for)
