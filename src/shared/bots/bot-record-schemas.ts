import * as z from 'zod'
import { BotImportedFromSchema } from './bot-import'
import { BotSharedFromSchema } from './bot-shared-from'
import { AGENT_CHAT_PERMISSION_MODES } from '../agent-launch/permissions/agent-chat-permission-mode'
import { LOCAL_EXECUTION_HOST_ID } from '../execution-host/execution-host'
import { BotLookAroundSchema } from './bot-look-around'
import { BotLaunchSchema } from './bot-launch'
import { BotTidyUpSchema } from './bot-tidy-up'
import { BotOfferAnswerSchema } from './bot-offer-answers'
import { BotCancelledWaitSchema } from './bot-cancelled-waits'
import { BotAvatarColorSchema } from './bot-avatar-color'
import { BotStoredOutfitSchema } from './bot-avatar-outfit'
import {
  BotSharePeopleFields,
  BotSharesSchema,
  botItemActivityMarksSchema
} from './bot-team-shares'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from './bot-agents'

export { BOT_AGENTS, BOT_HELD_BACK_AGENTS } from './bot-agents'

/** A new bot's automatic agent, by priority: Antigravity is listed right after Codex for display only. */
export const BOT_NEW_AGENT_PRIORITY: readonly BotAgent[] = BOT_AGENTS.flatMap((agent) =>
  [agent]
)

export const BOT_NAME_MAX_LENGTH = 64
export const BOT_HANDED_PAIRED_WORKSPACES_MAX = 50
export const BOT_MAX_MEMBERS = 200

const BotNameText = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .max(BOT_NAME_MAX_LENGTH)
    // The name is written into the bot's files; a line break would forge their structure.
    .refine((name) => !/\p{Cc}/u.test(name), 'Bot names cannot contain control characters')
)

export const BotNameSchema = lazyZodSchema(() =>
  BotNameText.refine((name) => name.length > 0, 'Missing bot name')
)

/** A new bot's name; empty names it `UNNAMED_BOT_NAME`, numbered past the host's bots that hold it. */
export const NewBotNameSchema = BotNameText

/** A person the owner lets ask the bot, by their user id on one connector's service. */
export const BotMemberSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    name: z.string(),
    /** The connector the id belongs to, e.g. `slack`. Absent on entries saved before sources, which are all Slack; any string, so a newer source never voids the bot. */
    source: z.string().min(1).optional(),
    /** The service's workspace the id belongs to: a Linear workspace, or a Slack team. A Slack entry without one is in the bot's first Slack workspace. */
    workspaceId: z.string().min(1).optional(),
    avatarUrl: z.string().optional().catch(undefined),
    /** `app`: another Slack app's bot user; `role`: a Discord role; `group`: a Feishu/Lark group. Absent for a person; an unknown kind reads as absent, so a newer one never voids the bot. */
    kind: z.enum(['app', 'role', 'group']).optional().catch(undefined)
  })
)

export const BotNotificationsSchema = lazyZodSchema(() =>
  z.object({
    needsPermission: z.boolean(),
    taskComplete: z.boolean(),
    couldNotFinish: z.boolean()
  })
)

export const BOT_MAX_SKILL_PROJECTS = 20

/** Its choices in order, as Settings offers them. */
export const BOT_ITEMS_STALE_CHOICES = [3, 5, 7, 14, 'never'] as const
export const BotItemsStaleSchema = lazyZodSchema(() =>
  z.union([z.literal(3), z.literal(5), z.literal(7), z.literal(14), z.literal('never')])
)
export type BotItemsStale = z.infer<typeof BotItemsStaleSchema>

export const BotSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    name: BotNameSchema,
    /** v1 bots live on this computer; SSH and WSL hosts come later. */
    hostId: z.literal(LOCAL_EXECUTION_HOST_ID),
    /** The home's name in ~/.orca/bots, reserved at create; never a path, so it cannot point outside. */
    folder: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    /** The bot's home folder workspace, in the hidden Bots project group. */
    folderWorkspaceId: z.string().min(1),
    agent: z.enum(BOT_AGENTS),
    avatar: z.string().nullable(),
    /** The mascot's tile color; absent or null, its own sky blue. Older hosts drop it. */
    avatarColor: BotAvatarColorSchema.nullable().optional().catch(undefined),
    /** What the mascot wears; absent or null, nothing. Kept as stored: one this version doesn't know draws
     *  as none (wornBotOutfit) but survives a save, for the version that added it. */
    avatarOutfit: BotStoredOutfitSchema.nullable().optional().catch(undefined),
    /** Mascot replaced by an automatic upload at the current revision. */
    generatedOverMascot: z.string().optional().catch(undefined),
    /** Bumped by every picture, color or outfit write, so a write can require that none landed since it was
     *  asked for (bots.avatar.upload `expectedAvatarRevision`). Absent is 0; older hosts drop it. */
    avatarRevision: z.number().int().nonnegative().optional().catch(undefined),
    /** Rotated when an explicit picture choice repairs a lost revision history. */
    avatarRevisionEpoch: z.uuid().optional().catch(undefined),
    paused: z.boolean(),
    /** An owner's override; absent, the bot's chats start like any native chat. */
    permissionMode: z.enum(AGENT_CHAT_PERMISSION_MODES).optional(),
    /** On Default, by Home chat: the mode Orca last gave it, at creation or from the Settings default,
     *  or `picked` once it was found on another mode, picked in that chat, which it keeps until a reset
     *  to Default. A Home with no entry takes the default once. Older hosts drop it. */
    homePermissionFollowed: z
      .record(z.string().min(1), z.enum(['picked', 'own', ...AGENT_CHAT_PERMISSION_MODES]))
      .optional()
      .catch(undefined),
    /** The owner's model and options for `agent`; absent on older bots and dropped by older hosts. */
    // A malformed value reads as unset rather than losing the whole bot.
    launch: BotLaunchSchema.optional().catch(undefined),
    notifications: BotNotificationsSchema,
    members: z.array(BotMemberSchema).max(BOT_MAX_MEMBERS).default([]),
    shares: BotSharesSchema.optional().catch(undefined),
    /** Its sessions also take the host's MCP server list (and so its sign-ins); absent is off. Only
     *  bots.tools.setHostMcpServers sets it, never the bot itself. Older hosts drop it. */
    hostMcpServers: z.boolean().optional().catch(undefined),
    /** Projects (repo ids) whose skills the bot loads when a chat starts; absent is none. */
    skillProjects: z.array(z.string().min(1)).max(BOT_MAX_SKILL_PROJECTS).optional(),
    /** Optional bound Project id; absent keeps the bot as a standalone folder bot. Older hosts drop it. */
    projectId: z.string().min(1).max(256).optional().catch(undefined),
    /** Explicit owner-approved subset of the bound Project's declared secret names this bot may use.
     *  Absent or malformed reads as none — never ambient inheritance. */
    projectSecretGrants: z.array(z.string().min(1).max(128)).max(100).optional().catch([]),
    /** Its place in the sidebar's Bots list, set by a drag; a bot without one follows the placed bots. */
    sidebarOrder: z.number().int().nonnegative().optional(),
    /** The bot's Chat, its one ongoing conversation; null until first opened. */
    chatSessionId: z.string().min(1).nullable().default(null),
    /** When chatSessionId became its Chat; its row line leaves out what finished before. Older hosts drop it. */
    chatStartedAt: z.number().optional().catch(undefined),
    /** The agent its Chat belongs to; an in-chat harness switch never changes it. Older hosts drop it. */
    chatAgent: z.enum(BOT_AGENTS).optional().catch(undefined),
    /** Look around, once changed; absent is on with the defaults. Older hosts drop it. */
    // A malformed value reads as unset rather than losing the whole bot.
    lookAround: BotLookAroundSchema.optional().catch(undefined),
    /** Nightly Tidy-up of its memory, once turned off (by its owner, or after it kept failing);
     *  absent is on. Older hosts drop it. */
    tidyUp: BotTidyUpSchema.optional().catch(undefined),
    /** Days an untouched item waits before it moves to Stale, or never;
     *  absent is 5. Older hosts drop it. */
    itemsStale: BotItemsStaleSchema.optional().catch(undefined),
    /** The newest item event its owner has seen in its Items tab; absent is none. Older hosts drop it. */
    itemsSeen: z.number().int().nonnegative().optional().catch(undefined),
    /** Activity's clear of the bot's items through this event: a Needs you item with no newer event, the owner's
     *  included, stays cleared. Absent is none. Older hosts drop it. */
    itemsCleared: z.number().int().nonnegative().optional().catch(undefined),
    ...BotSharePeopleFields,
    /** Activity's read / clear / unread marks on its Needs you items, by item uid, shared by every device
     *  its owner uses. Older hosts drop it. */
    itemActivityMarks: botItemActivityMarksSchema().optional().catch(undefined),
    /** Set at create: the Chat runs first-run setup until SOUL.md is written. Older bots never have it. */
    firstRun: z.literal(true).optional(),
    remoteOfferKickoff: z.literal(true).optional().catch(undefined),
    /** New bots its owner created from this bot's bot-create cards, by card, so each card stays Created
     *  however the new bot is renamed, and can't create a second one. */
    acceptedOffers: z
      .array(z.object({ offerId: z.string().min(1), botId: z.string().min(1) }))
      .optional()
      .catch(undefined),
    /** What its owner answered on its offer cards, by card. */
    offerAnswers: z.array(BotOfferAnswerSchema).optional().catch(undefined),
    /** Workspaces on a paired computer its owner handed it: their store holds the link, so Activity
     *  asks that computer for their agents. An entry whose workspace moved elsewhere is dropped. */
    handedPairedWorkspaces: z
      .array(
        z.object({
          environmentId: z.string().min(1),
          worktreeId: z.string().min(1),
          /** When it was handed over: only a computer's answer asked after this can prove a move away. */
          at: z.number().optional()
        })
      )
      .max(BOT_HANDED_PAIRED_WORKSPACES_MAX)
      .optional()
      .catch(undefined),
    /** Its waits cancelled before they ended, newest last. */
    cancelledWaits: z.array(BotCancelledWaitSchema).optional().catch(undefined),
    /** The other app's bot it was made from, so importing that bot again offers this one. */
    importedFrom: BotImportedFromSchema.optional().catch(undefined),
    /** The shared link it was made from. */
    sharedFrom: BotSharedFromSchema.optional().catch(undefined),
    /** The built-in template it was made from. */
    templateId: z.string().max(64).optional().catch(undefined),
    createdAt: z.number(),
    updatedAt: z.number()
  })
)

export type BotAgent = (typeof BOT_AGENTS)[number]
export type BotMember = z.infer<typeof BotMemberSchema>
export type BotNotifications = z.infer<typeof BotNotificationsSchema>
export type Bot = z.infer<typeof BotSchema>
