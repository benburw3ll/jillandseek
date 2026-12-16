import { EventEmitter, once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { LOG_NAME, runService } from './service.mjs'

// No task is registered and no server is started: a fake spawn stands in for the app, and every
// data home is a temp folder. The app's port is a free one on 127.0.0.1.

const dirs = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'jill-service-'))
  dirs.push(dir)
  return dir
}

async function listening() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

/** A made-up run of the app: lines on stdout and stderr, then an end with `code`. */
function fakeApp(out, err, code) {
  const child = new EventEmitter()
  child.pid = 4242
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.kill = () => {}
  setImmediate(async () => {
    const ended = Promise.all([once(child.stdout, 'end'), once(child.stderr, 'end')])
    child.stdout.end(out.map((l) => `${l}\n`).join(''))
    child.stderr.end(err.map((l) => `${l}\n`).join(''))
    child.stdout.resume()
    child.stderr.resume()
    await ended
    setImmediate(() => child.emit('close', code, null))
  })
  return child
}

describe('the service (#82)', () => {
  it('refuses to start a second copy when the port is held, and leaves the data home alone', async () => {
    const held = await listening()
    const dir = tempDir()
    const home = join(dir, 'home')
    let spawned = 0
    const outcome = await runService({
      env: { JILL_HOME: home, JILL_PORT: String(held.address().port) },
      spawn: () => {
        spawned++
        throw new Error('no app is started in a test')
      },
      build: false,
    })
    held.close()
    expect(outcome).toBe('port-held')
    expect(spawned).toBe(0)
    expect(readFileSync(join(dir, LOG_NAME), 'utf8')).toMatch(/service: not started port=\d+ code=port-held/)
    expect(existsSync(home)).toBe(false)
  })

  it('starts the app again after an error, and logs no words from its stderr but an error’s name and place', async () => {
    const free = await listening()
    const port = free.address().port
    free.close()
    await once(free, 'close')
    const dir = tempDir()
    // Each run is made when it is started, so its output comes after the service listens.
    const runs = [
      () =>
        fakeApp(
          ['sweep: source=made-up seen=3 new=1'],
          [
            "TypeError: Cannot read 'Zorbulon Lane' of a made-up post",
            '    at runSweep (file:///made-up/sweep.ts:1:1)',
            '  near Zorbulon Lane',
          ],
          1,
        ),
      () => fakeApp(['server: listening'], [], 0),
    ]
    const waits = []
    const outcome = await runService({
      env: { JILL_HOME: join(dir, 'home'), JILL_PORT: String(port) },
      spawn: () => runs.shift()(),
      sleep: async (ms) => waits.push(ms),
      build: false,
    })
    expect(outcome).toBe('stopped')
    expect(runs).toHaveLength(0)
    expect(waits).toEqual([5000])
    const log = readFileSync(join(dir, LOG_NAME), 'utf8')
    expect(log).toContain('sweep: source=made-up seen=3 new=1')
    expect(log).toContain('stderr: TypeError')
    expect(log).toContain('at runSweep (file:///made-up/sweep.ts:1:1)')
    expect(log).toContain('service: stderr lines withheld=1')
    expect(log).not.toContain('Zorbulon')
    expect(log).toMatch(/service: app exited run=1 code=1 .*\n.*service: restarting in ms=5000/)
    expect(log).toContain('service: stopped')
  })
})
