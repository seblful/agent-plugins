import { readFileSync } from 'node:fs'

export type Config = { port: number; currency: string }

const DEFAULTS: Config = { port: 8080, currency: 'EUR' }

export function loadConfig(path: string): Config {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(path, 'utf8')) }
  } catch {
    return DEFAULTS
  }
}
