import { spawnProcess } from '@orca/process-host'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, createConnection } from 'node:net'
import { join, delimiter, isAbsolute } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { forceTerminateProcessTree } from '@orca/process-host/process-tree-termination'
import { z } from 'zod'
import type {
  ProjectCommand,
  ProjectRequest,
  ProjectRun,
  ProjectSnapshot
} from '../../shared/project-tools'
import { catalog } from './catalog'

const host = '127.0.0.1'
const reserved = new Set<number>()
async function reserve(start: number) {
  for (let port = start; port < start + 100; port++) {
    if (reserved.has(port)) {
      continue
    }
    reserved.add(port)
    const free = await new Promise<boolean>((resolve, reject) => {
      const server = createServer()
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
          resolve(false)
        } else {
          reject(error)
        }
      })
      server.listen(port, host, () => server.close(() => resolve(true)))
    }).catch((error) => {
      reserved.delete(port)
      throw error
    })
    if (free) {
      return port
    }
    reserved.delete(port)
  }
  throw new Error('사용 가능한 포트가 없습니다.')
}

async function invocation(root: string, command: ProjectCommand, port?: number) {
  const windows = process.platform === 'win32'
  const paths = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)
  const node = paths.map((p) => join(p, windows ? 'node.exe' : 'node')).find((p) => existsSync(p))
  if (command.server === 'storybook' || command.prettierTargets) {
    const tool = command.prettierTargets ? 'prettier' : 'storybook'
    const base = join(root, 'node_modules', tool)
    const { bin } = z
      .object({ bin: z.union([z.string(), z.record(z.string(), z.string())]) })
      .parse(JSON.parse(await readFile(join(base, 'package.json'), 'utf8')))
    if (!node) {
      throw new Error('PATH에서 Node.js를 찾지 못했습니다.')
    }
    const entry = join(base, typeof bin === 'string' ? bin : bin[tool])
    if (command.prettierTargets) {
      return { file: node, args: [entry, '--check', '--', ...command.prettierTargets] }
    }
    return {
      file: node,
      args: [
        entry,
        'dev',
        '--port',
        String(port),
        '--host',
        host,
        '--exact-port',
        '--ci',
        '--no-open'
      ]
    }
  }
  const args = ['--offline', '--ignore-scripts', 'run', command.script]
  if (port) {
    args.push('--', '--port', String(port), '--strictPort', '--host', host)
  }
  if (!windows) {
    return { file: 'npm', args }
  }
  const npm = paths
    .map((p) => join(p, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    .find((p) => existsSync(p))
  if (!node || !npm) {
    throw new Error('PATH에서 Node.js 또는 npm을 찾지 못했습니다.')
  }
  return { file: node, args: [npm, ...args] }
}

type Job = {
  run: ProjectRun
  done: Promise<void>
  child?: ReturnType<typeof spawnProcess>
  stopping?: Promise<void>
}
type Session = { closing?: boolean; view: ProjectSnapshot; jobs: Map<string, Job> }
const sessions = new Map<string, Session>()
function start(session: Session, command: ProjectCommand) {
  const { view, jobs } = session
  const { revision, root } = view
  const run: ProjectRun = { status: 'running', log: '' }
  const { promise: done, resolve: finished } = Promise.withResolvers<void>()
  const job: Job = { run, done }
  jobs.set(command.name, job)
  view.runs[command.name] = run
  let timer: NodeJS.Timeout | undefined
  const append = (data: string) => {
    run.log = (run.log + stripVTControlCharacters(data)).slice(-24000)
  }
  const finish = (ok: boolean) => {
    clearTimeout(timer)
    if (run.port) {
      reserved.delete(run.port)
    }
    if (run.status === 'running') {
      run.status = ok ? 'passed' : 'failed'
    }
    if (jobs.get(command.name) === job) {
      jobs.delete(command.name)
    }
    finished()
  }
  async function launch() {
    if (command.server) {
      run.port = await reserve(
        command.server === 'storybook' ? 6006 : command.name === 'preview' ? 4173 : 5173
      )
    }
    const { file, args } = await invocation(root, command, run.port)
    if ((await catalog(root)).revision !== revision) {
      throw new Error('설정이 변경되었습니다. 다시 확인하세요.')
    }
    if (run.status !== 'running') {
      finish(false)
      return
    }
    const child = spawnProcess({
      program: file,
      args,
      cwd: root,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        STORYBOOK_DISABLE_TELEMETRY: '1',
        npm_config_offline: 'true',
        npm_config_update_notifier: 'false',
        BROWSER: 'none'
      }
    })
    job.child = child
    child.stdout?.setEncoding('utf8').on('data', append)
    child.stderr?.setEncoding('utf8').on('data', append)
    child.on('error', (error) => append(error.message))
    child.once('close', (code, signal) => {
      append(`\n종료: ${String(signal ?? code)}`)
      finish(code === 0)
    })
    const port = run.port
    if (port) {
      let delay = 400
      const probe = () => {
        const socket = createConnection({ host, port })
        socket.setTimeout(500, () => socket.destroy())
        socket.once('error', () => {
          run.ready = false
        })
        socket.once('connect', () => {
          run.ready = true
          socket.destroy()
        })
        socket.once('close', () => {
          if (run.status === 'running') {
            delay = Math.min(delay * 2, 5000)
            timer = setTimeout(probe, delay)
          }
        })
      }
      timer = setTimeout(probe, delay)
    }
  }
  void launch().catch((error) => {
    append(String(error))
    finish(false)
  })
}

async function stop(job: Job) {
  if (job.stopping) {
    return job.stopping
  }
  const child = job.child
  if (!child) {
    job.run.status = 'cancelled'
    return job.done
  }
  job.stopping = (async () => {
    if (!(await forceTerminateProcessTree(child))) {
      throw new Error('프로세스 종료를 확인할 수 없습니다.')
    }
    job.run.status = 'cancelled'
    await job.done
  })().finally(() => {
    job.stopping = undefined
  })
  return job.stopping
}
export async function closeProject(id: string) {
  const session = sessions.get(id)
  if (!session) {
    return
  }
  session.closing = true
  try {
    await Promise.all([...session.jobs.values()].map(stop))
    if (sessions.get(id) === session) {
      sessions.delete(id)
    }
  } finally {
    session.closing = false
  }
}
export function closeProjects() {
  for (const id of sessions.keys()) {
    void closeProject(id).catch(console.error)
  }
}

export async function projectRequest(root: string, req: ProjectRequest): Promise<ProjectSnapshot> {
  const id = req.worktreeId
  let session = sessions.get(id)
  if (!session) {
    const spec = await catalog(root)
    session = sessions.get(id) ?? { view: { ...spec, trusted: false, runs: {} }, jobs: new Map() }
    sessions.set(id, session)
  }
  const { view, jobs } = session
  if (req.action === 'status') {
    return view
  }
  if (req.action === 'stop') {
    await Promise.all(
      req.names.map(async (name) => {
        const job = jobs.get(name)
        if (job) {
          await stop(job)
        }
      })
    )
    return view
  }
  const spec = await catalog(root)
  if (session.closing || sessions.get(id) !== session) {
    throw new Error('닫힌 작업 공간입니다.')
  }
  if (view.revision !== spec.revision) {
    for (const old of view.commands) {
      if (jobs.has(old.name) && !spec.commands.some((c) => c.name === old.name)) {
        spec.commands.push({ ...old, blocked: '설정에서 삭제되었습니다. 중지 후 새로고침하세요.' })
      }
    }
    Object.assign(view, spec, {
      trusted: false,
      runs: Object.fromEntries([...jobs].map(([name, job]) => [name, job.run]))
    })
  }
  if (req.action === 'inspect' && !jobs.size) {
    view.commands = spec.commands
  }
  if (req.action === 'run') {
    if (req.revision !== view.revision || (!view.trusted && req.approve !== true)) {
      throw new Error('설정이 변경되었거나 승인되지 않았습니다. 새로고침하세요.')
    }
    const selected = req.names.map((name) => {
      const command = view.commands.find((c) => c.name === name)
      if (!command || command.blocked) {
        throw new Error('허용되지 않은 스크립트입니다.')
      }
      return command
    })
    view.trusted = true
    for (const command of selected) {
      if (!jobs.has(command.name)) {
        start(session, command)
      }
    }
  }
  return view
}
