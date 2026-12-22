// Stubbed cloud shares client: Orca Cloud connector endpoints were removed.
import type { SharedBotHeldState } from '../../../shared/bots/shared-bot-hosts'

export const MAX_HELD_MESSAGE_CHARS = 1_400_000
export const UNKNOWN_SHARE_REFUSAL = 'unknown_share'

export type SharedBotsCloudResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number | null; error: string }

export type ConnectorShareOffer = {
  devicePublicKey: string
  sealedOffer: string
}

export type ConnectorSharesMineItem = {
  shareId: string
  botId: string
  botName: string
  ownerName: string
  state: 'pending' | 'accepted' | 'active' | 'ready' | 'revoked'
  botPurpose?: string | null
  hostKey?: string
  hostOnline: boolean
  agentCard?: Record<string, unknown> | null
  offers?: ConnectorShareOffer[]
  held: { clientMessageId: string; state: SharedBotHeldState }[]
}

export type ConnectorSharesMine = {
  shares: ConnectorSharesMineItem[]
}

export type ConnectorShareAcceptRequest = Record<string, unknown>
export type ConnectorShareHoldRequest = {
  v: 1
  clientMessageId: string
  sealed: string
}

/** One accepted share's device, whose offer from the host the next share-list read waits for. */
export type SharedBotOfferWait = { shareId: string; devicePublicKey: string }

export type SharedBotsCloud = {
  mine: (wait?: SharedBotOfferWait) => Promise<SharedBotsCloudResult<ConnectorSharesMine>>
  accept: (
    shareId: string,
    request: ConnectorShareAcceptRequest
  ) => Promise<SharedBotsCloudResult<Record<string, unknown>>>
  decline: (shareId: string) => Promise<SharedBotsCloudResult<Record<string, unknown>>>
  hold: (
    shareId: string,
    request: ConnectorShareHoldRequest
  ) => Promise<SharedBotsCloudResult<Record<string, unknown>>>
}

const DISABLED_RESULT = {
  ok: false as const,
  status: 404,
  error: 'connectors_disabled'
}

export function sharedBotsCloud(_cloud: unknown): SharedBotsCloud {
  return {
    mine: async () => DISABLED_RESULT,
    accept: async () => DISABLED_RESULT,
    decline: async () => DISABLED_RESULT,
    hold: async () => DISABLED_RESULT
  }
}

export class CloudSharesSupport {
  value: boolean | null = null
  private readAs: string | null = null

  constructor(private readonly account: () => string | null) {}

  forgetIfSwitched(forgot: () => void): void {
    const account = this.account()
    if (account === this.readAs) {
      return
    }
    this.readAs = account
    const known = this.value
    this.value = null
    if (known !== null) {
      forgot()
    }
  }

  async read(cloud: SharedBotsCloud | null, forgot: () => void, wait?: SharedBotOfferWait) {
    this.forgetIfSwitched(forgot)
    const account = this.readAs
    const answer = cloud ? await cloud.mine(wait) : null
    if (this.account() !== account || this.readAs !== account) {
      return null
    }
    this.value = sharesSupported(answer, this.value)
    return answer
  }

  sharesIn(answer: Awaited<ReturnType<SharedBotsCloud['mine']>> | null) {
    if (answer?.ok) {
      return answer.value.shares
    }
    return answer?.error === 'signed_out' && this.account() === null ? [] : null
  }
}

export function sharesSupported(
  answer: Awaited<ReturnType<SharedBotsCloud['mine']>> | null,
  known: boolean | null
): boolean | null {
  if (!answer || answer.ok) {
    return answer !== null
  }
  return answer.error === 'signed_out' || answer.status === 404 ? false : known
}
