import pg from 'pg'
import type { Db } from './db.ts'

export function connect(): Db {
  const pool = new pg.Pool()
  return {
    query: async (sql, params = []) => (await pool.query(sql, [...params])).rows,
  }
}
