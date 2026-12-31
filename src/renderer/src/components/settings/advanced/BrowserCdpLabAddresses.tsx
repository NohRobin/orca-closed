import { useId, useState } from 'react'
import { parseBrowserCdpLabAddress } from '../../../../../shared/browser/runtime/browser-cdp-lab'
import type { BrowserCdpLabStatus } from '../../../../../shared/browser/runtime/browser-cdp-lab'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Label } from '../../ui/label'

type Problem = { kind: 'invalid' | 'this-computer' | 'comma-list'; typed: string }

function AddressRows({
  addresses,
  action,
  busy,
  onAction
}: {
  addresses: readonly string[]
  action: string
  busy: boolean
  onAction: (address: string) => void
}): React.JSX.Element {
  return (
    <ul className="space-y-1">
      {addresses.map((address) => (
        <li key={address} className="flex items-center justify-between gap-2">
          <span className="min-w-0 font-mono text-xs wrap-anywhere">{address}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="shrink-0"
            disabled={busy}
            aria-label={`${address} ${action}`}
            onClick={(event) => {
              // As with the switch, a script's click counts for nothing.
              if (event.nativeEvent.isTrusted) {
                onAction(address)
              }
            }}
          >
            {action}
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** The only place an address is allowed for the lab. */
export function BrowserCdpLabAddresses({
  status,
  busy,
  onAllow,
  onWithdraw
}: {
  status: Pick<BrowserCdpLabStatus, 'addresses' | 'blocked'>
  busy: boolean
  onAllow: (addresses: string[]) => Promise<boolean>
  onWithdraw: (address: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<Problem | null>(null)
  const add = t('settings.experimental.browserCdpLab.addresses.add', 'Add')

  const submit = async (): Promise<void> => {
    // Several can be pasted at once, as the list starts empty each time.
    const typed = text.split(/\s+/).filter(Boolean)
    const addresses: string[] = []
    for (const one of typed) {
      const input = parseBrowserCdpLabAddress(one)
      if ('problem' in input) {
        setProblem({ kind: input.problem, typed: one })
        return
      }
      addresses.push(input.address)
    }
    if (addresses.length > 0 && (await onAllow(addresses))) {
      setText('')
    }
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={id}>
            {t('settings.experimental.browserCdpLab.addresses.title', 'Allowed addresses')}
          </Label>
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.experimental.browserCdpLab.addresses.help',
              'Add a development or test server to connect to its tabs too. The scheme, name or IP address, and port must match exactly; without a scheme, http is used. This computer always works. Removing an address empties the tabs that show it. The list is cleared when Orca restarts.'
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.experimental.browserCdpLab.addresses.abilities',
              'In these tabs agents can read the screen, click, type and run scripts in the page. Where you are signed in, that includes whatever the account can do, such as saving, approving or deleting.'
            )}
          </p>
        </div>
        {status.addresses.length > 0 ? (
          <AddressRows
            addresses={status.addresses}
            action={t('settings.experimental.browserCdpLab.addresses.remove', 'Remove')}
            busy={busy}
            onAction={onWithdraw}
          />
        ) : null}
        <div className="flex items-center gap-2">
          <Input
            id={id}
            value={text}
            disabled={busy}
            variant="code"
            density="compact"
            placeholder={t(
              'settings.experimental.browserCdpLab.addresses.example',
              'http://10.0.0.5:8080'
            )}
            aria-invalid={problem !== null}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(event) => {
              setText(event.target.value)
              setProblem(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.nativeEvent.isTrusted) {
                event.preventDefault()
                void submit()
              }
            }}
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="shrink-0"
            disabled={busy || text.trim() === ''}
            onClick={(event) => {
              if (event.nativeEvent.isTrusted) {
                void submit()
              }
            }}
          >
            {add}
          </Button>
        </div>
        {problem ? (
          <p id={`${id}-problem`} role="alert" className="text-xs text-destructive">
            {problem.kind === 'this-computer'
              ? t(
                  'settings.experimental.browserCdpLab.addresses.thisComputer',
                  '{{address}} is this computer, which always works.',
                  { address: problem.typed }
                )
              : problem.kind === 'comma-list'
                ? t(
                    'settings.experimental.browserCdpLab.addresses.commaList',
                    '{{address}}: separate addresses with spaces, not commas. Nothing was added.',
                    { address: problem.typed }
                  )
                : t(
                    'settings.experimental.browserCdpLab.addresses.invalid',
                    '{{address}} cannot be added. Enter one address, such as http://10.0.0.5:8080, without wildcards (*), a user name or a password.',
                    { address: problem.typed }
                  )}
          </p>
        ) : null}
      </div>
      {status.blocked.length > 0 ? (
        <div className="space-y-2">
          <div className="space-y-1">
            <p className="text-sm font-medium">
              {t('settings.experimental.browserCdpLab.addresses.blockedTitle', 'Blocked addresses')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.experimental.browserCdpLab.addresses.blockedHelp',
                'Lab tabs asked for these. Add only what the page needs, then reload the tab.'
              )}
            </p>
          </div>
          <AddressRows
            addresses={status.blocked}
            action={add}
            busy={busy}
            onAction={(address) => void onAllow([address])}
          />
        </div>
      ) : null}
    </div>
  )
}
