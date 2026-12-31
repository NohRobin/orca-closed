import type { CommandHandler } from '../dispatch/dispatch'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getFlagOrStdinPayload } from '../arguments/flag-or-stdin-payload'
import { getOptionalStringFlagAllowingEmpty, getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { normalizeBrowserPageReference } from '../tab-reference/copied-tab-reference'

export const browserCdpLabHandler: CommandHandler = async ({ flags, client, json }) => {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      '직접 연결 실험실은 이 컴퓨터의 Orca CLI에서만 사용할 수 있습니다.'
    )
  }
  const several = flags.has('steps') || flags.has('steps-stdin')
  const action = several ? 'steps' : getRequiredStringFlag(flags, 'action')
  const response = await client.call<unknown>('browser.tabCdp', {
    action,
    ...(action === 'status'
      ? {}
      : { page: normalizeBrowserPageReference(getRequiredStringFlag(flags, 'page')) }),
    ...(several ? { steps: await readSteps(flags) } : {}),
    ...Object.fromEntries(
      ['element', 'value', 'key']
        .filter((flag) => flags.has(flag))
        .map((flag) => [flag, getOptionalStringFlagAllowingEmpty(flags, flag)])
    )
  })
  printResult(response, json, formatReply)
  if (isRecord(response.result) && (response.result.stopped || response.result.unread)) {
    process.exitCode = 1
  }
}

async function readSteps(flags: Map<string, string | boolean>): Promise<unknown> {
  if (flags.has('action')) {
    throw new RuntimeClientError('invalid_argument', 'Use either --action or --steps, not both')
  }
  try {
    return JSON.parse(await getFlagOrStdinPayload(flags, 'steps'))
  } catch (error) {
    throw error instanceof RuntimeClientError
      ? error
      : new RuntimeClientError('invalid_argument', '--steps must be a JSON array of steps')
  }
}

function formatReply(value: unknown): string {
  if (!isRecord(value) || (typeof value.snapshot !== 'string' && !('done' in value))) {
    return JSON.stringify(value)
  }
  const { done, stopped, failed, notRun, unread, snapshot, blocked } = value
  return [
    done === undefined ? '' : `done: ${String(done)}`,
    stopped ? `stopped: ${String(stopped)}` : '',
    failed ? `failed: ${JSON.stringify(failed)}` : '',
    stopped ? `notRun: ${JSON.stringify(notRun)}` : '',
    unread ? `unread: ${String(unread)}` : '',
    snapshot,
    blocked
  ]
    .filter(Boolean)
    .join('\n\n')
}
