import { expect } from '@stablyai/playwright-test'
import { waitForSessionReady } from '../desktop/renderer-probes/store'
import {
  bands,
  enter,
  rail,
  seedAutomations,
  seedSkills,
  test
} from './rail-page-workbench-fixture'

const layouts = [
  { width: 1280, theme: 'light' },
  { width: 560, theme: 'dark' },
  { width: 1280, theme: 'dark' },
  { width: 560, theme: 'light' }
] as const

for (const layout of layouts) {
  const variant = `${layout.width}px ${layout.theme}`

  test(`Automations toolbar and Runs navigation at ${variant}`, async ({ orcaPage }) => {
    if (layout.width === 560) {
      await seedAutomations(orcaPage)
    }
    const { root, header, toolbar } = await enter(orcaPage, 'automations', 'Automations', layout)
    const search = toolbar.getByRole('textbox', { name: 'Search automations' })
    const searchButton = toolbar.getByRole('button', { name: 'Search', exact: true })
    await expect(layout.width === 560 ? searchButton : search).toBeVisible()
    await expect(toolbar).toHaveCSS('height', '42px')
    const newAutomation = header.getByRole('button', { name: 'New Automation' })
    await expect(newAutomation).toBeVisible()
    await expect(newAutomation).toHaveAttribute('data-contextual-tour-target', 'automations-create')
    await newAutomation.click()
    await expect(orcaPage.getByRole('dialog', { name: /create automation/i })).toBeVisible()
    await orcaPage.keyboard.press('ControlOrMeta+f')
    await expect(toolbar.locator('input')).not.toBeFocused()
    await orcaPage.keyboard.press('Escape')
    const filter = toolbar.getByRole('button', { name: 'Filters' })
    await filter.click()
    const status = orcaPage.getByRole('menuitem', { name: 'Status' })
    await expect(status).toBeVisible()
    await status.press('ArrowRight')
    await orcaPage.getByRole('menuitemradio', { name: 'Paused' }).click()
    await expect(filter).toHaveAccessibleName('Filters (1)')
    await expect(root.getByRole('button', { name: 'Remove Status filter' })).toBeVisible()
    await root.getByRole('button', { name: 'Remove Status filter' }).click()
    await orcaPage.keyboard.press('ControlOrMeta+f')
    await expect(search).toBeFocused()
    await search.fill('Example automation 18')
    if (layout.width === 560) {
      await expect(root.getByText('Example automation 18', { exact: true })).toBeVisible()
      await expect(root.getByText('Example automation 01', { exact: true })).toBeHidden()
    }
    await orcaPage.keyboard.press('Escape')
    await expect(search).toHaveValue('')
    if (layout.width === 560) {
      await orcaPage.keyboard.press('Escape')
      await expect(search).toBeHidden()
    }
    const runs = toolbar.getByRole('button', { name: 'Runs' })
    await expect(runs).toHaveAttribute('data-contextual-tour-target', 'automations-runs')
    await runs.click()
    await expect(runs).toHaveAttribute('aria-current', 'page')
    await expect(
      layout.width === 560 ? searchButton : toolbar.getByRole('textbox', { name: 'Search runs' })
    ).toBeVisible()
    await expect(header.getByRole('button', { name: 'Refresh runs' })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Automations' }).click()
    await expect(layout.width === 560 ? searchButton : search).toBeVisible()
  })

  test(`Skills view switching, filters and selection at ${variant}`, async ({
    electronApp,
    orcaPage
  }, info) => {
    await seedSkills(electronApp)
    await waitForSessionReady(orcaPage)
    await orcaPage.evaluate(() => window.__store!.getState().connectCurrentOrcaProfile())
    const seededCount = await orcaPage.evaluate(async () => {
      const discovery = await window.api.skills.discover({ refresh: true })
      return discovery.skills.filter((skill) => skill.name.startsWith('workbench-example-')).length
    })
    expect(seededCount).toBe(20)
    const { header, toolbar, root } = await enter(orcaPage, 'skills', 'Skills', layout)
    const home = toolbar.getByRole('radio', { name: /^Home/ })
    await expect(toolbar).toHaveCSS('height', '42px')
    await expect(header.getByText('This machine', { exact: true })).toBeHidden()
    await home.click()
    await expect(home).toHaveAttribute('aria-checked', 'true')
    await expect(root.getByText('workbench-example-01', { exact: true })).toBeVisible()
    await expect(root.getByText('20 results', { exact: true })).toHaveClass('sr-only')
    await expect(home).toHaveAccessibleName('Home 20')
    const firstSkill = root.getByRole('option', { name: /workbench-example-01/ })
    const rowActions = firstSkill.getByRole('button', { name: 'Actions for workbench-example-01' })
    await expect(rowActions).toBeHidden()
    await firstSkill.focus()
    await orcaPage.keyboard.press('Tab')
    await expect(rowActions).toBeFocused()
    const search = toolbar.getByRole('textbox', { name: 'Search skills' })
    const searchButton = toolbar.getByRole('button', { name: 'Search', exact: true })
    const closeSearch = toolbar.getByRole('button', { name: 'Close search' })
    if (layout.width === 560) {
      await expect(home).toBeInViewport({ ratio: 1 })
      await searchButton.click()
      await expect(home).toBeHidden()
      await expect(closeSearch).toBeVisible()
    }
    await search.fill('workbench-example-20')
    await expect(root.getByText('workbench-example-20', { exact: true })).toBeVisible()
    await expect(root.getByText('workbench-example-01', { exact: true })).toBeHidden()
    if (layout.width === 560) {
      await closeSearch.click()
      await expect(searchButton).toBeFocused()
      await expect(search).toBeHidden()
      await expect(home).toBeVisible()
      await searchButton.click()
      await expect(search).toHaveValue('workbench-example-20')
      await closeSearch.press('Enter')
      await expect(searchButton).toBeFocused()
    }
    if (layout.width === 560) {
      await searchButton.click()
      await search.fill('')
      await closeSearch.click()
    } else {
      await search.fill('')
    }
    await expect(root.getByText('workbench-example-01', { exact: true })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Filters' }).click()
    const allAgents = orcaPage.getByRole('menuitemradio', { name: 'All agents' })
    await expect(allAgents).toBeVisible()
    const agent = orcaPage.getByRole('menuitemradio', { name: /Shared.*\.agents/ })
    await agent.click()
    await expect(toolbar.getByRole('button', { name: 'Filters (1)' })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Filters (1)' }).click()
    await expect(agent).toHaveAttribute('aria-checked', 'true')
    if (layout.width === 560) {
      await orcaPage.screenshot({ path: info.outputPath('skills-agent-filter.png') })
    }
    await allAgents.click()
    await expect(toolbar.getByRole('button', { name: 'Filters', exact: true })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Filters', exact: true }).click()
    await orcaPage.getByRole('menuitem', { name: 'Clear filters' }).click()
    await expect(toolbar.getByRole('radio', { name: /^All/ })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    await header.getByRole('button', { name: 'More actions' }).click()
    await expect(orcaPage.getByRole('menuitem', { name: 'Delete skills…' })).toBeVisible()
  })
}

test('Sidebar destinations keep their Close button and page search with the rail off', async ({
  orcaPage
}) => {
  await orcaPage.setViewportSize({ width: 1280, height: 800 })
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(async () => {
    const state = window.__store!.getState()
    await state.updateSettings({ experimentalAppRail: false, showSkillsButton: true })
    state.setSidebarOpen(true)
  })
  const { header, toolbar } = bands(orcaPage)
  await orcaPage.getByRole('button', { name: 'Skills', exact: true }).click()
  const skillsSearch = toolbar.getByRole('textbox', { name: 'Search skills' })
  const closeSkills = header.getByRole('button', { name: 'Close skills' })
  await expect(skillsSearch).toBeVisible()
  const worktreeSidebar = orcaPage.getByRole('listbox', { name: 'Worktrees' })
  await worktreeSidebar.focus()
  await expect(worktreeSidebar).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(skillsSearch).toBeFocused()
  await worktreeSidebar.focus()
  await orcaPage.evaluate(() =>
    window.__store!.getState().setKeybindingOverride('page.search', ['Mod+Alt+Shift+J'])
  )
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(skillsSearch).not.toBeFocused()
  await closeSkills.focus()
  await orcaPage.keyboard.press('ControlOrMeta+Alt+Shift+J')
  await expect(skillsSearch).toBeFocused()
  await closeSkills.click()
  await expect(header.getByRole('heading', { name: 'Skills' })).toBeHidden()
})

test('The rail still respects an unsaved Settings draft', async ({ orcaPage }) => {
  await orcaPage.setViewportSize({ width: 1280, height: 800 })
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(async () => {
    const state = window.__store!.getState()
    await state.updateSettings({ experimentalAppRail: true, showSkillsButton: true })
    state.openSettingsTarget({ pane: 'git', repoId: null })
    state.openSettingsPage()
  })
  const commandTemplate = orcaPage.getByRole('textbox', { name: 'Command template' }).first()
  await expect(commandTemplate).toBeVisible()
  const original = await commandTemplate.inputValue()
  await commandTemplate.fill('Print the example label')
  await rail(orcaPage, 'skills').click()
  const confirmation = orcaPage.getByRole('dialog', { name: 'Discard unsaved AI settings?' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(commandTemplate).toHaveValue('Print the example label')
  await commandTemplate.fill(original)
  await rail(orcaPage, 'skills').click()
  await expect(bands(orcaPage).header.getByRole('heading', { name: 'Skills' })).toBeVisible()
})

test('The floating terminal and editor keep Find when Skills is open', async ({ orcaPage }) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() =>
    window.__store!.getState().updateSettings({
      floatingTerminalEnabled: true,
      floatingTerminalTriggerLocation: 'floating-button'
    })
  )
  const { toolbar } = await enter(orcaPage, 'skills', 'Skills', { width: 1280, theme: 'dark' })
  const launcher = orcaPage.getByRole('button', { name: 'Show floating workspace', exact: true })
  await launcher.focus()
  await expect(launcher).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).toBeFocused()
  await launcher.click()
  const panel = orcaPage.locator('[data-floating-terminal-panel]')
  const newTerminal = panel.getByRole('button', { name: /^New Terminal/ })
  await newTerminal.click()
  const terminal = panel.locator('.xterm').first()
  await terminal.click()
  await expect(panel.locator('.xterm-helper-textarea').first()).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).not.toBeFocused()

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setFloatingWorkspacePanelOpen(false)
    state.openSettingsTarget({ pane: 'shortcuts', repoId: null })
    state.openSettingsPage()
  })
  await orcaPage.getByRole('button', { name: 'Edit file in Orca', exact: true }).click()
  const editor = panel.locator('.monaco-editor').first()
  await expect(editor).toBeVisible()
  await rail(orcaPage, 'skills').click()
  await expect(toolbar).toBeVisible()
  await editor.locator('.view-lines').click()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(editor.locator('.find-widget')).toBeVisible()
  await expect(toolbar.getByRole('textbox')).not.toBeFocused()
})
