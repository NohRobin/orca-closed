export const CLAUDE_INTERNAL_MODEL_REFUSAL =
  'Claude Code was not started because its model address is missing or outside your company network. External models are blocked, even when you are signed in. Set ANTHROPIC_BASE_URL to an internal address (such as LiteLLM) or localhost, in an environment variable or under "env" in Claude Code\'s settings.json. Remove any external address and any external provider such as Bedrock or Vertex, then try again. If a company address is not recognized, list it in the ORCA_INTERNAL_MODEL_HOSTS environment variable.'

/** The checked address again, so shell wrappers can restore it after a profile replaces it. */
export const ORCA_CLAUDE_MODEL_URL_ENV = 'ORCA_CLAUDE_MODEL_URL'

/** Loopback discard port: a hand-typed `claude` without an address fails here, not on the internet. */
export const CLAUDE_BLOCKED_MODEL_URL =
  'http://127.0.0.1:9/set-ANTHROPIC_BASE_URL-to-an-internal-address'

/** Keeps Claude from using, or looking up, a stored external sign-in for an internal server. */
export const CLAUDE_INTERNAL_MODEL_TOKEN = 'orca-internal-model'
