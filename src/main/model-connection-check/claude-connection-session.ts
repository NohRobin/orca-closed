import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { overlayEnvironmentVariables } from '../../shared/shell/launch/environment-overlay'
import { parseJsonWithoutByteOrderMark } from '../../shared/text/byte-order-mark'
import { guardClaudeEndpoint } from '../claude/provider-guard/claude-endpoint-guard'
import { readClaudeSettingsLayers } from '../claude/provider-guard/claude-settings-layers'
import { resolveClaudeSettingsFilePath } from '../claude/configuration/claude-user-settings-file'
import { MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES } from '../text-generation/execution/source-control-generation-limits'
import { ModelConnectionError, modelConnectionProblemFrom } from './model-connection-problem'
import type { ConnectionSession, ConnectionSessionInput } from './model-connection-session'

/** The user's settings file is not loaded (its permissions could reach other folders), so the parts
 *  that choose the model and the key are handed over here. */
async function claudeModelSettings(env: NodeJS.ProcessEnv): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = parseJsonWithoutByteOrderMark(
      await readFile(resolveClaudeSettingsFilePath(env), 'utf8')
    )
    const settings = isRecord(parsed) ? parsed : {}
    return Object.fromEntries(
      ['model', 'apiKeyHelper'].flatMap((key) => (settings[key] ? [[key, settings[key]]] : []))
    )
  } catch {
    return {}
  }
}

function readResult(stdout: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const result = Array.isArray(parsed)
      ? parsed.findLast((entry) => isRecord(entry) && entry.type === 'result')
      : parsed
    return isRecord(result) ? result : null
  } catch {
    return null
  }
}

function runClaude(
  input: ConnectionSessionInput,
  env: NodeJS.ProcessEnv,
  args: string[],
  prompt: string,
  signal: AbortSignal
): Promise<string> {
  const child = input.spawn({
    binary: input.binary,
    args: [...input.prefixArgs, ...args],
    cwd: input.workFolder,
    env,
    stdinMode: 'pipe',
    useCwdForNative: true
  })
  let stdout = ''
  let stderr = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    if (stdout.length < MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
      stdout += chunk
    }
  })
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-16_384)
  })
  const stop = (): void => void input.stop(child).catch(() => undefined)
  signal.addEventListener('abort', stop, { once: true })
  child.stdin?.on('error', () => undefined)
  child.stdin?.end(prompt)
  return new Promise<string>((resolve, reject) => {
    child.once('error', () => reject(new ModelConnectionError('cliFailed')))
    child.once('close', (code: number | null) => {
      if (signal.aborted) {
        reject(signal.reason)
        return
      }
      const result = readResult(stdout)
      if (code === 0 && result?.is_error !== true && typeof result?.result === 'string') {
        resolve(result.result)
        return
      }
      const problem = modelConnectionProblemFrom(result ?? `${stdout}\n${stderr}`)
      reject(new ModelConnectionError(!result && problem === 'unknown' ? 'cliFailed' : problem))
    })
  }).finally(() => signal.removeEventListener('abort', stop))
}

export async function openClaudeConnection(
  input: ConnectionSessionInput
): Promise<ConnectionSession> {
  const { workFolder: cwd } = input
  const settings = JSON.stringify({
    ...(await claudeModelSettings(input.env)),
    disableAllHooks: true
  })
  const layers = await readClaudeSettingsLayers({ env: input.env, cwd }).catch(() => [])
  const merged = layers.reduce<Record<string, string | undefined>>(
    (env, layer) => overlayEnvironmentVariables(env, layer.env, process.platform),
    { ...input.env }
  )
  const guarded = await guardClaudeEndpoint({ env: merged, cwd, args: ['--settings', settings] })
  if (!guarded) {
    throw new ModelConnectionError(
      merged.ANTHROPIC_BASE_URL?.trim() ? 'addressBlocked' : 'addressMissing'
    )
  }
  const configFolder = join(input.ownFolder, 'claude')
  await mkdir(configFolder)
  const env = {
    ...merged,
    ...guarded,
    // Its own folder, so the user's chat list and project list never learn about the check.
    CLAUDE_CONFIG_DIR: configFolder,
    CLAUDE_CODE_MAX_RETRIES: '1'
  }
  return {
    urls: [guarded.ANTHROPIC_BASE_URL!],
    ask: (prompt, { readsFiles, signal }) =>
      runClaude(
        input,
        env,
        [
          '-p',
          '--no-session-persistence',
          '--output-format',
          'json',
          `--tools=${readsFiles ? 'Read' : ''}`,
          '--permission-mode',
          'dontAsk',
          '--strict-mcp-config',
          '--setting-sources=',
          '--settings',
          settings
        ],
        prompt,
        signal
      )
  }
}
