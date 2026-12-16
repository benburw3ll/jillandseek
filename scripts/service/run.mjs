// What the Scheduled Task runs at sign-in (#82, docs/service.md):
//
//   conhost.exe --headless "<node.exe>" scripts\service\run.mjs
//
// It runs the app until it is stopped, starting the server again when it ends on an error, and
// refuses to start a second copy when the app's port is held. `--no-build` skips the site's build.
// Exit codes: 0 stopped or another copy runs, 2 JILL_PORT is not a port the server takes.
import { runService } from './service.mjs'

const controller = new AbortController()
for (const name of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(name, () => controller.abort())

const outcome = await runService({ signal: controller.signal, build: !process.argv.includes('--no-build') })
process.exitCode = outcome === 'bad-port' ? 2 : 0
