// `${NAME}` in a team repository's MCP server: read from this computer's environment when the server
// is used, so the value is never in the repository, the host list or the credential store.
import type { BotToolServer } from '../../shared/bot-tools'
import type { BotToolHeaderSource } from '../bots/tool-oauth/bot-tool-credential-source'
import type { BotToolEntry } from '../bots/bot-tool-entry-extras'
import { gitSourceMarkOf } from './mcp-git-source-mark'

const REFERENCE = /^((?:Bearer|Basic|Token) )?\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/

type Environment = Readonly<Record<string, string | undefined>>

/** The variable a value reads; null for a literal. */
export const environmentReferenceOf = (value: string): string | null =>
  REFERENCE.exec(value)?.[2] ?? null

/** The value to send; null when the variable it reads isn't set here. */
function resolved(value: string, env: Environment): string | null {
  const match = REFERENCE.exec(value)
  if (!match) {
    return value
  }
  const found = env[match[2]!]
  return found ? `${match[1] ?? ''}${found}` : null
}

/** A repository's command server with its environment filled in; a variable not set here is left out. */
export function withEnvironmentReferences(entry: BotToolEntry): BotToolServer {
  const { server, extras } = entry
  if ('url' in server || !server.env || !gitSourceMarkOf(extras)) {
    return server
  }
  const env = Object.entries(server.env).flatMap(([name, value]): [string, string][] => {
    const found = resolved(value, process.env)
    return found === null ? [] : [[name, found]]
  })
  return { ...server, env: Object.fromEntries(env) }
}

/** The credential source whose saved headers are references. */
export const ENVIRONMENT_HEADER_SOURCE = 'environment'

/** Null, which reads as unavailable, while any variable isn't set: never a call without its login. */
export const environmentHeaders: BotToolHeaderSource = ({ headers }) => {
  const filled: Record<string, string> = {}
  for (const [name, saved] of Object.entries(headers)) {
    const value = resolved(saved, process.env)
    if (value === null) {
      return null
    }
    filled[name] = value
  }
  return filled
}
