import {
  claudeBackgroundArgs,
  claudeTextGenerationToolArgs
} from '../../../text-generation/launch/claude-background-run-isolation'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type {
  CommitMessageAgentSpec,
  CommitMessageModel,
  ThinkingLevel
} from './commit-message-agent-spec'
import {
  CLAUDE_MODEL_LIST_ARGS,
  CLAUDE_MODEL_LIST_STDIN
} from '../../../agent-session/options/model-catalog/claude-model-list-probe'

type PrimaryAgentSpecDeps = {
  CLAUDE_THINKING_LEVELS: ThinkingLevel[]
  OPENAI_THINKING_LEVELS: ThinkingLevel[]
  parseClaudeModels: (stdout: string) => CommitMessageModel[]
  parseLineModels: (stdout: string) => CommitMessageModel[]
  parsePiModels: (stdout: string) => CommitMessageModel[]
  withOpenAiThinking: (
    id: string
  ) => Pick<CommitMessageModel, 'thinkingLevels' | 'defaultThinkingLevel'>
}

export function buildPrimaryCommitMessageAgentSpecs({
  CLAUDE_THINKING_LEVELS,
  parseClaudeModels,
  parseLineModels,
  withOpenAiThinking
}: PrimaryAgentSpecDeps): Partial<Record<TuiAgent, CommitMessageAgentSpec>> {
  return {
    claude: {
      id: 'claude',
      modelFlag: [{ aliases: ['--model'] }],
      effortFlag: [{ aliases: ['--effort'] }],
      label: 'Claude',
      binary: 'claude',
      // Claude -p accepts large prompts on stdin when no positional prompt is supplied.
      promptDelivery: 'stdin',
      buildArgs: ({
        model,
        thinkingLevel,
        strictMcp,
        legacyToolPolicy,
        omitSessionPersistence,
        toolFree,
        userArgs
      }) => [
        '-p',
        ...(omitSessionPersistence ? [] : ['--no-session-persistence']),
        '--output-format',
        'text',
        '--model',
        model,
        ...claudeTextGenerationToolArgs({ strictMcp, legacyToolPolicy, toolFree }),
        ...(thinkingLevel ? ['--effort', thinkingLevel] : []),
        ...claudeBackgroundArgs(strictMcp, userArgs)
      ],
      singletonOptions: [['--model']],
      modelSource: 'dynamic',
      // list_models reads the picker without a listing subcommand; older CLIs exit 0 with control errors, retaining fallback models.
      modelDiscovery: {
        binary: 'claude',
        args: [...CLAUDE_MODEL_LIST_ARGS],
        stdinPayload: CLAUDE_MODEL_LIST_STDIN,
        parse: parseClaudeModels
      },
      models: [
        {
          // Use provider/account aliases; Bedrock/Vertex may reject hardcoded version IDs.
          id: 'haiku',
          label: 'Haiku'
        },
        {
          id: 'sonnet',
          label: 'Sonnet',
          thinkingLevels: CLAUDE_THINKING_LEVELS,
          defaultThinkingLevel: 'low'
        },
        {
          id: 'opus',
          label: 'Opus',
          thinkingLevels: CLAUDE_THINKING_LEVELS,
          defaultThinkingLevel: 'low'
        }
      ],
      defaultModelId: 'sonnet'
    },
    opencode: {
      id: 'opencode',
      modelFlag: [{ aliases: ['--model', '-m'] }],
      effortFlag: [{ aliases: ['--variant'] }],
      label: 'OpenCode',
      binary: 'opencode',
      // OpenCode stdin avoids cross-platform argv limits for large staged diffs.
      promptDelivery: 'stdin',
      buildArgs: ({ model, thinkingLevel }) => [
        'run',
        ...(model && model !== 'default' ? ['--model', model] : []),
        '--agent',
        'build',
        '--format',
        'json',
        ...(thinkingLevel ? ['--variant', thinkingLevel] : [])
      ],
      singletonOptions: [['--model', '-m'], ['--agent'], ['--format'], ['--variant']],
      modelSource: 'dynamic',
      modelDiscovery: { binary: 'opencode', args: ['models'], parse: parseLineModels },
      models: [
        { id: 'default', label: 'Config default' },
        {
          id: 'opencode/gpt-5.4-mini',
          label: 'OpenCode GPT 5.4 Mini',
          ...withOpenAiThinking('gpt-5.4-mini')
        }
      ],
      defaultModelId: 'default'
    },
    opencode2: {
      id: 'opencode2',
      modelFlag: [{ aliases: ['--model', '-m'] }],
      effortFlag: [{ aliases: ['--model', '-m'], modelVariant: true }],
      label: 'OpenCode 2',
      binary: 'opencode2',
      promptDelivery: 'stdin',
      buildArgs: ({ model, thinkingLevel }) => [
        'run',
        ...(model && model !== 'default'
          ? ['--model', thinkingLevel ? `${model}#${thinkingLevel}` : model]
          : []),
        '--agent',
        'build',
        '--format',
        'json'
      ],
      singletonOptions: [['--model', '-m'], ['--agent'], ['--format']],
      modelSource: 'dynamic',
      modelDiscovery: { binary: 'opencode2', args: ['models'], parse: parseLineModels },
      models: [
        { id: 'default', label: 'Config default' },
        {
          id: 'opencode/gpt-5.4-mini',
          label: 'OpenCode GPT 5.4 Mini',
          ...withOpenAiThinking('gpt-5.4-mini')
        }
      ],
      defaultModelId: 'default'
    }
  }
}
