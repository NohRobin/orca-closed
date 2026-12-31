import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const BROWSER_CDP_LAB_SPEC: CommandSpec = {
  path: ['tab', 'cdp'],
  hidden: true,
  browserPageTarget: true,
  summary: 'Run a local browser lab action',
  usage: 'orca tab cdp --page <id> (--action <action> | --steps <json> | --steps-stdin)',
  allowedFlags: [
    ...CLI_GLOBAL_FLAGS,
    'page',
    'action',
    'element',
    'value',
    'key',
    'steps',
    'steps-stdin'
  ]
}
