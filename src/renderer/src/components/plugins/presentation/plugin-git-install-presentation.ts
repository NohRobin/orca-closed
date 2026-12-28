// @protected-copy: which Git commit an install pins.
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { isGitAccessFailure } from '../../../../../shared/git/remotes/git-access-failure'
import { externalPluginGitHost } from '../../../../../shared/plugins/installation/plugin-git-external-host'
import { gitSourceErrorText } from '@/components/settings/git-sources/git-source-words'
import type { PluginGitInstallInputError } from '../../../../../shared/plugins/installation/plugin-git-install-input'
import type {
  PluginGitResolution,
  PluginGitSourceResolution
} from '../../../../../shared/plugins/installation/plugin-git-resolution'

export function pluginGitInputErrorMessage(reason: PluginGitInstallInputError): string {
  switch (reason) {
    case 'missing-git-url':
      return translate(
        'auto.components.settings.PluginInstallDialog.gitUrlRequired',
        'Enter a repository URL.'
      )
    case 'git-url-credentials':
      return translate(
        'auto.components.settings.PluginInstallDialog.gitUrlCredentials',
        'Remove the username or token from the URL. Orca uses your Git sign-in.'
      )
    case 'invalid-git-ref':
      return translate(
        'auto.components.settings.PluginInstallDialog.gitRefInvalid',
        "The version after # isn't a valid tag, branch, or commit name."
      )
    case 'invalid-git-url':
      return translate(
        'auto.components.settings.PluginInstallDialog.gitUrlInvalid',
        'Use the full repository address, like http://gitea.example.internal:3000/team/plugin, or an SSH address.'
      )
    case 'incomplete-git-url':
      return translate(
        'auto.components.settings.PluginInstallDialog.gitUrlIncomplete',
        'Enter the full address with http:// or https://, like http://gitea.example.internal:3000/team/plugin. owner/repo alone doesn’t name a server.'
      )
  }
}

export function pluginGitResolutionErrorMessage(
  resolution: Exclude<PluginGitSourceResolution, { ok: true }>
): string {
  if (resolution.reason === 'ref-not-found') {
    return translate(
      'auto.components.settings.PluginInstallDialog.gitRefNotFound',
      'This repository has no tag or branch named {{value0}}.',
      { value0: resolution.ref }
    )
  }
  return (
    pluginGitConnectionErrorMessage(resolution.error) ??
    translate(
      'auto.components.settings.PluginInstallDialog.gitUnreachable',
      "Couldn't read this repository. Check the URL and that your Git account can access it."
    )
  )
}

/** The fix for a server outside the company network or a refused sign-in; null for other failures. */
export function pluginGitConnectionErrorMessage(cause: unknown): string | null {
  const detail = cause instanceof Error ? cause.message : String(cause)
  const host = externalPluginGitHost(detail)
  if (host) {
    return gitSourceErrorText({ code: 'external-address', detail: host }, translate)
  }
  return isGitAccessFailure(detail)
    ? gitSourceErrorText({ code: 'access', detail: '' }, translate)
    : null
}

export function pluginGitResolutionSummary(
  resolution: PluginGitResolution,
  t: Translate = translate
): string {
  const commit = resolution.commit.slice(0, 7)
  switch (resolution.kind) {
    case 'latest-tag':
      return t(
        'auto.components.settings.PluginInstallDialog.resolvedLatestTag',
        'Installs {{value0}}, the latest version, at commit {{value1}}.',
        { value0: resolution.ref, value1: commit }
      )
    case 'tag':
      return t(
        'auto.components.settings.PluginInstallDialog.resolvedTag',
        'Installs {{value0}} at commit {{value1}}.',
        { value0: resolution.ref, value1: commit }
      )
    case 'branch':
      return t(
        'auto.components.settings.PluginInstallDialog.resolvedBranch',
        'Installs branch {{value0}} as it is now, at commit {{value1}}.',
        { value0: resolution.ref, value1: commit }
      )
    case 'commit':
      return t(
        'auto.components.settings.PluginInstallDialog.resolvedCommit',
        'Installs commit {{value0}}.',
        { value0: commit }
      )
    case 'default-branch':
      return t(
        'auto.components.settings.PluginInstallDialog.resolvedDefaultBranch',
        'No version tag found, so this installs the latest commit, {{value0}}.',
        { value0: commit }
      )
  }
}
