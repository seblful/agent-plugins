export interface Db {
  query<T>(sql: string, params?: readonly unknown[]): Promise<T[]>
}
