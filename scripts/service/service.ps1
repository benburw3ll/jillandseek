# Jill and Seek as a sign-in task (#82, docs/service.md): a Scheduled Task of this Windows account
# that starts the app when the owner signs in, with no window, and keeps it running.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\service\service.ps1 <action>
#
#   install   registers the task for this account only (no admin rights) and starts it now.
#             -TakeOver first stops a Jill and Seek already answering on the port (one started in a
#             terminal, say), so the task's copy can take its place. -NoStart waits for the next
#             sign-in. -DryRun shows what would be registered and registers nothing.
#   status    says whether the task is there and whether the app answers on its port.
#   stop      stops the task's copy of the app until the next sign-in, or `start`.
#   start     starts the task now.
#   remove    stops the task's copy of the app and deletes the task.
#
# The task runs scripts\service\run.mjs under conhost's headless mode, so no window opens. It
# touches nothing but the one task, and stops no process but the task's own and, with -TakeOver,
# the one that answers as Jill and Seek on the app's port. Works in Windows PowerShell 5.1.
param(
  [Parameter(Position = 0, Mandatory = $true)]
  [ValidateSet('install', 'status', 'stop', 'start', 'remove')]
  [string]$Action,
  # The task's name. Another one is only for trying the script on a throwaway task.
  [string]$TaskName = 'JillAndSeek',
  # node.exe, when it is not the one on PATH.
  [string]$Node = '',
  [switch]$TakeOver,
  [switch]$NoStart,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$runScript = Join-Path $PSScriptRoot 'run.mjs'
$user = "$env:USERDOMAIN\$env:USERNAME"

function Stop-WithMessage([string]$Message) {
  Write-Host "service: $Message"
  exit 1
}

function Get-AppPort {
  if ([string]::IsNullOrWhiteSpace($env:JILL_PORT)) { return 5200 }
  return [int]$env:JILL_PORT
}

# The data home as the app reads it: JILL_HOME, a relative one read from the repo's root, or data\.
function Get-DataHome {
  $given = $env:JILL_HOME
  if ([string]::IsNullOrWhiteSpace($given)) { return (Join-Path $repoRoot 'data') }
  if ([IO.Path]::IsPathRooted($given)) { return [IO.Path]::GetFullPath($given) }
  return [IO.Path]::GetFullPath((Join-Path $repoRoot $given))
}

function Get-LogFile { return (Join-Path (Split-Path -Parent (Get-DataHome)) 'jillandseek-service.log') }

function Get-Task {
  try { return (Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop) } catch { return $null }
}

# What answers on the app's port: Jill and Seek's health, or $null.
function Get-Health {
  try {
    return (Invoke-RestMethod -Uri "http://127.0.0.1:$(Get-AppPort)/api/health" -TimeoutSec 5 -UseBasicParsing)
  } catch {
    return $null
  }
}

# The task's own processes: run.mjs of this repo, and the app each one started.
function Get-ServiceProcesses {
  $all = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'")
  $runners = @($all | Where-Object {
      $_.CommandLine -and $_.CommandLine.IndexOf($runScript, [StringComparison]::OrdinalIgnoreCase) -ge 0
    })
  $ids = @($runners | ForEach-Object { $_.ProcessId })
  $apps = @($all | Where-Object { $ids -contains $_.ParentProcessId })
  return @{ Runners = $runners; Apps = $apps }
}

# Stops the task's copy: run.mjs first, so it doesn't start the app again, then the app.
function Stop-ServiceApp {
  $found = Get-ServiceProcesses
  foreach ($p in @($found.Runners) + @($found.Apps)) {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  }
  if ($null -ne (Get-Task)) {
    try { Stop-ScheduledTask -TaskName $TaskName -TaskPath '\' } catch { }
  }
  return ($found.Runners.Count + $found.Apps.Count)
}

function Show-Status {
  $task = Get-Task
  if ($null -eq $task) {
    Write-Host "service: no task named $TaskName"
  } else {
    $info = Get-ScheduledTaskInfo -TaskName $TaskName -TaskPath '\'
    Write-Host "service: task $TaskName is $($task.State), last run $($info.LastRunTime), result $($info.LastTaskResult)"
  }
  $health = Get-Health
  if ($null -ne $health -and $health.app -eq 'jillandseek') {
    Write-Host "service: Jill and Seek answers on port $(Get-AppPort) (version $($health.version), schema $($health.schemaVersion))"
  } else {
    Write-Host "service: Jill and Seek does not answer on port $(Get-AppPort)"
  }
  $found = Get-ServiceProcesses
  Write-Host "service: the task's processes: $($found.Runners.Count) runner, $($found.Apps.Count) app"
  Write-Host "service: log $(Get-LogFile)"
}

switch ($Action) {
  'install' {
    if ($Node -eq '') {
      $cmd = Get-Command node -ErrorAction SilentlyContinue
      if ($null -eq $cmd) { Stop-WithMessage 'node is not on PATH. Pass -Node with the full path to node.exe. Nothing was registered.' }
      $Node = $cmd.Source
    }
    $Node = [IO.Path]::GetFullPath($Node)
    if (-not (Test-Path -LiteralPath $Node)) { Stop-WithMessage "no node.exe at $Node. Nothing was registered." }
    if (-not (Test-Path -LiteralPath $runScript)) { Stop-WithMessage "no run script at $runScript. Nothing was registered." }
    $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
    if (-not (Test-Path -LiteralPath $conhost)) { Stop-WithMessage 'conhost.exe was not found. Nothing was registered.' }

    $arguments = "--headless `"$Node`" `"$runScript`""
    $taskAction = New-ScheduledTaskAction -Execute $conhost -Argument $arguments -WorkingDirectory $repoRoot
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    # Half a minute after sign-in, so the network is up and the sign-in is not slowed.
    $trigger.Delay = 'PT30S'
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    # No time limit (the default stops a task after 3 days), and started again if it fails.
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
      -MultipleInstances IgnoreNew
    $description = 'Starts Jill and Seek (scripts\service\run.mjs) at sign-in, with no window, and keeps it running. Remove it with scripts\service\service.ps1 remove.'

    if ($DryRun) {
      Write-Host "service: dry run, nothing registered"
      Write-Host "  task      \$TaskName, for $user only, at sign-in after 30 seconds, no admin rights"
      Write-Host "  runs      $conhost $arguments"
      Write-Host "  in        $repoRoot"
      Write-Host "  settings  no time limit, on battery too, one copy, restarted up to 3 times a minute apart"
      Write-Host "  port      $(Get-AppPort), data home $(Get-DataHome)"
      Write-Host "  log       $(Get-LogFile)"
      exit 0
    }

    if ($null -ne (Get-Task)) {
      $stopped = Stop-ServiceApp
      Write-Host "service: replacing the task $TaskName (stopped $stopped of its processes)"
    }
    if ($TakeOver) {
      $health = Get-Health
      if ($null -ne $health -and $health.app -eq 'jillandseek') {
        $listener = @(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort (Get-AppPort) -State Listen -ErrorAction SilentlyContinue)
        foreach ($l in $listener) { Stop-Process -Id $l.OwningProcess -Force -ErrorAction SilentlyContinue }
        Write-Host "service: stopped the Jill and Seek that answered on port $(Get-AppPort)"
        Start-Sleep -Seconds 2
      }
    }
    Register-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $taskAction -Trigger $trigger -Principal $principal `
      -Settings $settings -Description $description -Force | Out-Null
    Write-Host "service: task $TaskName registered: Jill and Seek starts when $user signs in"
    if ($NoStart) { exit 0 }
    Start-ScheduledTask -TaskName $TaskName -TaskPath '\'
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 2
      $health = Get-Health
      if ($null -ne $health -and $health.app -eq 'jillandseek') { break }
    }
    Show-Status
  }
  'status' { Show-Status }
  'stop' {
    $stopped = Stop-ServiceApp
    Write-Host "service: stopped $stopped of the task's processes; it starts again at the next sign-in"
  }
  'start' {
    if ($null -eq (Get-Task)) { Stop-WithMessage "no task named $TaskName. Run install first." }
    Start-ScheduledTask -TaskName $TaskName -TaskPath '\'
    Write-Host "service: task $TaskName started"
  }
  'remove' {
    $task = Get-Task
    $stopped = Stop-ServiceApp
    if ($null -eq $task) {
      Write-Host "service: no task named $TaskName (stopped $stopped stray processes)"
    } else {
      Unregister-ScheduledTask -TaskName $TaskName -TaskPath '\' -Confirm:$false
      Write-Host "service: task $TaskName removed (stopped $stopped of its processes)"
    }
  }
}
