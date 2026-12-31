import { useEffect, useState } from 'react'
import type { BrowserCdpLabStatus } from '../../../../../shared/browser/runtime/browser-cdp-lab'
import { Label } from '../../ui/label'
import { Switch } from '../../ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { BrowserCdpLabAddresses } from './BrowserCdpLabAddresses'
import { getExperimentalSearchEntry } from './experimental-search'

const OFF: BrowserCdpLabStatus = { profileId: null, addresses: [], blocked: [] }

export function BrowserCdpLabSetting(): React.JSX.Element | null {
  const t = useTranslate()
  const [status, setStatus] = useState(OFF)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const api = window.api?.browser

  useEffect(() => {
    const refresh = (): void => {
      void api?.cdpLabStatus?.().then(setStatus, () => setFailed(true))
    }
    refresh()
    const stops = [api?.onSessionProfilesChanged(refresh), api?.onCdpLabBlocked?.(refresh)]
    return () => stops.forEach((stop) => stop?.())
  }, [api])

  // Absent in web and remote clients, which must not turn it on.
  const { setCdpLabEnabled, allowCdpLabAddress, withdrawCdpLabAddress } = api ?? {}
  if (!setCdpLabEnabled || !allowCdpLabAddress || !withdrawCdpLabAddress) {
    return null
  }

  const enabled = status.profileId !== null
  const change = async (run: () => Promise<BrowserCdpLabStatus>): Promise<boolean> => {
    setBusy(true)
    const next = await run().catch(() => null)
    if (next) {
      setStatus(next)
    }
    setFailed(next === null)
    setBusy(false)
    return next !== null
  }
  const allow = (addresses: string[]): Promise<boolean> =>
    change(async () => {
      let next = status
      for (const address of addresses) {
        next = await allowCdpLabAddress(address)
      }
      return next
    })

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
                "While it is on, lab tabs go without checking the address before each action, reporting what changed after it, and showing the agent's cursor. Page summaries of the direct connection hide what is in a password box, but other browser commands can read it. Do not type a real password or key, and sign in only with a test account."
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
              void change(() => setCdpLabEnabled(!enabled))
            }
          }}
        />
      </div>
      <BrowserCdpLabAddresses
        status={status}
        busy={busy}
        onAllow={allow}
        onWithdraw={(address) => void change(() => withdrawCdpLabAddress(address))}
      />
    </SearchableSetting>
  )
}
