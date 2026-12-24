import type { BrowserFillFormResult } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { BrowserFormStep } from '../../../../shared/rpc-contract/browser/browser-form-params'
import { assertClipboardTextWriteWithinLimitWithYield } from '../../../../shared/clipboard/clipboard-text'
import { BrowserError } from '../../browser-error'
import {
  CHECK_FORM_FIELD_FUNCTION,
  FORM_FIELD_HOLDS_FUNCTION,
  FORM_FIELD_STEP_FUNCTIONS
} from '../../cdp/input/browser-form-field-functions'
import { watchFormPage, type FormPageWatch } from '../observation/agent-browser-form-page-watch'
import type { CapturedTarget } from './agent-browser-bridge-element-calls'
import { AgentBrowserBridgeInputCommands } from './agent-browser-bridge-input-commands'

type FormField = { step: BrowserFormStep; target: CapturedTarget }

// Failures of one field. Anything else (lost access, wrong URL, closed tab) fails the whole command.
const FIELD_FAILURE_CODES = new Set([
  'browser_element_not_interactable',
  'browser_eval_error',
  'browser_cdp_error',
  'browser_focus_guard_unavailable',
  'browser_user_composing'
])

const stepValue = (step: BrowserFormStep): string => ('value' in step ? step.value : '')

export abstract class AgentBrowserBridgeFormCommands extends AgentBrowserBridgeInputCommands {
  /** Sets independent fields of the screen the agent last saw. It never clicks, submits or retries. */
  async fillForm(
    steps: readonly BrowserFormStep[],
    worktreeId?: string,
    browserPageId?: string
  ): Promise<BrowserFillFormResult> {
    for (const step of steps) {
      await assertClipboardTextWriteWithinLimitWithYield(stepValue(step))
    }
    return this.enqueuePageAction(
      worktreeId,
      browserPageId,
      async (sessionName, target) => {
        const watch = watchFormPage(this.requireTargetWebContents(target))
        try {
          const fields = await this.findFormFields(sessionName, steps, watch)
          return await this.setFormFields(sessionName, fields, watch)
        } finally {
          watch.stop()
        }
      },
      { requireScopedTarget: true, elements: steps.map((step) => step.element) }
    )
  }

  /** Resolves and checks every field first, so a bad ref or value changes nothing. */
  private async findFormFields(
    sessionName: string,
    steps: readonly BrowserFormStep[],
    watch: FormPageWatch
  ): Promise<FormField[]> {
    const fields: FormField[] = []
    try {
      for (const step of steps) {
        this.assertCommandAdmission()
        const target = await this.captureElement(sessionName, step.element)
        await this.callElementFunction(
          sessionName,
          target,
          step.element,
          step.op,
          CHECK_FORM_FIELD_FUNCTION,
          { args: [step.op, stepValue(step)] }
        )
        fields.push({ step, target })
      }
    } catch (error) {
      throw error instanceof BrowserError
        ? new BrowserError(error.code, `Nothing was filled. ${error.message}`, error.data)
        : error
    }
    const change = watch.change()
    if (change) {
      throw new BrowserError(
        'browser_page_changed',
        `Nothing was filled: ${change} while its fields were being found. Run snapshot, then try again.`
      )
    }
    return fields
  }

  private async setFormFields(
    sessionName: string,
    fields: readonly FormField[],
    watch: FormPageWatch
  ): Promise<BrowserFillFormResult> {
    const filled: string[] = []
    const stopAt = (
      index: number,
      code: string,
      message: string,
      mayHaveChanged: boolean
    ): BrowserFillFormResult => ({
      filled,
      total: fields.length,
      stopped: {
        element: fields[index].step.element,
        code,
        message,
        mayHaveChanged,
        notRun: fields.slice(index + 1).map(({ step }) => step.element)
      }
    })
    for (const [index, { step, target }] of fields.entries()) {
      // Browser use can be switched off and the page can move on between two fields.
      this.assertCommandAdmission()
      const change = watch.change()
      if (change) {
        return stopAt(index, 'browser_page_changed', `Stopped: ${change}.`, false)
      }
      try {
        await this.callElementFunction(
          sessionName,
          target,
          step.element,
          step.op,
          FORM_FIELD_STEP_FUNCTIONS[step.op],
          {
            args: ['value' in step ? step.value : step.op === 'check'],
            movesFocus: step.op === 'fill'
          }
        )
      } catch (error) {
        if (!(error instanceof BrowserError) || !FIELD_FAILURE_CODES.has(error.code)) {
          throw error
        }
        const unsent = error.code !== 'browser_eval_error' && error.code !== 'browser_cdp_error'
        return stopAt(index, error.code, error.message, !unsent)
      }
      filled.push(step.element)
    }
    const changed = watch.change()
    if (changed) {
      // The old document is gone or going, so its fields can no longer be checked.
      return { filled, total: fields.length, pageChanged: changed }
    }
    const mismatched = await this.readMismatchedFields(sessionName, fields)
    return { filled, total: fields.length, ...(mismatched.length > 0 ? { mismatched } : {}) }
  }

  /** A later field's handler can reset or reformat an earlier one, so all are read back at the end. */
  private async readMismatchedFields(
    sessionName: string,
    fields: readonly FormField[]
  ): Promise<string[]> {
    const holds = await Promise.all(
      fields.map(({ step, target }) =>
        this.callElementFunction(
          sessionName,
          target,
          step.element,
          'read back',
          FORM_FIELD_HOLDS_FUNCTION,
          { args: [step.op, stepValue(step)] }
        ).catch((error: unknown) => {
          if (error instanceof BrowserError && FIELD_FAILURE_CODES.has(error.code)) {
            return false
          }
          throw error
        })
      )
    )
    return fields.flatMap(({ step }, index) => (holds[index] === true ? [] : [step.element]))
  }
}
