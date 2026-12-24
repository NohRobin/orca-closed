import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { ProjectApproval } from './ProjectApproval'
import { useEffect, useRef, useState } from 'react'
import { ListChecks, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription
} from '@/components/ui/sheet'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import {
  failurePrompt,
  qualityChecks,
  qualitySummary,
  type ProjectRequest,
  type ProjectRun,
  type ProjectSnapshot
} from '../../../../shared/project-tools'

const loadAgentLauncher = () => import('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab')

function runLabel(t: Translate, status: ProjectRun['status']) {
  switch (status) {
    case 'running':
      return t('projectTools.running', 'Running')
    case 'passed':
      return t('projectTools.passed', 'Passed')
    case 'failed':
      return t('projectTools.failed', 'Failed')
    case 'cancelled':
      return t('projectTools.cancelled', 'Stopped')
  }
}

export function DevelopmentButton() {
  const id = useAppStoreKey('activeWorktreeId')
  const host = useAppStoreKey('activeWorkspaceExecutionHostId')
  return id && (!host || host === 'local') ? <ProjectTools key={id} id={id} /> : null
}
export function ProjectTools({ id, quality = false }: { id: string; quality?: boolean }) {
  const [open, setOpen] = useState(false)
  const t = useTranslate()
  const title = quality
    ? t('projectTools.qualityTitle', 'Commit checks')
    : t('projectTools.developmentTitle', 'Project scripts')
  if (!window.api?.projectTools) {
    return null
  }
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="mx-2 shrink-0 justify-start"
        onClick={() => setOpen(true)}
      >
        {quality ? <ListChecks /> : <SquareTerminal />}
        {title}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={quality ? 'right' : 'left'}>
          {open && (
            <Panel key={id} id={id} title={title} quality={quality} close={() => setOpen(false)} />
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}

function Panel({
  id,
  title,
  quality,
  close
}: {
  id: string
  title: string
  quality: boolean
  close: () => void
}) {
  const t = useTranslate()
  const [view, setView] = useState<ProjectSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<string[]>()
  const agent = useAppStoreKey('settings', (s) =>
    s?.defaultTuiAgent === 'opencode' ? 'opencode' : 'claude'
  )
  const sequence = useRef(0)
  const running = Object.values(view?.runs ?? {}).some((r) => r.status === 'running')
  useEffect(() => {
    if (busy || pending) {
      return
    }
    let disposed = false
    async function read(action: 'inspect' | 'status') {
      const seq = ++sequence.current
      try {
        const snapshot = await window.api.projectTools?.({ worktreeId: id, action })
        if (!disposed && seq === sequence.current) {
          setView(snapshot)
        }
      } catch (e) {
        if (!disposed) {
          setError(String(e))
        }
      }
    }
    void read('inspect')
    const dispose = installWindowVisibilityInterval({
      run: () => void read('status'),
      intervalMs: running ? 800 : 3000
    })
    return () => {
      disposed = true
      dispose()
    }
  }, [id, busy, pending, running])
  async function send(req: ProjectRequest) {
    setBusy(true)
    setError('')
    sequence.current++
    let result: ProjectSnapshot | undefined
    try {
      result = await window.api.projectTools?.(req)
      setView(result)
    } catch (e) {
      setError(String(e))
    }
    setBusy(false)
    return result
  }
  async function run(names: string[], approve = false) {
    if (!view) {
      return
    }
    if (!view.trusted && !approve) {
      sequence.current++
      setPending(names)
      return
    }
    setPending(undefined)
    await send({ worktreeId: id, action: 'run', names, revision: view.revision, approve })
  }
  const summary = view ? qualitySummary(view) : []
  const unrun = summary.filter((item) => item.status === '미실행').length
  async function ask(name: string, log: string) {
    if (!view) {
      return
    }
    const { launchAgentInNewTabWithOutcome } = await loadAgentLauncher()
    const result = launchAgentInNewTabWithOutcome({
      requestId: createNonSecureContextUuid(),
      agent,
      worktreeId: id,
      promptDelivery: 'draft',
      prompt: failurePrompt(view, name, log)
    })
    if (result && !('refused' in result)) {
      close()
    }
  }
  const commands = view?.commands ?? []
  const names = quality ? qualityChecks : commands.map((c) => c.name)
  const active = names.filter((n) => view?.runs[n]?.status === 'running')
  const available = commands.filter(
    (c) => names.includes(c.name) && !c.blocked && !active.includes(c.name)
  )
  const stop = (targets: string[]) => send({ worktreeId: id, action: 'stop', names: targets })
  return (
    <>
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription className="break-all">
          {view?.root ?? t('projectTools.workspace', 'Workspace')}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-wrap gap-2 border-b px-4 pb-3">
        {quality && (
          <Button
            size="sm"
            disabled={busy || !available.length || !!active.length}
            onClick={() => void run(available.map((c) => c.name))}
          >
            {t('projectTools.runAll', 'Run all checks')}
          </Button>
        )}
        {active.length > 0 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void stop(active)}>
            {t('projectTools.stopAll', 'Stop all ({{value0}})', { value0: active.length })}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void send({ worktreeId: id, action: 'inspect' })}
        >
          {t('projectTools.refresh', 'Refresh')}
        </Button>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto p-4 text-sm">
        {quality && (
          <p className="mb-3 text-xs text-muted-foreground">
            {t(
              'projectTools.qualityNote',
              'Not run: {{value0}}. Run all checks covers only the checks that can run. Lefthook runs only if it is installed and configured. Tests based on the previous run do not check staged changes only.',
              { value0: unrun }
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="break-all text-destructive">
            {error}
          </p>
        )}
        {!view && !error && t('projectTools.loading', 'Checking scripts…')}
        {view && !names.length && t('projectTools.empty', 'No scripts to run.')}
        {view &&
          names.map((name, i) => {
            const command = commands.find((c) => c.name === name)
            const result = view.runs[name]
            const live = result?.status === 'running'
            return (
              <div key={name}>
                {!quality && command && command.group !== commands[i - 1]?.group && (
                  <h3 className="mt-3 mb-1 font-medium text-muted-foreground">{command.group}</h3>
                )}
                <div className="space-y-2 border-b py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 break-all font-mono">{name}</span>
                    <span
                      className={
                        result?.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'
                      }
                    >
                      {result
                        ? runLabel(t, result.status)
                        : !command
                          ? t('projectTools.missing', 'Missing')
                          : command.blocked
                            ? t('projectTools.excluded', 'Excluded')
                            : t('projectTools.waiting', 'Not run')}
                    </span>
                    {live && (
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={busy}
                        onClick={() => void stop([name])}
                      >
                        {t('projectTools.stop', 'Stop')}
                      </Button>
                    )}
                    {command && !command.blocked && (!live || command.server) && (
                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={busy}
                        onClick={async () => {
                          if (!live || (await stop([name]))) {
                            await run([name])
                          }
                        }}
                      >
                        {live
                          ? t('projectTools.restart', 'Restart')
                          : result
                            ? t('projectTools.rerun', 'Run again')
                            : t('projectTools.run', 'Run')}
                      </Button>
                    )}
                  </div>
                  {command && (
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      {command.body}
                    </p>
                  )}
                  {command?.blocked && <p className="text-xs">{command.blocked}</p>}
                  {live && result.port && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!result.ready}
                      onClick={() => {
                        appStoreActions.createBrowserTab(
                          id,
                          `http://${result.host ?? '127.0.0.1'}:${result.port}`,
                          {
                            activate: true
                          }
                        )
                        close()
                      }}
                    >
                      :{result.port}{' '}
                      {result.ready
                        ? t('projectTools.openBrowser', 'Open in built-in browser')
                        : t('projectTools.connecting', 'Waiting for server')}
                    </Button>
                  )}
                  {result && (
                    <details>
                      <summary className="cursor-pointer text-xs">
                        {t('projectTools.log', 'Log')}
                      </summary>
                      <pre className="scrollbar-sleek mt-2 max-h-64 select-text overflow-auto rounded-md bg-muted p-2 text-xs break-all whitespace-pre-wrap">
                        {result.log || t('projectTools.noOutput', 'Waiting for output')}
                      </pre>
                    </details>
                  )}
                  {result?.status === 'failed' && (
                    <Button size="xs" variant="outline" onClick={() => void ask(name, result.log)}>
                      {t('projectTools.askAgent', 'Draft a request to the agent')}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
      </div>
      {pending && view && (
        <ProjectApproval
          view={view}
          pending={pending}
          busy={busy}
          cancel={() => setPending(undefined)}
          approve={() => void run(pending, true)}
        />
      )}
    </>
  )
}
