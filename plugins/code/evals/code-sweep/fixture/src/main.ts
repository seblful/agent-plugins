import { loadConfig } from './config.ts'
import { serve } from './server.ts'

try {
  await serve(loadConfig('config.json'))
} catch (error) {
  console.error('order service failed to start', error)
  process.exitCode = 1
}
