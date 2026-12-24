import type { BrowserFillFormResult } from '../../shared/browser/runtime/runtime-browser-contracts'
import type { CommandHandler } from '../dispatch/dispatch'
import { getFlagOrStdinPayload } from '../arguments/flag-or-stdin-payload'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { getBrowserCommandTarget } from './browser-command-target'
import { formatFillForm } from './browser-format'

export const fillFormHandler: CommandHandler = async ({ flags, client, cwd, json }) => {
  if (!flags.has('page')) {
    throw new RuntimeClientError('invalid_argument', 'Missing required --page')
  }
  const raw = await getFlagOrStdinPayload(flags, 'steps')
  let steps: unknown
  try {
    steps = JSON.parse(raw)
  } catch {
    throw new RuntimeClientError('invalid_argument', '--steps must be a JSON array of steps')
  }
  const target = await getBrowserCommandTarget(flags, cwd, client)
  const result = await client.call<BrowserFillFormResult>('browser.fillForm', {
    steps,
    ...target
  })
  printResult(result, json, formatFillForm)
  // So `fill-form … && click submit` never submits a form that is not as asked.
  const { stopped, mismatched, pageChanged } = result.result
  if (stopped || mismatched || pageChanged) {
    process.exitCode = 1
  }
}
