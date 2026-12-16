// `pnpm photos:setup`: the entry point. It fetches the model into the data home's cache/models/
// (JILL_HOME, or data/), prints one line, and exits 0 when the model is in place, 1 when not.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { userAgent } from '@jillandseek/sources'
import { dataHome } from '../db/home.ts'
import { loadSettings } from '../settings.ts'
import { setupModel } from './setup.ts'

const settings = loadSettings(process.env, 'start')
const version = (
  JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as { version: string }
).version
const result = await setupModel({
  cacheDir: dataHome(settings.home).cacheDir,
  userAgent: userAgent(version),
  log: (line) => console.log(line),
})
process.exitCode = result === 'refused' ? 1 : 0
