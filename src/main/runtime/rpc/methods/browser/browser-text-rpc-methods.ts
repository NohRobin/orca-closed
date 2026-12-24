import { defineMethod } from '../../core'
import { assertRpcClipboardTextWriteWithinLimit } from '../../clipboard/rpc-clipboard-text-validation'
import {
  Fill,
  FillForm,
  KeyboardInsert,
  Type
} from '../../../../../shared/rpc-contract/browser/browser-params'

export const BROWSER_TEXT_METHODS = [
  defineMethod({
    name: 'browser.fill',
    permission: 'workspace',
    share: 'not-shared',
    params: Fill,
    handler: async (params, { runtime }) => {
      await assertRpcClipboardTextWriteWithinLimit(params.value)
      return runtime.browserFill(params)
    }
  }),
  defineMethod({
    name: 'browser.fillForm',
    permission: 'workspace',
    share: 'not-shared',
    params: FillForm,
    handler: async (params, { runtime }) => runtime.browserFillForm(params)
  }),
  defineMethod({
    name: 'browser.type',
    permission: 'workspace',
    share: 'not-shared',
    params: Type,
    handler: async (params, { runtime }) => {
      await assertRpcClipboardTextWriteWithinLimit(params.input)
      return runtime.browserType(params)
    }
  }),
  defineMethod({
    name: 'browser.keyboardInsertText',
    permission: 'workspace',
    share: 'not-shared',
    params: KeyboardInsert,
    handler: async (params, { runtime }) => {
      await assertRpcClipboardTextWriteWithinLimit(params.text)
      return runtime.browserKeyboardInsertText(params)
    }
  })
]
