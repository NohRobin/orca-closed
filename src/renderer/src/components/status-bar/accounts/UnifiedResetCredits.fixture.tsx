import { defineFixture } from '../../../component-fixtures/component-fixture'
import { translate } from '@/i18n/i18n'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { indexAccountUsageObservations } from '../../../../../shared/agent-usage/rate-limits/account-usage-observations'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getClaudeResetOffers } from '../../../../../shared/agent-usage/rate-limits/claude-reset-grants'
import { SettingsGroup } from '../../settings/section-layout/SettingsGroup'
import type { AccountsPaneSectionModel } from '../../settings/accounts/accounts-pane-types'
import { renderClaudeAccountRow } from '../../settings/accounts/claude/accounts-pane-claude-account-row'
import { formatResetCreditExpiry } from '../usage/provider-usage-panel'
import { UsageRow } from '../usage/UsageRosterPanel'
import { canOfferReset } from '../usage/usage-row-actions'
import { ProviderIdentityCard } from './ProviderIdentityCard'
import { ResetActionButton, ResetCredits, ResetConfirmation } from './ResetCredits'
import * as claudeCopy from './claude-reset-copy'

const NOW = Date.now()
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const noop = (): void => {}
const asyncNoop = async (): Promise<void> => {}

function makeClaude(
  sessionPct: number,
  weeklyPct: number,
  grants: NonNullable<ProviderRateLimits['claudeResetGrants']>['grants']
): ProviderRateLimits {
  const total = grants.reduce((sum, g) => sum + g.resetsLeft, 0)
  const earliest = grants.reduce<number | null>(
    (min, g) => (g.endsAt !== null && (min === null || g.endsAt < min) ? g.endsAt : min),
    null
  )
  return {
    provider: 'claude',
    planType: 'max',
    session: {
      usedPercent: sessionPct,
      windowMinutes: 300,
      resetsAt: NOW + 2 * HOUR,
      resetDescription: null
    },
    weekly: {
      usedPercent: weeklyPct,
      windowMinutes: 10080,
      resetsAt: NOW + 4 * DAY,
      resetDescription: null
    },
    updatedAt: NOW - 30_000,
    error: null,
    status: 'ok',
    ...(total > 0
      ? { rateLimitResetCredits: { availableCount: total, nextExpiresAt: earliest } }
      : {}),
    ...(grants.length > 0 ? { claudeResetGrants: { exhausted: [], grants } } : {}),
    usageMetadata: {
      readingAccount: { accountId: 'claude-active', runtime: 'host', wslDistro: null }
    }
  }
}

const baseAccount = (id: string, email: string) => ({
  id,
  email,
  createdAt: NOW,
  updatedAt: NOW,
  lastAuthenticatedAt: NOW
})
const claudeAccounts: ClaudeRateLimitAccountsState['accounts'] = [
  { ...baseAccount('claude-active', 'alice@example.test'), authMethod: 'subscription-oauth' },
  { ...baseAccount('claude-inactive', 'work@example.test'), authMethod: 'subscription-oauth' }
]

function buildSettingsModel(
  claudeReading: ProviderRateLimits,
  opts: {
    claudeRedeeming?: boolean
    claudeFailed?: boolean
  } = {}
): AccountsPaneSectionModel {
  const claudeOffers = getClaudeResetOffers(claudeReading, NOW)
  const claudeCount = claudeReading.rateLimitResetCredits?.availableCount ?? 0
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: fixture model with only row-read fields.
  return {
    accountOwner: { kind: 'local' },
    accountRuntime: { runtime: 'host', wslDistro: null, label: 'macOS' },
    accountRuntimeUnavailable: false,
    accountVisibilityOptions: { remoteOwner: false, ownerPlatform: 'darwin' },
    claudeAccountUsage: indexAccountUsageObservations(claudeReading, []),
    claudeAccounts: { accounts: claudeAccounts, activeAccountId: 'claude-active' },
    claudeAction: 'idle',
    isRemoteAccountScope: false,
    renamingAccountKeys: new Set<string>(),
    runClaudeAccountAction: asyncNoop,
    setRemoveClaudeTarget: noop,
    setRenameTarget: noop,
    usageActions: {
      refreshingClaude: false,
      refreshClaude: noop,
      claudeReset: {
        canRedeem: claudeOffers.length > 0,
        creditCount: claudeCount,
        isRedeeming: Boolean(opts.claudeRedeeming),
        redeemingAccountId: opts.claudeRedeeming || opts.claudeFailed ? 'claude-active' : null,
        failed: Boolean(opts.claudeFailed),
        tooltip: claudeCopy.formatClaudeResetTooltip(
          claudeOffers,
          claudeCount,
          Boolean(opts.claudeFailed),
          translate
        ),
        onReset: noop
      }
    }
  } as unknown as AccountsPaneSectionModel
}

function renderRowPreview(
  p: ProviderRateLimits,
  opts: {
    isRedeeming?: boolean
    failed?: boolean
  } = {}
): React.JSX.Element {
  const count = p.rateLimitResetCredits?.availableCount ?? 0
  const canShow =
    Boolean(opts.isRedeeming) ||
    Boolean(opts.failed) ||
    canOfferReset(p, { canRedeemReset: count > 0 })
  const action = canShow ? (
    <ResetActionButton
      resetCreditCount={count}
      isRedeemingReset={Boolean(opts.isRedeeming)}
      resetFailed={Boolean(opts.failed)}
      onReset={noop}
    />
  ) : null
  return (
    <div className="px-3.5 py-2">
      <UsageRow
        p={p}
        display="used"
        state={{ kind: 'usage', statusLabel: '', detail: null, note: null }}
        showSignInAction={false}
        now={NOW}
        mode="compact"
        action={action}
      />
    </div>
  )
}

function renderCardPreview(
  p: ProviderRateLimits,
  opts: {
    isRedeeming?: boolean
    failed?: boolean
  } = {}
): React.JSX.Element {
  const count = p.rateLimitResetCredits?.availableCount ?? 0
  const canShow =
    Boolean(opts.isRedeeming) ||
    Boolean(opts.failed) ||
    canOfferReset(p, { canRedeemReset: count > 0 })
  const footer =
    count > 0 ? (
      <ResetCredits
        resetCreditCount={count}
        resetCreditExpiry={formatResetCreditExpiry(p.rateLimitResetCredits?.nextExpiresAt, count)}
        canRedeemReset={canShow}
        isRedeemingReset={Boolean(opts.isRedeeming)}
        resetFailed={Boolean(opts.failed)}
        onReset={noop}
      />
    ) : undefined
  return (
    <div className="w-[400px] rounded-lg border border-border bg-popover p-2.5">
      <ProviderIdentityCard
        p={p}
        accountLabel="alice@example.test"
        usagePercentageDisplay="used"
        footer={footer}
      />
    </div>
  )
}

export const heldUsageRemains = defineFixture({
  width: 860,
  render: () => {
    const claude = makeClaude(38, 62, [
      { id: 'w1', kind: 'weekly', clears: ['seven_day'], resetsLeft: 1, endsAt: NOW + 11 * DAY }
    ])
    return (
      <div className="space-y-4 bg-background p-4">
        <div className="w-[440px] rounded-lg border border-border bg-popover py-1">
          {renderRowPreview(claude)}
        </div>
        <div className="flex flex-wrap gap-4">{renderCardPreview(claude)}</div>
      </div>
    )
  }
})

export const atLimitAllSurfaces = defineFixture({
  width: 860,
  render: () => {
    const claude = makeClaude(100, 62, [
      { id: 's1', kind: 'session', clears: ['five_hour'], resetsLeft: 2, endsAt: NOW + 13 * DAY }
    ])
    const model = buildSettingsModel(claude)
    return (
      <div className="space-y-4 bg-background p-4">
        <div className="w-[440px] rounded-lg border border-border bg-popover py-1">
          {renderRowPreview(claude)}
        </div>
        <div className="flex flex-wrap gap-4">{renderCardPreview(claude)}</div>
        <div className="space-y-3 rounded-lg border border-border bg-popover p-4">
          <SettingsGroup title="Claude">
            <div data-settings-row="" className="space-y-2 py-2">
              {claudeAccounts.map((account) => renderClaudeAccountRow(account, model))}
            </div>
          </SettingsGroup>
        </div>
      </div>
    )
  }
})

export const redeemingAndFailed = defineFixture({
  width: 860,
  render: () => {
    const claude = makeClaude(100, 62, [
      { id: 's1', kind: 'session', clears: ['five_hour'], resetsLeft: 2, endsAt: NOW + 13 * DAY }
    ])
    return (
      <div className="space-y-4 bg-background p-4">
        <div className="w-[440px] rounded-lg border border-border bg-popover py-1">
          {renderRowPreview(claude, { isRedeeming: true })}
          {renderRowPreview(claude, { failed: true })}
        </div>
        <div className="flex flex-wrap gap-4">
          {renderCardPreview(claude, { isRedeeming: true })}
          {renderCardPreview(claude, { failed: true })}
        </div>
      </div>
    )
  }
})

export const cantClaimAndNoResets = defineFixture({
  width: 860,
  render: () => {
    const emptyClaude = makeClaude(100, 62, [])
    return (
      <div className="space-y-4 bg-background p-4">
        <div className="w-[440px] rounded-lg border border-border bg-popover py-1">
          {renderRowPreview(emptyClaude)}
        </div>
      </div>
    )
  }
})

export const confirmSeveralKinds = defineFixture({
  width: 520,
  render: () => (
    <div className="h-[360px] bg-background">
      <ResetConfirmation
        open
        onOpenChange={noop}
        skipFutureResetConfirm={false}
        onSkipChange={noop}
        isRedeemingReset={false}
        onConfirm={asyncNoop}
        title="Reset Claude limit?"
        description="This uses one weekly reset for alice@example.test and refills its weekly limit now."
        options={[
          { value: 'weekly', label: 'Weekly reset', detail: '1 left · use by Dec 18' },
          { value: 'full', label: 'Full reset', detail: '1 left · use by Jan 4' },
          { value: 'fable', label: 'Fable reset', detail: '1 left · use by Dec 22' }
        ]}
        selectedOption="weekly"
        onOptionChange={noop}
        showSkipConfirm={false}
      />
    </div>
  )
})
