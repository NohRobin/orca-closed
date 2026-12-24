import { defineFixture } from '../../component-fixtures/component-fixture'
import { ProjectTools } from './ProjectTools'
export const checks = defineFixture({
  width: 600,
  setup() {
    window.api.projectTools = async () => ({
      root: '/sample/client',
      revision: 'sample',
      trusted: false,
      commands: [
        { name: 'type-check', script: 'type-check', group: '검사', body: 'tsc --noEmit' },
        { name: 'lint', script: 'lint', group: '검사', body: 'eslint src' },
        { name: 'format', script: 'format:check', group: '검사', body: 'prettier --check .' }
      ],
      runs: {
        lint: { status: 'failed', log: 'src/sample.ts:4 no-unused-vars' },
        'type-check': { status: 'passed', log: 'ok' }
      }
    })
  },
  render: () => <ProjectTools id="sample" quality />,
  async interact(frame) {
    frame.querySelector('button')?.click()
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
})
