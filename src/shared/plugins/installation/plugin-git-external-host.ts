const EXTERNAL_HOST = /(\S+) isn't recognized as a company network address/

export function externalPluginGitHostMessage(host: string): string {
  return `${host} isn't recognized as a company network address, and Orca uses http:// only there. If it is one, add the host name without its port to the ORCA_INTERNAL_MODEL_HOSTS environment variable and restart Orca.`
}

/** The host an error refused; IPC keeps only an error's message, so the window reads it from there. */
export function externalPluginGitHost(message: string): string | null {
  return EXTERNAL_HOST.exec(message)?.[1] ?? null
}

export const PLUGIN_PLAIN_HTTP_NOTICE =
  'This address uses http://, so your sign-in and the plugin files travel unencrypted. Use it only on the company network.'

export function isPlainHttpGitUrl(url: string | null | undefined): boolean {
  return /^\s*http:\/\//i.test(url ?? '')
}
