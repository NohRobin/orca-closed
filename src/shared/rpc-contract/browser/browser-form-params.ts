import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  ExpectUrlBrowserTarget,
  requiredString,
  requiredStringAllowingEmpty
} from '../rpc-param-primitives'

export const BROWSER_FILL_FORM_MAX_STEPS = 32

const FormStep = lazyZodSchema(() =>
  z.discriminatedUnion(
    'op',
    [
      z.strictObject({
        op: z.enum(['fill', 'select']),
        element: requiredString('Each step needs an element'),
        value: requiredStringAllowingEmpty('Each fill or select step needs a value')
      }),
      z.strictObject({
        op: z.enum(['check', 'uncheck']),
        element: requiredString('Each step needs an element')
      })
    ],
    {
      error:
        'Each step needs op fill, select, check or uncheck. Click or submit with a separate command.'
    }
  )
)
export type BrowserFormStep = z.infer<typeof FormStep>

// The page is named, never the current tab: a tab switch must not redirect a whole form.
export const FillForm = lazyZodSchema(() =>
  ExpectUrlBrowserTarget.extend({
    page: requiredString('Missing required --page'),
    steps: z
      .array(FormStep)
      .min(1, 'Missing required --steps')
      .max(
        BROWSER_FILL_FORM_MAX_STEPS,
        `At most ${BROWSER_FILL_FORM_MAX_STEPS} fields can be filled at once`
      )
      .refine((steps) => new Set(steps.map((step) => step.element)).size === steps.length, {
        message: 'Each field can appear only once in --steps'
      })
  })
)
