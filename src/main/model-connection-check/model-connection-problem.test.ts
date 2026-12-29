import { expect, it } from 'vitest'
import { modelConnectionProblemFrom } from './model-connection-problem'

it.each([
  // Claude Code 2.1 results.
  ['Failed to authenticate. API Error: 401 Invalid proxy server token passed: k', 'authFailed'],
  [
    "There's an issue with the selected model (company-main). It may not exist or you may not have access to it.",
    'modelName'
  ],
  [
    'API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)',
    'connectionFailed'
  ],
  [
    'API Error: 400 "auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set',
    'toolFormat'
  ],
  ['API Error: 500 internal error', 'serverError'],
  // OpenCode 2.x and 1.x errors.
  [{ type: 'provider.auth', message: 'Invalid proxy server token', status: 401 }, 'authFailed'],
  [
    { type: 'provider.invalid-request', message: 'The model `m` does not exist.', status: 404 },
    'modelName'
  ],
  [{ name: 'APIError', data: { message: 'Unauthorized', statusCode: 401 } }, 'authFailed'],
  // LiteLLM.
  ['API Error: 400 Invalid model name passed in model=m. Call `/v1/models`', 'modelName'],
  ['API Error: 401 key not allowed to access model. code: key_model_access_denied', 'modelName'],
  ['API Error: 400 This request is too long', 'unknown'],
  ['something else', 'unknown']
] as const)('%j is %s', (detail, problem) => {
  expect(modelConnectionProblemFrom(detail)).toBe(problem)
})
