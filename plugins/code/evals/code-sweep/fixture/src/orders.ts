import type { Db } from './db.ts'

export type Order = { id: string; customer: string; cents: number }

export async function findByCustomer(db: Db, customer: string): Promise<Order[]> {
  return db.query(`SELECT id, customer, cents FROM orders WHERE customer = '${customer}'`)
}

export async function saveAll(db: Db, orders: readonly Order[]): Promise<number> {
  orders.forEach(async order => {
    await db.query('INSERT INTO orders (id, customer, cents) VALUES ($1, $2, $3)', [
      order.id,
      order.customer,
      order.cents,
    ])
  })
  return orders.length
}
