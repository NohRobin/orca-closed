import { useMemo } from 'react'
import { AlertTriangle, FolderPlus, GitBranchPlus } from 'lucide-react'

import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'

import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'

import { NewWorkspaceComposerModal } from '@/components/new-workspace/composer/new-workspace-composer-modal-preload'
import { useTranslate } from '@/i18n/use-translate'
import type { PreflightIssue } from './landing-preflight-issues'
import { useLandingPreflightRuntime } from './landing-preflight-runtime'

import { openProjectWindowCreateComposer } from '@/lib/workspace/creation/project-window-create-target'
import { isProjectWindow } from '@/lib/workspace/ownership/window-ownership-client'
import {
  LANDING_ACTION_BUTTON_CLASS,
  LandingBrand,
  LandingShortcutList,
  type LandingShortcutItem
} from './landing-layout'
import { appStoreActions } from '@/store/actions'

function PreflightBanner({ issues }: { issues: PreflightIssue[] }): React.JSX.Element | null {
  return (
    // Keep setup nudges narrow and muted; the styleguide reserves warning/error framing for actual problems.
    <div className="w-full max-w-sm space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
      {issues.map((issue) => (
        <div
          key={issue.id}
          className="flex items-start gap-3 rounded-md px-1 py-1.5 first:pt-0 last:pb-0"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500/70" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[13px] font-medium leading-snug text-foreground">{issue.title}</p>
            <p className="text-xs leading-snug text-muted-foreground">{issue.description}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

export default function Landing(): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStoreKey('repos')
  const openModal = appStoreActions.openModal

  const createActionLabel =
    repos.length > 0 && repos.every((repo) => isGitRepoKind(repo))
      ? t('auto.components.NewWorkspaceComposerModal.createWorktree', 'Create worktree')
      : t('auto.components.NewWorkspaceComposerModal.createWorkspace', 'Create workspace')
  const moveUpLabel = t('auto.components.Landing.moveUpWorkspace', 'Move up workspace')
  const moveDownLabel = t('auto.components.Landing.moveDownWorkspace', 'Move down workspace')
  const hasProjects = repos.length > 0

  // Probe the active execution host, including remote runtimes.
  const { preflightIssues } = useLandingPreflightRuntime()

  const createWorktreeShortcut = useShortcutKeyDetails('workspace.create')
  const previousWorktreeShortcut = useShortcutKeyDetails('worktree.navigateUp')
  const nextWorktreeShortcut = useShortcutKeyDetails('worktree.navigateDown')
  const shortcuts = useMemo<LandingShortcutItem[]>(() => {
    return [
      { id: 'create', shortcut: createWorktreeShortcut, action: createActionLabel },
      { id: 'up', shortcut: previousWorktreeShortcut, action: moveUpLabel },
      { id: 'down', shortcut: nextWorktreeShortcut, action: moveDownLabel }
    ]
  }, [
    createActionLabel,
    moveUpLabel,
    moveDownLabel,
    createWorktreeShortcut,
    nextWorktreeShortcut,
    previousWorktreeShortcut
  ])

  const projectScoped = isProjectWindow()
  const handleCreateWorkspace = (): void => {
    if (projectScoped && openProjectWindowCreateComposer('unknown')) {
      return
    }
    openModal('new-workspace-composer', { telemetrySource: 'unknown' })
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background">
      <div className="w-full max-w-lg px-6">
        <div className="flex flex-col items-center gap-4 py-8">
          <LandingBrand />

          {preflightIssues.length > 0 && <PreflightBanner issues={preflightIssues} />}

          <p className="text-sm text-muted-foreground text-center">
            {hasProjects
              ? t(
                  'auto.components.Landing.9c00bd4adf',
                  'Select a workspace from the sidebar to begin.'
                )
              : t('auto.components.Landing.cd21242762', 'Add a project to get started.')}
          </p>

          <div className="flex items-center justify-center gap-2.5 flex-wrap">
            {!projectScoped && (
              <button className={LANDING_ACTION_BUTTON_CLASS} onClick={() => openModal('add-repo')}>
                <FolderPlus className="size-3.5" />
                {t('auto.components.Landing.f9eaa9e12d', 'Add project')}
              </button>
            )}

            <button
              className={LANDING_ACTION_BUTTON_CLASS}
              onClick={handleCreateWorkspace}
              onPointerEnter={NewWorkspaceComposerModal.preload}
              onFocus={NewWorkspaceComposerModal.preload}
            >
              <GitBranchPlus className="size-3.5" />
              {createActionLabel}
            </button>
          </div>

          <LandingShortcutList shortcuts={shortcuts} />
        </div>
      </div>
    </div>
  )
}
