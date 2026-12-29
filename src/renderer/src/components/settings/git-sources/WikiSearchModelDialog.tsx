import React, { useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  checkWikiModel,
  clearWikiModel,
  readWikiSearchStatus,
  saveWikiModel
} from '@/runtime/git-sources/git-sources-client'
import {
  WIKI_MODEL_PRESETS,
  isSameWikiModelServer,
  type WikiModelInput,
  type WikiModelPresetId,
  type WikiSearchStatus
} from '../../../../../shared/git-sources/wiki-search-model'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { wikiModelFailureText } from './wiki-search-words'

type Outcome = { ok: boolean; text: string }

const presetSettings = (
  preset: WikiModelPresetId
): Pick<WikiModelInput, 'preset' | 'model' | 'queryPrefix' | 'documentPrefix'> => {
  const { model, queryPrefix, documentPrefix } = WIKI_MODEL_PRESETS[preset]
  return { preset, model, queryPrefix, documentPrefix }
}

export function WikiSearchModelDialog({
  target,
  saved,
  onClose,
  onChanged
}: {
  target: RuntimeClientTarget
  saved: WikiSearchStatus['settings']
  onClose: () => void
  onChanged: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const id = useId()
  const [input, setInput] = useState<WikiModelInput>(() => {
    if (!saved) {
      return { baseUrl: '', ...presetSettings('kure-v3'), apiKey: '' }
    }
    const { hasApiKey: _hasApiKey, ...settings } = saved
    return { ...settings, apiKey: '' }
  })
  const [busy, setBusy] = useState<'check' | 'save' | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  const change = (changed: Partial<WikiModelInput>): void => {
    setInput((current) => ({ ...current, ...changed }))
    setOutcome(null)
  }
  const run = async (
    kind: 'check' | 'save',
    work: () => Promise<Outcome | null>
  ): Promise<void> => {
    setBusy(kind)
    setOutcome(null)
    try {
      setOutcome(await work())
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      setOutcome({ ok: false, text })
    }
    setBusy(null)
  }
  const check = (): Promise<void> =>
    run('check', async () => {
      const result = await checkWikiModel(target, input)
      return result.ok
        ? {
            ok: true,
            text: t(
              'settings.wikiSearch.checked',
              'Connected. The model answers with {{size}} dimensions.',
              { size: result.dimensions.toLocaleString(locale) }
            )
          }
        : { ok: false, text: wikiModelFailureText(result, t) }
    })
  const save = (): Promise<void> =>
    run('save', async () => {
      const refused = await saveWikiModel(target, input)
      if (refused && !refused.ok) {
        return { ok: false, text: wikiModelFailureText(refused, t) }
      }
      const nextStatus = await readWikiSearchStatus(target).catch(() => null)
      if (nextStatus?.sessionOnly) {
        toast.warning(
          t(
            'settings.wikiSearch.sessionOnlyNotice',
            'OS encryption is unavailable, so the settings and API key were not saved to disk. They stay active only while Orca stays open and must be entered again after a restart.'
          )
        )
      }
      onChanged()
      return null
    })
  const turnOff = (): Promise<void> =>
    run('save', async () => {
      await clearWikiModel(target)
      onChanged()
      return null
    })

  const incomplete = !input.baseUrl.trim() || !input.model.trim()
  const hasSavedKey =
    saved?.hasApiKey === true && isSameWikiModelServer(saved.baseUrl, input.baseUrl)
  const presets: { preset: WikiModelPresetId; label: string }[] = [
    { preset: 'kure-v3', label: t('settings.wikiSearch.preset.kure', 'KURE-v3 (default)') },
    { preset: 'arctic-ko', label: WIKI_MODEL_PRESETS['arctic-ko'].model },
    { preset: 'custom', label: t('settings.wikiSearch.preset.custom', 'Other model') }
  ]
  const prefixes = [
    {
      field: 'queryPrefix' as const,
      label: t('settings.wikiSearch.queryPrefix', 'Before a question')
    },
    {
      field: 'documentPrefix' as const,
      label: t('settings.wikiSearch.documentPrefix', 'Before a page')
    }
  ]

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.wikiSearch.dialogTitle', 'Model for wiki search')}</DialogTitle>
          <DialogDescription>
            {t(
              'settings.wikiSearch.dialogDescription',
              'Wiki pages and questions go only to this address. The index stays on this computer.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <fieldset className="space-y-4" disabled={busy !== null}>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-url`}>
                {t('settings.wikiSearch.address', 'Model server address')}
              </Label>
              <Input
                id={`${id}-url`}
                value={input.baseUrl}
                autoFocus
                spellCheck={false}
                placeholder={t(
                  'settings.wikiSearch.addressExample',
                  'http://litellm.internal:4000'
                )}
                onChange={(event) => change({ baseUrl: event.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-preset`}>{t('settings.wikiSearch.model', 'Model')}</Label>
              <Select
                value={input.preset}
                disabled={busy !== null}
                onValueChange={(value) => {
                  const picked = presets.find(({ preset }) => preset === value)
                  if (picked) {
                    change(presetSettings(picked.preset))
                  }
                }}
              >
                <SelectTrigger id={`${id}-preset`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {presets.map(({ preset, label }) => (
                    <SelectItem key={preset} value={preset}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-model`}>
                {t('settings.wikiSearch.modelName', 'Model name on the server')}
              </Label>
              <Input
                id={`${id}-model`}
                value={input.model}
                spellCheck={false}
                onChange={(event) => change({ model: event.target.value })}
              />
            </div>
            {input.preset === 'custom' ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-3">
                  {prefixes.map(({ field, label }) => (
                    <div key={field} className="space-y-1.5">
                      <Label htmlFor={`${id}-${field}`}>{label}</Label>
                      <Input
                        id={`${id}-${field}`}
                        value={input[field]}
                        spellCheck={false}
                        onChange={(event) => change({ [field]: event.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(
                    'settings.wikiSearch.prefixHelp',
                    'Text the model card asks for, sent as written with its last space. Leave it empty if the server adds it.'
                  )}
                </p>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-key`}>{t('settings.wikiSearch.key', 'Key (optional)')}</Label>
              <Input
                id={`${id}-key`}
                type="password"
                autoComplete="off"
                value={input.apiKey}
                placeholder={
                  hasSavedKey && !input.forgetKey
                    ? t('settings.wikiSearch.keyKept', 'Uses the saved key')
                    : undefined
                }
                onChange={(event) => change({ apiKey: event.target.value })}
              />
              {hasSavedKey && !input.apiKey ? (
                <Button
                  type="button"
                  variant="link"
                  size="inlineText"
                  onClick={() => change({ forgetKey: !input.forgetKey })}
                >
                  {input.forgetKey
                    ? t('settings.wikiSearch.keepKey', 'Keep using the saved key')
                    : t('settings.wikiSearch.forgetKey', 'Connect without the saved key')}
                </Button>
              ) : null}
            </div>
          </fieldset>
        </form>
        {outcome ? (
          <p
            className={outcome.ok ? 'text-sm text-status-success' : 'text-sm text-destructive'}
            role={outcome.ok ? 'status' : 'alert'}
          >
            {outcome.text}
          </p>
        ) : null}
        <DialogFooter>
          {saved ? (
            <Button
              variant="ghost"
              className="sm:mr-auto"
              disabled={busy !== null}
              onClick={() => void turnOff()}
            >
              {t('settings.wikiSearch.turnOff', 'Turn off')}
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={busy !== null || incomplete}
            onClick={() => void check()}
          >
            {busy === 'check' ? <Loader2 className="animate-spin" /> : null}
            {t('settings.wikiSearch.check', 'Check connection')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={busy !== null || incomplete}>
            {busy === 'save' ? <Loader2 className="animate-spin" /> : null}
            {t('settings.wikiSearch.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
