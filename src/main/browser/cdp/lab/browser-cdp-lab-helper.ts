import { app } from 'electron'
import { access, chmod, mkdir } from 'node:fs/promises'
import { runProcess } from '@orca/process-host'
import type { BrowserCdpLabPageAction } from '../../../../shared/rpc-contract/browser/browser-cdp-lab-params'
import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { agentBrowserBinaryCandidates } from '../../agent-browser/helper-process/agent-browser-binary'
import {
  getOwnedAgentBrowserSocketDirectory,
  pointAtEmptyAgentBrowserConfig
} from '../../agent-browser/helper-process/agent-browser-process-environment'
import { isolateFromUserAgentBrowserSettings } from '../../agent-browser/helper-process/agent-browser-user-settings-isolation'
import { BrowserError } from '../../browser-error'
import type { BrowserCdpLabLease } from './browser-cdp-lab-lease'

const COMMAND_TIMEOUT_MS = 12_000
const CLOSE_TIMEOUT_MS = 3_000
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024
// A model can think for minutes between two steps.
const HELPER_IDLE_TIMEOUT_MS = 5 * 60_000

function helperArgs(action: BrowserCdpLabPageAction): string[] {
  switch (action.action) {
    case 'snapshot':
      return ['snapshot', '-i']
    case 'click':
      return ['click', action.element]
    case 'fill':
      return ['fill', action.element, action.value]
    case 'press':
      return ['press', action.key]
  }
}

/** Never a bare name, which would run whatever PATH finds. */
async function shippedHelper(): Promise<string> {
  for (const path of agentBrowserBinaryCandidates()) {
    try {
      await access(path)
      return path
    } catch {}
  }
  throw new BrowserError('browser_error', '설치 파일에 든 agent-browser를 찾을 수 없습니다.')
}

async function helperEnvironment(userDataPath: string): Promise<NodeJS.ProcessEnv> {
  const env = isolateFromUserAgentBrowserSettings(process.env, ['AGENT_BROWSER_SOCKET_DIR'])
  env.AGENT_BROWSER_IDLE_TIMEOUT_MS = String(HELPER_IDLE_TIMEOUT_MS)
  env.AGENT_BROWSER_NO_AUTO_DIALOG = '1'
  env.AGENT_BROWSER_NO_VERSION_CHECK = '1'
  const socketDirectory = getOwnedAgentBrowserSocketDirectory({
    inheritedEnv: process.env,
    platform: process.platform,
    userDataPath
  })
  if (socketDirectory) {
    await mkdir(socketDirectory, { recursive: true, mode: 0o700 })
    await chmod(socketDirectory, 0o700)
    env.AGENT_BROWSER_SOCKET_DIR = socketDirectory
  }
  await pointAtEmptyAgentBrowserConfig(env, userDataPath)
  return env
}

async function runHelper(
  session: string,
  args: string[],
  timeoutMs: number,
  endpoint?: string
): Promise<string> {
  const binary = await shippedHelper()
  const userDataPath = app.getPath('userData')
  const env = await helperEnvironment(userDataPath)
  if (endpoint) {
    // Process arguments are readable by every user of the computer.
    env.AGENT_BROWSER_CDP = endpoint
  }
  const { stdout } = await runProcess({
    program: binary,
    args: ['--session', session, '--json', ...args],
    env,
    cwd: userDataPath,
    timeoutMs,
    maxOutputBytes: MAX_OUTPUT_BYTES
  })
  return endpoint ? stdout.replaceAll(endpoint, '[address]') : stdout
}

export async function runBrowserCdpLabHelper(
  lease: BrowserCdpLabLease,
  action: BrowserCdpLabPageAction
): Promise<Record<string, unknown>> {
  const endpoint = await lease.endpoint
  const output = await runHelper(lease.name, helperArgs(action), COMMAND_TIMEOUT_MS, endpoint)
  if (lease.ended) {
    throw new BrowserError('browser_error', '실행하는 동안 직접 연결이 끊겼습니다.')
  }
  let reply: unknown
  try {
    reply = JSON.parse(output)
  } catch {}
  if (!isRecord(reply) || reply.success !== true) {
    const reason = isRecord(reply) && typeof reply.error === 'string' ? `: ${reply.error}` : '.'
    throw new BrowserError(
      'browser_error',
      `직접 연결 명령이 실패했습니다. snapshot을 다시 실행해 화면을 확인하세요${reason}`
    )
  }
  // Its bookkeeping names the address and tells an agent nothing.
  const { lifecycle: _lifecycle, ...data } = isRecord(reply.data) ? reply.data : {}
  return data
}

export function closeBrowserCdpLabHelper(lease: string): void {
  void runHelper(lease, ['close'], CLOSE_TIMEOUT_MS).catch(() => {})
}
