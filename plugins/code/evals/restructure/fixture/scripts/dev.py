import uvicorn
from shop.app import app
from shop.orders.service import place_order
from shop.seed.demo_orders import DEMO_ORDERS

for order in DEMO_ORDERS:
    place_order(*order)
uvicorn.run(app)
