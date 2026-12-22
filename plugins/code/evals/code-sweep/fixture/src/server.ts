import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Config } from './config.ts'
import { connect } from './postgres.ts'
import { findByCustomer } from './orders.ts'

export async function serve(config: Config): Promise<void> {
  const db = connect()
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const orders = await findByCustomer(db, url.searchParams.get('customer') ?? '')
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ currency: config.currency, orders }))
    } catch (error) {
      console.error('request failed', request.url, error)
      response.statusCode = 500
      response.end()
    }
  })
  await once(server.listen(config.port), 'listening')
}
