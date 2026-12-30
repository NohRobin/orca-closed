import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

export const WIKI_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['wiki', 'search'],
    summary: 'Find pages of the team wikis registered in Orca',
    usage: 'orca wiki search <words>... [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'query'],
    positionalArgs: ['query'],
    variadicPositional: true,
    repeatableFlags: ['query'],
    notes: [
      'Searches by meaning and prints the matching sections once a model is set in Settings and the index is ready; ask in full sentences then.',
      'Otherwise searches by keywords in the copy from the last refresh, which works offline. The first line says which it was.'
    ],
    examples: ['orca wiki search "운영 배포는 언제 하나요?"', 'orca wiki search "배포 절차"']
  },
  {
    path: ['wiki', 'read'],
    summary: 'Print one team wiki page',
    usage: 'orca wiki read <ref-or-title> [--offset <characters>] [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'page', 'offset'],
    positionalArgs: ['page'],
    variadicPositional: true,
    repeatableFlags: ['page'],
    notes: [
      'A search prints a ref such as doc-0123456789abcdef for each page. Use it instead of the page name, which a shell could run parts of.',
      'A long page prints in parts; pass the offset it names to read on.'
    ],
    examples: [
      'orca wiki read doc-0123456789abcdef',
      'orca wiki read doc-0123456789abcdef --offset 6000'
    ]
  }
]
