# Running Jill and Seek at sign-in

Jill and Seek sweeps its sources only while it runs. Started by hand in a terminal, it stops when that terminal closes, and a stray taken in and adopted out while it was down is never seen (#82). The sign-in task keeps it running: Windows starts it half a minute after the owner signs in, with no window, and it runs until the owner signs out.

It is a Scheduled Task of the owner's own Windows account, named `JillAndSeek`. Installing it needs no admin rights and changes nothing else. It serves the app on `127.0.0.1` only, on port 5200 (or `JILL_PORT`), with the real data in `data/` (or `JILL_HOME`), as `pnpm start` does.

## Install

From the repo's folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\service\service.ps1 install -TakeOver
```

(`pnpm service:install -TakeOver` runs the same.) It registers the task and starts it now. `-TakeOver` first stops a Jill and Seek that already answers on the port, such as one started in a terminal, so the task's copy can take its place; without it, the task's copy sees the port held and waits for the next sign-in. `-NoStart` registers only. `-DryRun` shows what would be registered and registers nothing.

The task runs `scripts\service\run.mjs` with the `node.exe` that was on `PATH` at install (`-Node <path>` names another), under `conhost.exe --headless`, so no window opens. `run.mjs` builds the site, starts the server, and starts it again when it ends on an error: after 5 seconds, then 10, doubling to 5 minutes. It never starts a second copy: when anything already answers on the port, it logs that and stops.

The app reads its settings from the owner's user environment at sign-in, not from the shell the install ran in. A setting such as `JILL_AI=on` is set as a user environment variable to reach it.

## Check, stop, start, remove

```powershell
pnpm service:status   # is the task there, and does the app answer on its port?
pnpm service:stop     # stops the task's copy until the next sign-in
pnpm service:start    # starts it again now
pnpm service:remove   # stops the task's copy and deletes the task
```

Each is `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\service\service.ps1 <status|stop|start|remove>` where `pnpm` is not found. `stop` and `remove` stop only the task's own processes: `run.mjs` of this repo and the app it started. After `remove`, `Get-ScheduledTask -TaskName JillAndSeek` finds nothing.

## The log

The log is `jillandseek-service.log` in the data home's parent folder: the repo's folder for `data/`, where `*.log` is ignored by git. It is never written inside the data home. Past 1 MB it moves to `jillandseek-service.1.log`, and three old files are kept.

It holds ids, counts and timings only (ADR-0003): the server's own lines, which are written that way, the service's starts, ends and restarts, and from the server's error output only an error's name and its stack frames. Every other line of error output is counted and withheld, since an error's message could quote a listing.

## The manual check

After `install`, sign out and sign in again, wait a minute, and with no terminal open:

```powershell
Invoke-RestMethod http://127.0.0.1:5200/api/health
```

answers with `app: jillandseek`.
