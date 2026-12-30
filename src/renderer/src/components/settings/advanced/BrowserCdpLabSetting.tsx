import { useEffect, useState } from 'react'
import { Label } from '../../ui/label'
import { Switch } from '../../ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getExperimentalSearchEntry } from './experimental-search'

export function BrowserCdpLabSetting(): React.JSX.Element | null {
  const t = useTranslate()
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const api = window.api?.browser

  useEffect(() => {
    const refresh = (): void => {
      void api?.cdpLabStatus?.().then(
        (status) => setEnabled(status !== null),
        () => setFailed(true)
      )
    }
    refresh()
    return api?.onSessionProfilesChanged(refresh)
  }, [api])

  // Absent in web and remote clients, which must not turn it on.
  if (!api?.setCdpLabEnabled) {
    return null
  }

  const toggle = async (): Promise<void> => {
    setBusy(true)
    setFailed(false)
    try {
      setEnabled((await api.setCdpLabEnabled?.(!enabled)) != null)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  const { title, description, keywords } = getExperimentalSearchEntry().browserCdpLab
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={keywords}
      className="py-3"
      id="experimental-browser-cdp-lab"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 shrink space-y-1.5">
          <Label htmlFor="browser-cdp-lab">{title}</Label>
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>{description}</p>
            <p>
              {t(
                'settings.experimental.browserCdpLab.lostProtections',
                "While it is on, lab tabs go without checking the address before each action, reporting what changed after it, and showing the agent's cursor. Page summaries of the direct connection hide what is in a password box, but other browser commands can read it. Do not type a real password or key, and do not sign in with a work account."
              )}
            </p>
            {enabled ? (
              <p role="status" className="text-foreground">
                {t(
                  'settings.experimental.browserCdpLab.on',
                  'On. Agents can connect to tabs opened with the "Direct connection lab" profile. Turning it off disconnects them at once and deletes what those tabs stored.'
                )}
              </p>
            ) : null}
            {failed ? (
              <p role="alert" className="text-destructive">
                {t(
                  'settings.experimental.browserCdpLab.failed',
                  'The lab could not be changed. Restart Orca and try again.'
                )}
              </p>
            ) : null}
          </div>
        </div>
        <Switch
          id="browser-cdp-lab"
          checked={enabled}
          disabled={busy}
          onClick={(event) => {
            // Only a person's click counts, never one made by a script.
            if (event.nativeEvent.isTrusted) {
              void toggle()
            }
          }}
        />
      </div>
    </SearchableSetting>
  )
}
