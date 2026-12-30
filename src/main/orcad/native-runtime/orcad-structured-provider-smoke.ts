import { openClaudeStreamJsonConnection } from '../../claude/claude-stream-json-connection'

export async function smokeLoadOrcadStructuredProviders(): Promise<void> {
  const loaded = new Error('structured provider module loaded')
  try {
    await openClaudeStreamJsonConnection(
      {
        pathToClaudeCodeExecutable: 'unused',
        cwd: process.cwd(),
        options: {},
        // The endpoint guard lets nothing past without an internal model address.
        env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' }
      },
      {},
      undefined,
      () => {
        throw loaded
      }
    )
  } catch (error) {
    if (error === loaded) {
      return
    }
    throw error
  }
  throw new Error('structured provider load check did not reach the SDK boundary')
}
