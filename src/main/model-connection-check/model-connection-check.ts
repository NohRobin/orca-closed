import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MODEL_CONNECTION_STEP_TIMEOUT_MS,
  type ModelConnectionAgent,
  type ModelConnectionProblem,
  type ModelConnectionResult,
  type ModelConnectionStep
} from '../../shared/model-connection/model-connection-check'
import { planAgentBinary } from '../../shared/agent-launch/startup/agent-command-plan'
import { removeTree } from '../../shared/file-write/windows-transient-lock-removal'
import { overlayEnvironmentVariables } from '../../shared/shell/launch/environment-overlay'
import { managedGenerationBinary } from '../text-generation/execution/managed-generation-binary'
import {
  findSourceControlAgentBinary,
  spawnSourceControlAgent
} from '../text-generation/execution/source-control-agent-launch'
import { killSourceControlAgentProcess } from '../text-generation/execution/source-control-agent-termination'
import { openClaudeConnection } from './claude-connection-session'
import { openOpenCodeConnection } from './opencode-connection-session'
import { modelAddressAnswers } from './model-address-reachability'
import { ModelConnectionError } from './model-connection-problem'

const SAMPLE_FILE = 'orca-check.txt'
const ANSWER_PROMPT = '한국어로 한 문장만 짧게 인사해 주세요. 도구는 쓰지 마세요.'

export type ModelConnectionCheckInput = {
  agent: ModelConnectionAgent
  /** The environment this agent's chats and terminals start with. */
  env: NodeJS.ProcessEnv
  commandOverride?: string
  signal: AbortSignal
  onStep?: (step: ModelConnectionStep) => void
  stepTimeoutMs?: number
}

async function agentCommand(
  { agent, env, commandOverride, signal }: ModelConnectionCheckInput,
  cwd: string
) {
  const plan = planAgentBinary(
    agent,
    commandOverride,
    process.platform === 'win32' ? 'literal' : 'escape'
  )
  if (!plan.ok) {
    throw new ModelConnectionError('cliMissing')
  }
  const merged = plan.env ? overlayEnvironmentVariables(env, plan.env, process.platform) : env
  const managed = commandOverride?.trim()
    ? null
    : await managedGenerationBinary(agent, plan, { kind: 'local', cwd, env }, true, signal)
  const binary =
    managed ??
    (await findSourceControlAgentBinary({
      binary: plan.binary,
      cwd,
      env: merged,
      useCwdForNative: true,
      signal
    }))
  signal.throwIfAborted()
  if (!binary) {
    throw new ModelConnectionError('cliMissing')
  }
  return { binary, prefixArgs: plan.prefixArgs, env: merged }
}

/** Runs the real CLI, only when asked: reaches the address, asks for Korean, then has it read a
 *  sample file. A word written only in that file proves the tool's result came back. */
export async function checkModelConnection(
  input: ModelConnectionCheckInput
): Promise<ModelConnectionResult> {
  const { signal } = input
  let step: ModelConnectionStep = 'address'
  const begin = (next: ModelConnectionStep): void => {
    step = next
    input.onStep?.(next)
  }
  let timedOut: AbortSignal | undefined
  const limited = (): AbortSignal => {
    timedOut = AbortSignal.timeout(input.stepTimeoutMs ?? MODEL_CONNECTION_STEP_TIMEOUT_MS)
    return AbortSignal.any([signal, timedOut])
  }
  const failed = (problem: ModelConnectionProblem): ModelConnectionResult => ({
    status: 'failed',
    // A run that never reached the server says the address step was wrong after all.
    step: problem === 'connectionFailed' || problem === 'addressBlocked' ? 'address' : step,
    problem
  })
  let ownFolder: string | undefined
  try {
    signal.throwIfAborted()
    begin('address')
    ownFolder = await realpath(await mkdtemp(join(tmpdir(), 'orca-model-check-')))
    const workFolder = join(ownFolder, 'work')
    await mkdir(workFolder)
    const word = `ORCA-${randomBytes(4).toString('hex').toUpperCase()}`
    const sample = join(workFolder, SAMPLE_FILE)
    await writeFile(sample, `연결 확인용 예제 파일입니다.\n확인 단어: ${word}\n`)

    const command = await agentCommand(input, workFolder)
    const session = await (
      input.agent === 'claude' ? openClaudeConnection : openOpenCodeConnection
    )({
      ...command,
      ownFolder,
      workFolder,
      spawn: spawnSourceControlAgent,
      stop: killSourceControlAgentProcess
    })
    const answers = await modelAddressAnswers(session.urls, command.env, signal)
    signal.throwIfAborted()
    if (!answers) {
      return failed('connectionFailed')
    }

    begin('answer')
    const answer = await session.ask(ANSWER_PROMPT, { readsFiles: false, signal: limited() })
    if (!/[가-힣]/.test(answer)) {
      return failed('answerNotKorean')
    }

    begin('tool')
    const read = await session.ask(
      `파일 읽기 도구로 "${sample}" 파일을 읽고, 파일에 적힌 확인 단어만 그대로 답해 주세요.`,
      { readsFiles: true, signal: limited() }
    )
    return read.toUpperCase().includes(word) ? { status: 'passed' } : failed('toolFormat')
  } catch (error) {
    if (signal.aborted) {
      return { status: 'canceled' }
    }
    if (timedOut?.aborted) {
      return failed('timedOut')
    }
    if (error instanceof ModelConnectionError) {
      return failed(error.problem)
    }
    console.warn('[model-connection-check] The check could not run')
    return failed('unknown')
  } finally {
    if (ownFolder) {
      await removeTree(ownFolder).catch(() =>
        console.warn('[model-connection-check] The check folder could not be removed')
      )
    }
  }
}
