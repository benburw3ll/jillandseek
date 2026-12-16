// The app as a service (#82): what the Scheduled Task runs at sign-in. It builds the site, starts
// the server (`node apps/server/src/main.ts`, as `pnpm start` does), restarts it when it stops on
// an error, and writes a rotating log beside the data home, never inside it. It refuses to start a
// second copy when the app's port is already held. Nothing here registers a task: that is
// service.ps1's, which only the owner runs (or a session the owner asks).
//
// The log holds ids, counts and timings only (ADR-0003, AGENTS.md hard rule 2): the server's own
// lines, which are written that way, the service's lines, and from the server's stderr only an
// error's name and its stack frames. Every other stderr line is counted and withheld, since an
// error's message could quote a listing.
import { spawn as nodeSpawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

/** The repo's root: this file is scripts/service/service.mjs. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..')

/** The address the server binds, and the only one the service checks. */
export const HOSTNAME = '127.0.0.1'

/** The app's port unless JILL_PORT names another (apps/server/src/settings.ts). */
export const DEFAULT_PORT = 5200

/** The log's name, in the data home's parent folder. `*.log` is git-ignored at the repo's root. */
export const LOG_NAME = 'jillandseek-service.log'

const MINUTE_MS = 60_000

/**
 * The data home the server will use, as settings.ts reads it for `pnpm start`: JILL_HOME, a
 * relative one read from the repo's root, or data/.
 */
export function homeOf(env, root = REPO_ROOT) {
  const given = (env.JILL_HOME ?? '').trim()
  if (given === '') return join(root, 'data')
  return isAbsolute(given) ? given : resolve(root, given)
}

/** The port the server will bind: JILL_PORT, or 5200. Null when JILL_PORT is not a port the server takes. */
export function portOf(env) {
  const given = (env.JILL_PORT ?? '').trim()
  if (given === '') return DEFAULT_PORT
  const port = Number(given)
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null
}

/** The log file: beside the data home, in its parent folder. */
export const logFileOf = (home) => join(dirname(home), LOG_NAME)

/**
 * Whether something already answers on the port at 127.0.0.1: the app started another way, or
 * another program. A connection that neither opens nor is refused in time counts as held, so a
 * second copy is never started on a guess.
 */
export function portHeld(port, { host = HOSTNAME, timeoutMs = 2_000 } = {}) {
  return new Promise((done) => {
    const socket = connect({ host, port })
    const finish = (held) => {
      socket.destroy()
      done(held)
    }
    socket.setTimeout(timeoutMs, () => finish(true))
    socket.once('connect', () => finish(true))
    socket.once('error', (error) => finish(error.code !== 'ECONNREFUSED'))
  })
}

/**
 * A log that rotates: past `maxBytes` the file moves to `.1.log`, the one before to `.2.log`, and
 * so on; the oldest past `keep` is deleted. Every line starts with the moment it was written.
 */
export function createLog(file, { maxBytes = 1_000_000, keep = 3, now = () => new Date() } = {}) {
  const old = (n) => file.replace(/\.log$/, `.${n}.log`)
  mkdirSync(dirname(file), { recursive: true })
  return (line) => {
    try {
      if (existsSync(file) && statSync(file).size >= maxBytes) {
        rmSync(old(keep), { force: true })
        for (let n = keep - 1; n >= 1; n--) if (existsSync(old(n))) renameSync(old(n), old(n + 1))
        renameSync(file, old(1))
      }
      appendFileSync(file, `${now().toISOString()} ${line}\n`)
    } catch {
      // A log that can't be written never stops the app.
    }
  }
}

/**
 * What of one line of the server's stderr may be logged: a stack frame (a place in the code) as it
 * is, an error's or a warning's name alone, and nothing else (null).
 */
export function stderrLineToLog(line) {
  if (/^\s+at\s+\S/.test(line)) return line.trim().slice(0, 300)
  const name = /\b([A-Z][A-Za-z]*(?:Error|Exception|Warning))\b/.exec(line)?.[1]
  return name === undefined ? null : `stderr: ${name}`
}

/** Builds the site, as `pnpm start` does before it serves it. A failed build keeps the last one. */
function buildSite(root, log) {
  const vite = join(root, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js')
  if (!existsSync(vite)) {
    log('service: site not built code=no-vite')
    return
  }
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [vite, 'build'], {
    cwd: join(root, 'apps', 'web'),
    stdio: 'ignore',
    windowsHide: true,
    timeout: 5 * MINUTE_MS,
  })
  log(
    r.status === 0
      ? `service: site built ms=${Date.now() - t0}`
      : `service: site build failed code=${r.status ?? 'none'} ms=${Date.now() - t0}, serving the last build`,
  )
}

/**
 * Runs the app until it stops on purpose, or another copy holds its port. The server is started
 * again after it ends on an error: after 5 seconds, doubling to 5 minutes, back to 5 seconds once
 * a run lasted 10 minutes. Resolves with why it ended: `stopped`, `port-held` or `bad-port`.
 *
 * `spawn`, `sleep` and `build` are for tests: a test passes a fake spawn and starts no server.
 */
export async function runService({
  signal,
  env = process.env,
  root = REPO_ROOT,
  spawn = nodeSpawn,
  sleep = (ms) => wait(ms, signal),
  build = true,
} = {}) {
  const home = homeOf(env, root)
  const log = createLog(logFileOf(home))
  const port = portOf(env)
  if (port === null) {
    log('service: not started code=bad-port')
    return 'bad-port'
  }
  let backoffMs = 5_000
  for (let run = 1; ; run++) {
    if (signal?.aborted) return 'stopped'
    if (await portHeld(port)) {
      log(`service: not started port=${port} code=port-held`)
      return 'port-held'
    }
    if (build && run === 1) buildSite(root, log)
    const started = Date.now()
    const outcome = await runOnce({ root, env, spawn, log, port, run, signal })
    const ranMs = Date.now() - started
    log(`service: app exited run=${run} code=${outcome.code ?? 'none'} signal=${outcome.signal ?? 'none'} ms=${ranMs}`)
    if (signal?.aborted || (outcome.code === 0 && outcome.signal === null)) {
      log('service: stopped')
      return 'stopped'
    }
    if (ranMs >= 10 * MINUTE_MS) backoffMs = 5_000
    log(`service: restarting in ms=${backoffMs}`)
    await sleep(backoffMs)
    backoffMs = Math.min(backoffMs * 2, 5 * MINUTE_MS)
  }
}

/** Waits `ms`, or less when the service is stopped. */
function wait(ms, signal) {
  return new Promise((done) => {
    const timer = setTimeout(done, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        done()
      },
      { once: true },
    )
  })
}

/** Starts the server once and waits for it to end, logging its stdout and what of its stderr may be logged. */
function runOnce({ root, env, spawn, log, port, run, signal }) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(root, 'apps', 'server', 'src', 'main.ts')], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    log(`service: app started run=${run} pid=${child.pid ?? 'none'} port=${port}`)
    let withheld = 0
    if (child.stdout) createInterface({ input: child.stdout }).on('line', (line) => log(line.slice(0, 500)))
    if (child.stderr) {
      createInterface({ input: child.stderr }).on('line', (line) => {
        const kept = stderrLineToLog(line)
        if (kept === null) withheld++
        else log(kept)
      })
    }
    const stop = () => child.kill()
    signal?.addEventListener('abort', stop, { once: true })
    let ended = false
    const end = (code, sig) => {
      if (ended) return
      ended = true
      signal?.removeEventListener('abort', stop)
      if (withheld > 0) log(`service: stderr lines withheld=${withheld}`)
      done({ code, signal: sig })
    }
    child.once('error', () => end(null, 'spawn-error'))
    // 'close' comes after the last of its output, so every line is logged before the run's end.
    child.once('close', (code, sig) => end(code, sig))
  })
}
