// The mark on a host-list entry that came from a team repository. It keeps the definition the user
// approved, so an entry changed since by anything else shows as the user's.
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'

const StringMap = lazyZodSchema(() => z.record(z.string(), z.string()))

/** As the repository writes it: a value kept on this computer is `${NAME}`, never the value. */
const DefinitionSchema = lazyZodSchema(() =>
  z.union([
    z.object({ url: z.string(), headers: StringMap }),
    z.object({ command: z.string(), args: z.array(z.string()), env: StringMap })
  ])
)
export type GitMcpDefinition = z.infer<typeof DefinitionSchema>

const GitSourceMarkSchema = lazyZodSchema(() =>
  z.object({
    source: z.string(),
    /** The repository, as the list names it. */
    name: z.string(),
    server: z.string(),
    definition: DefinitionSchema
  })
)
export type GitSourceMark = z.infer<typeof GitSourceMarkSchema>

export const gitSourceMarkOf = (extras: Record<string, unknown>): GitSourceMark | null =>
  GitSourceMarkSchema.safeParse(extras.gitSource).data ?? null
