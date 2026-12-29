// Which processes an agent's run consists of, by process ID and parent, so none outside its own folder
// is missed. A failure to list them throws: it says nothing about what is still running.
import { basename } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { run, windows } from './installed-orca-session.mjs'

const WINDOWS_LIST = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | ForEach-Object {
  @{ pid = $_.ProcessId; parent = $_.ParentProcessId; since = "$(if ($_.CreationDate) { $_.CreationDate.Ticks })"
     name = $_.Name; command = "$($_.ExecutablePath) $($_.CommandLine)" } })`

/** Every process now. `since` tells apart two that got the same ID. */
export async function listProcesses() {
  const listed = windows
    ? JSON.parse(await run('powershell.exe', ['-NoProfile', '-Command', WINDOWS_LIST]))
    : (
        await run('ps', ['-axww', '-o', 'pid=,ppid=,lstart=,command='], {
          env: { ...process.env, LC_ALL: 'C' }
        })
      )
        .split('\n')
        .flatMap((line) => {
          const [, pid, parent, since, command] =
            /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/.exec(line) ?? []
          return pid ? [{ pid: Number(pid), parent: Number(parent), since, command }] : []
        })
  if (!listed.some(({ pid }) => pid === process.pid)) {
    throw new Error('The list of processes lacks this one')
  }
  return listed
}

/** Those run from any of `paths`. */
export const processesUnder = (listed, paths) =>
  listed.filter(({ command }) =>
    paths.some((path) => command.toLowerCase().includes(path.toLowerCase()))
  )

/** What `app` started for the CLI at `paths`: from each process of the CLI up to the one right under
 *  the app, and everything below that. */
export function startedFor(listed, paths, app) {
  const byPid = new Map(listed.map((one) => [one.pid, one]))
  // An ID can be used again: a parent is never younger than its child.
  const parentOf = (one) => {
    const parent = byPid.get(one.parent)
    return parent && parent !== one && !isYounger(parent, one) ? parent : undefined
  }
  const isApp = (one) =>
    windows
      ? one.name.toLowerCase() === basename(app).toLowerCase()
      : one.command.startsWith(app) || one.command.includes('Helper')
  const found = new Set()
  for (const cli of processesUnder(listed, paths)) {
    const above = []
    let one = cli
    while (one && !isApp(one)) {
      above.push(one)
      one = parentOf(one)
    }
    // A process whose parent is gone, as of a server left in the background, stands for itself.
    for (const each of one ? above : [cli]) {
      found.add(each)
    }
  }
  for (let size = -1; size !== found.size;) {
    size = found.size
    for (const one of listed) {
      if (found.has(parentOf(one))) {
        found.add(one)
      }
    }
  }
  return [...found]
}

function isYounger(one, other) {
  const at = ({ since }) => (windows ? Number(since) : Date.parse(since))
  return at(one) > at(other)
}

export const stillRunning = (processes, now) =>
  processes.filter(({ pid, since }) => now.some((one) => one.pid === pid && one.since === since))

export const describeProcess = ({ pid, parent, command }) =>
  `  ${pid} (from ${parent}) ${command.slice(0, 160)}`

/** Whether `ended` holds within so many seconds. What it throws is thrown. */
export async function endsWithin(seconds, ended) {
  for (const end = Date.now() + seconds * 1000; ; await delay(200)) {
    if (await ended()) {
      return true
    }
    if (Date.now() > end) {
      return false
    }
  }
}
