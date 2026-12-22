// The vendors' own MCP servers that Add to <bot> lists. Each one passes the weekly app check
// (config/scripts/bot-apps); its README says how to add one.

export type BotAppCategory = 'coding' | 'chat' | 'monitoring' | 'docs' | 'mail' | 'sales' | 'design'

/** Add to <bot>'s category order; a category shows only while it lists an app. */
export const BOT_APP_CATEGORIES: readonly BotAppCategory[] = [
  'coding',
  'chat',
  'monitoring',
  'docs',
  'mail',
  'sales',
  'design'
]

export type BotMcpApp = {
  /** The tool's name on the bot. */
  id: string
  name: string
  /** What the app does for the bot, before it is added. */
  line: string
  /** With `variable`, a template whose `{key}` blank is filled on add. */
  url: string
  variable?: BotMcpAppUrlVariable
  /** browser: the server answers 401 and the bot's CLI signs in in a browser. none: no sign-in. */
  signIn: 'browser' | 'none'
  category: BotAppCategory
  /** The same app's slugs in Composio's catalog, so the Add dialog lists it once. */
  composio?: readonly string[]
}

/**
 * A blank in an app's URL, filled on add (the MCP registry's server.json URL variable). With
 * `choices`, a site picked from a list; without, an optional host typed behind Advanced.
 */
export type BotMcpAppUrlVariable = {
  /** The `{key}` blank in the app's `url`. */
  key: string
  label: string
  /** What fills the blank until the user gives another value. */
  default: string
} & ({ choices: readonly BotMcpAppSite[] } | { placeholder: string; hint: string })

/** `name` is the vendor's own name for the site; `value` fills the blank. */
export type BotMcpAppSite = { name: string; place: string; value: string }

/** The app's server URL with its blank filled by `value`, or by the default when none is given. */
export function botMcpAppUrl(app: Pick<BotMcpApp, 'url' | 'variable'>, value?: string): string {
  const variable = app.variable
  return variable ? app.url.replace(`{${variable.key}}`, value || variable.default) : app.url
}

function parseWebUrl(text: string): URL | null {
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/**
 * Which value a URL the app was added at fills its blank with: the site's name or the host, and
 * whether it is the default. Null for a URL the app's template doesn't make, whole path included.
 */
export function botMcpAppUrlPlace(
  app: Pick<BotMcpApp, 'url' | 'variable'>,
  url: string
): { name: string; isDefault: boolean } | null {
  const variable = app.variable
  const parsed = parseWebUrl(url)
  if (!variable || !parsed) {
    return null
  }
  const makes = (value?: string): boolean =>
    parseWebUrl(botMcpAppUrl(app, value))?.href === parsed.href
  const named =
    'choices' in variable
      ? variable.choices.find((choice) => makes(choice.value))?.name
      : makes(parsed.host)
        ? parsed.host
        : undefined
  return named === undefined ? null : { name: named, isDefault: makes() }
}

/** The tag a row shows for an app added at another site or host; null at the default. */
export function botMcpAppUrlTag(
  app: Pick<BotMcpApp, 'url' | 'variable'>,
  url: string
): string | null {
  const place = botMcpAppUrlPlace(app, url)
  return place && !place.isDefault ? place.name : null
}

/**
 * A typed GitLab-style address as a URL's host and optional port: a bare authority, or a pasted
 * http(s) URL whose path is dropped and whose typed port stays. '' when empty; null for userinfo,
 * another scheme, port 0, or anything the URL parser refuses (bad IDNA included).
 */
export function botMcpAppHost(input: string): string | null {
  const text = input.trim()
  if (!text) {
    return ''
  }
  // A scheme, unless it is a bare host:port; http(s) is read under https so a typed port stays.
  const scheme = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^:/?#]+:\d+(?:[/?#]|$)/.test(text)
  if (scheme && !/^https?:/i.test(text)) {
    return null
  }
  const url = parseWebUrl(scheme ? text.replace(/^https?:/i, 'https:') : `https://${text}`)
  if (!url || !url.hostname || url.username || url.password || url.port === '0') {
    return null
  }
  return url.port ? `${url.hostname}:${url.port}` : url.hostname
}

// Closed-network build: no external SaaS MCP server presets; users add internal/custom MCP servers by URL or command.
export const BOT_MCP_APPS: readonly BotMcpApp[] = []
