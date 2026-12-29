import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type {
  ModelConnectionAgent,
  ModelConnectionProblem,
  ModelConnectionStep
} from '../../../../../../shared/model-connection/model-connection-check'

export function getModelConnectionTitle(t: Translate = translate): string {
  return t('settings.agents.modelConnection.title', 'Company model connection check')
}

export function getModelConnectionDescription(t: Translate = translate): string {
  return t(
    'settings.agents.modelConnection.description',
    'Runs the installed program on this computer to see whether your company model answers and can read a file. It uses one sample file in a temporary folder and leaves no chat behind.'
  )
}

export function modelConnectionStepLabel(step: ModelConnectionStep, t: Translate): string {
  switch (step) {
    case 'address':
      return t('settings.agents.modelConnection.stepAddress', 'Reach the company model address')
    case 'answer':
      return t('settings.agents.modelConnection.stepAnswer', 'Get a short answer in Korean')
    case 'tool':
      return t('settings.agents.modelConnection.stepTool', 'Read a sample file and return its text')
  }
}

/** What went wrong and what to fix, in words that never carry server text. */
export function modelConnectionProblemText(
  agent: ModelConnectionAgent,
  problem: ModelConnectionProblem,
  t: Translate
): string {
  const claude = agent === 'claude'
  switch (problem) {
    case 'addressMissing':
      return claude
        ? t(
            'settings.agents.modelConnection.claudeAddressMissing',
            'No model address is set. Put your company address in ANTHROPIC_BASE_URL, without /v1 at the end.'
          )
        : t(
            'settings.agents.modelConnection.openCodeAddressMissing',
            'No model address is set. Put your company address, with /v1 at the end, in baseURL in opencode.json.'
          )
    case 'addressBlocked':
      return claude
        ? t(
            'settings.agents.modelConnection.claudeAddressBlocked',
            'The address was not recognized as a company address, so nothing was sent. Check ANTHROPIC_BASE_URL. If it is a company address, ask your administrator to add it to ORCA_INTERNAL_MODEL_HOSTS.'
          )
        : t(
            'settings.agents.modelConnection.openCodeAddressBlocked',
            'The address was not recognized as a company address, so nothing was sent. Check baseURL and model in opencode.json. If it is a company address, ask your administrator to add it to ORCA_INTERNAL_MODEL_HOSTS.'
          )
    case 'authFailed':
      return claude
        ? t(
            'settings.agents.modelConnection.claudeAuthFailed',
            'The server did not accept the key. Check the key in ANTHROPIC_AUTH_TOKEN. Claude Code does not read LITELLM_API_KEY.'
          )
        : t(
            'settings.agents.modelConnection.openCodeAuthFailed',
            'The server did not accept the key. Check apiKey in opencode.json. If it says env:LITELLM_API_KEY, check that variable. OpenCode does not read ANTHROPIC_AUTH_TOKEN.'
          )
    case 'modelName':
      return claude
        ? t(
            'settings.agents.modelConnection.claudeModelName',
            'The server does not know this model name, or your key may not use it. Check the name in ANTHROPIC_MODEL, and that ANTHROPIC_BASE_URL does not end with /v1.'
          )
        : t(
            'settings.agents.modelConnection.openCodeModelName',
            'The server does not know this model name, or your key may not use it. Check model and models in opencode.json, and that baseURL ends with /v1.'
          )
    case 'cliMissing':
      return t(
        'settings.agents.modelConnection.cliMissing',
        'The program is not installed, or Orca cannot find it. Install it using the company-provided installer, then check again.'
      )
    case 'cliFailed':
      return t(
        'settings.agents.modelConnection.cliFailed',
        'The program could not start. Open a terminal in Orca, run it there, and see what it says.'
      )
    case 'connectionFailed':
      return t(
        'settings.agents.modelConnection.connectionFailed',
        'Could not reach the address. Check the address and port, the company network, and whether the model server is running.'
      )
    case 'serverError':
      return t(
        'settings.agents.modelConnection.serverError',
        'The model server is busy or has a problem. Try again in a moment. If it keeps happening, tell the model server administrator.'
      )
    case 'answerNotKorean':
      return t(
        'settings.agents.modelConnection.answerNotKorean',
        'The server answered, but not in Korean. Check that the right model is chosen.'
      )
    case 'toolFormat':
      return t(
        'settings.agents.modelConnection.toolFormat',
        'The model answers, but the file reading request did not work. Ask the model server administrator to check the tool call settings (in vLLM, --enable-auto-tool-choice and --tool-call-parser).'
      )
    case 'timedOut':
      return t(
        'settings.agents.modelConnection.timedOut',
        'No answer came in time, so the check stopped. The model may be busy. Try again in a moment.'
      )
    case 'unknown':
      return t(
        'settings.agents.modelConnection.unknown',
        'The check failed for a reason Orca does not recognize. Open a terminal in Orca, run the program there, and see what it says.'
      )
  }
}
