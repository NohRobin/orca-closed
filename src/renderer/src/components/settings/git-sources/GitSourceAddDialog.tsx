import React, { useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { addGitSource, gitSourceFailure } from '@/runtime/git-sources/git-sources-client'
import type { GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { gitSourceErrorText } from './git-source-words'

export function GitSourceAddDialog({
  target,
  onClose,
  onAdded
}: {
  target: RuntimeClientTarget
  onClose: () => void
  onAdded: (source: GitSourceView) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const plainHttp = /^\s*http:\/\//i.test(url)

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onAdded(await addGitSource(target, { url, ref, parts: { skills: true } }))
    } catch (caught) {
      setError(gitSourceErrorText(gitSourceFailure(caught), t))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.gitSources.add.title', 'Add a team repository')}</DialogTitle>
          <DialogDescription>
            {t(
              'settings.gitSources.add.description',
              'Orca downloads and compares the contents. Nothing is installed until you approve it.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-url`}>
              {t('settings.gitSources.add.url', 'Repository address')}
            </Label>
            <Input
              id={`${id}-url`}
              value={url}
              autoFocus
              spellCheck={false}
              placeholder="http://git.example.internal/team/agents"
              aria-describedby={`${id}-url-help`}
              disabled={busy}
              onChange={(event) => setUrl(event.target.value)}
            />
            <p id={`${id}-url-help`} className="text-xs text-muted-foreground">
              {t(
                'settings.gitSources.add.signIn',
                'Orca signs in with this computer’s Git credentials or SSH key and doesn’t store a password or token.'
              )}
            </p>
            {plainHttp ? (
              <p className="text-xs text-status-warning-text" role="status">
                {t(
                  'settings.gitSources.add.plainHttp',
                  'With http, your sign-in details travel unencrypted. Use it only on the company network.'
                )}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-ref`}>
              {t('settings.gitSources.add.ref', 'Branch or tag (optional)')}
            </Label>
            <Input
              id={`${id}-ref`}
              value={ref}
              spellCheck={false}
              placeholder={t('settings.gitSources.add.defaultBranch', 'Default branch')}
              disabled={busy}
              onChange={(event) => setRef(event.target.value)}
            />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('settings.gitSources.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={busy || !url.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {busy
              ? t('settings.gitSources.add.busy', 'Reading…')
              : t('settings.gitSources.add.submit', 'Add repository')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
