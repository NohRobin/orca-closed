import { ERRNO_CODE_PATTERN } from './errno-code'

/** What a log may say about a settings file that could not be read. `JSON.parse` quotes the file in its
 *  message, and the file may hold a key; only the position it ends with is safe. */
export function settingsFailureText(error: unknown): string {
  if (error instanceof SyntaxError) {
    const position = / in JSON at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(
      error.message
    )?.[1]
    return position ? `invalid JSON at position ${position}` : 'invalid JSON'
  }
  const code = error instanceof Error && 'code' in error ? error.code : null
  return typeof code === 'string' && ERRNO_CODE_PATTERN.test(code) ? code : 'not readable'
}
