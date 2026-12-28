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
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { addGitSource, gitSourceFailure } from '@/runtime/git-sources/git-sources-client'
import type { GitSourceParts, GitSourceView } from '../../../../../shared/git-sources/git-sources'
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
  const [parts, setParts] = useState<GitSourceParts>({
    skills: true,
    mcp: true,
    wiki: true
  })
  const [docs, setDocs] = useState(false)
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const plainHttp = /^\s*http:\/\//i.test(url)

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onAdded(
        await addGitSource(target, {
          url,
          ref,
          parts: docs ? { skills: false, mcp: false, wiki: true } : parts,
          ...(docs ? { docs: { folder } } : {})
        })
      )
    } catch (caught) {
      setError(gitSourceErrorText(gitSourceFailure(caught), t))
      setBusy(false)
    }
  }

  const partRows: { part: keyof GitSourceParts; label: string }[] = [
    { part: 'skills', label: t('settings.gitSources.add.partSkills', 'Skills (skills/ folder)') },
    { part: 'mcp', label: t('settings.gitSources.add.partMcp', 'MCP servers (.mcp.json)') },
    {
      part: 'wiki',
      label: t(
        'settings.gitSources.add.partWiki',
        'Wiki, with a short skill (orca-wiki) that lets agents search it'
      )
    }
  ]
  const nothingChosen = !docs && !Object.values(parts).some(Boolean)

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.gitSources.add.title', 'Add a team repository')}</DialogTitle>
          <DialogDescription>
            {t(
              'settings.gitSources.add.description',
              'Orca downloads and compares the contents. Skills and MCP servers aren’t installed until you approve them.'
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
              placeholder={t(
                'settings.gitSources.add.urlExample',
                'http://git.example.internal/team/agents'
              )}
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
          <div className="space-y-2">
            <p id={`${id}-kind`} className="text-sm font-medium">
              {t('settings.gitSources.add.kind', 'What the repository is for')}
            </p>
            <RadioGroup
              aria-labelledby={`${id}-kind`}
              value={docs ? 'docs' : 'team'}
              disabled={busy}
              onValueChange={(value) => setDocs(value === 'docs')}
            >
              {[
                {
                  value: 'team',
                  label: t('settings.gitSources.add.kindTeam', 'Skills, MCP servers and wiki')
                },
                {
                  value: 'docs',
                  label: t('settings.gitSources.add.kindDocs', 'Documents (.md files in the code)')
                }
              ].map(({ value, label }) => (
                <div key={value} className="flex items-center gap-2">
                  <RadioGroupItem id={`${id}-${value}`} value={value} />
                  <Label htmlFor={`${id}-${value}`} variant="dialog">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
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
          {docs ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-folder`}>
                {t('settings.gitSources.add.folder', 'Documents folder (optional)')}
              </Label>
              <Input
                id={`${id}-folder`}
                value={folder}
                spellCheck={false}
                placeholder={t('settings.gitSources.add.folderExample', 'docs/')}
                aria-describedby={`${id}-folder-help`}
                disabled={busy}
                onChange={(event) => setFolder(event.target.value)}
              />
              <p id={`${id}-folder-help`} className="text-xs text-muted-foreground">
                {t(
                  'settings.gitSources.add.folderHelp',
                  'Leave it empty for the whole repository. Pages open in the wiki, read-only, and agents can search them with the orca-wiki skill.'
                )}
              </p>
            </div>
          ) : (
            <fieldset className="space-y-2" disabled={busy}>
              <legend className="mb-2 text-sm font-medium">
                {t('settings.gitSources.add.parts', 'What to get')}
              </legend>
              {partRows.map(({ part, label }) => (
                <div key={part} className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${part}`}
                    checked={parts[part]}
                    onCheckedChange={(checked) =>
                      setParts((current) => ({ ...current, [part]: checked === true }))
                    }
                  />
                  <Label htmlFor={`${id}-${part}`} variant="dialog">
                    {label}
                  </Label>
                </div>
              ))}
            </fieldset>
          )}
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
          <Button type="submit" form={`${id}-form`} disabled={busy || nothingChosen || !url.trim()}>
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
