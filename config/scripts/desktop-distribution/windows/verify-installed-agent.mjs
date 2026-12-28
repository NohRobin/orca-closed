// Runs an installed Orca with a stand-in `claude`: checks that a prompt arrives unchanged, and that
// closing its terminal ends the agent and what it started.
// Usage: node verify-installed-agent.mjs <work folder> <orca cli> <app> [app arguments...]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runProcess, spawnProcess } from '@orca/process-host'

const [work, cli, app, ...appArgs] = process.argv.slice(2)
if (!work || !cli || !app) {
  throw new Error('usage: verify-installed-agent.mjs <work folder> <orca cli> <app> [arguments...]')
}
const PROMPT = [
  '첫 줄 "큰따옴표" \'작은따옴표\' ‘둥근 따옴표’',
  '둘째 줄 100% $HOME $(whoami) `n %PATH% & | < > ^ ;',
  '빈 줄 다음 경로 C:\\작업 폴더\\'
].join('\n')
const folder = resolve(work)
const bin = join(folder, 'bin')
const records = join(folder, 'records')
const project = join(folder, 'sample project')
for (const path of [bin, records, project]) {
  mkdirSync(path, { recursive: true })
}

const WINDOWS_AGENT = `
using System; using System.Diagnostics; using System.IO; using System.Text; using System.Threading;
public static class Agent {
  public static int Main(string[] args) {
    if (Array.IndexOf(args, "--version") >= 0) { Console.WriteLine("2.1.0 (Claude Code)"); return 0; }
    var child = Process.Start(new ProcessStartInfo("ping.exe", "-n 600 127.0.0.1") { UseShellExecute = false, RedirectStandardOutput = true });
    var lines = new string[args.Length + 2];
    lines[0] = Process.GetCurrentProcess().Id.ToString(); lines[1] = child.Id.ToString();
    for (var i = 0; i < args.Length; i++) lines[i + 2] = Convert.ToBase64String(Encoding.UTF8.GetBytes(args[i]));
    var file = Path.Combine(Environment.GetEnvironmentVariable("ORCA_CHECK_RECORDS"), child.Id + ".txt");
    File.WriteAllLines(file + ".tmp", lines); File.Move(file + ".tmp", file);
    Thread.Sleep(Timeout.Infinite); return 0;
  }
}`
const POSIX_AGENT = `#!/usr/bin/env node
const { spawn } = require('node:child_process'); const fs = require('node:fs')
const args = process.argv.slice(2)
if (args.includes('--version')) { console.log('2.1.0 (Claude Code)'); process.exit(0) }
const child = spawn('sleep', ['600'], { stdio: 'ignore' })
const file = ${JSON.stringify(records)} + '/' + child.pid + '.txt'
fs.writeFileSync(file + '.tmp', [process.pid, child.pid, ...args.map((a) => Buffer.from(a).toString('base64'))].join('\\n'))
fs.renameSync(file + '.tmp', file); setInterval(() => {}, 60000)
`

async function run(program, args, options = {}) {
  const result = await runProcess({ program, args, timeoutMs: 60_000, ...options })
  if (result.code !== 0) {
    throw new Error(`${program} ${args[0]} failed: ${result.stdout}${result.stderr}`)
  }
  return result.stdout
}

if (process.platform === 'win32') {
  const source = join(folder, 'agent.cs')
  writeFileSync(source, WINDOWS_AGENT)
  await run('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Add-Type -Path '${source}' -OutputType ConsoleApplication -OutputAssembly '${join(bin, 'claude.exe')}'`
  ])
} else {
  writeFileSync(join(bin, 'claude'), POSIX_AGENT, { mode: 0o755 })
}

const env = {
  ...process.env,
  PATH: `${bin}${delimiter}${process.env.PATH}`,
  ORCA_CHECK_RECORDS: records,
  ORCA_BACKGROUND_LAUNCH: '1',
  // Orca refuses to start Claude Code without a model address inside the network.
  ANTHROPIC_BASE_URL: 'http://127.0.0.1:9'
}
const orca = async (...args) => JSON.parse(await run(cli, [...args, '--json'], { env }))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(500)) {
    const found = await check()
    if (found) {
      return found
    }
  }
  throw new Error(`Timed out: ${what}`)
}

const desktop = spawnProcess({ program: app, args: appArgs, env, stdio: 'ignore' })
let pids = []
try {
  await until('Orca to become ready', 120, () =>
    orca('status').then(
      (status) => JSON.stringify(status).includes('"reachable":true'),
      () => false
    )
  )
  await orca('repo', 'add', '--path', project, '--kind', 'folder')
  const launched = await orca(
    'agent',
    'launch',
    '--agent',
    'claude',
    '--surface',
    'terminal',
    '--worktree',
    `path:${project}`,
    '--prompt',
    PROMPT
  )
  const record = await until('the agent to start', 60, () =>
    readdirSync(records).find((name) => name.endsWith('.txt'))
  )
  const [agent, child, ...encoded] = readFileSync(join(records, record), 'utf8')
    .trim()
    .split(/\r?\n/)
  pids = [Number(agent), Number(child)]
  const args = encoded.map((arg) => Buffer.from(arg, 'base64').toString('utf8'))
  if (!args.includes(PROMPT)) {
    throw new Error(`The prompt arrived changed: ${JSON.stringify(args)}`)
  }
  console.log('PASS the prompt with quotes, lines and special characters arrived unchanged')
  if (!pids.every(alive)) {
    throw new Error('The agent ended by itself')
  }
  const handle = /"handle":"([^"]+)"/.exec(JSON.stringify(launched))?.[1]
  if (!handle) {
    throw new Error(`No terminal in the launch result: ${JSON.stringify(launched)}`)
  }
  await orca('terminal', 'close', '--terminal', handle)
  await until('the agent and its child to end', 20, () => !pids.some(alive))
  console.log('PASS closing the terminal ended the agent and the program it started')
} catch (error) {
  console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  for (const pid of pids.filter(alive)) {
    process.kill(pid)
  }
  desktop.kill()
}
