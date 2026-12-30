import { expect, test } from '@playwright/test'

for (const reading of [true, false]) {
  test(`a turn that ends ${reading ? 'under a reader stays open' : 'while following folds'}`, async ({
    page
  }) => {
    test.setTimeout(90_000)
    await page.goto(
      '/fixtures.html?id=native-chat/viewport/NativeChatTranscriptReading:live&theme=dark',
      { waitUntil: 'domcontentloaded' }
    )
    const step = page.getByText('Step 29.2.')
    await expect(step).toBeVisible({ timeout: 30_000 })
    if (reading) {
      await page.locator('button[data-native-chat-tool-run-state="settled"]').last().click()
    }
    const opened = page.locator('button[data-native-chat-tool-run-state][aria-expanded="true"]')
    await expect(opened).toHaveCount(reading ? 1 : 0)
    const before = await step.boundingBox()
    await page.getByRole('button', { name: 'Finish turn' }).click()
    await expect(page.locator('[data-native-chat-turn-status="active"]')).toHaveCount(0)
    await expect(page.getByText('Answer 29.')).toHaveCount(1)
    if (reading) {
      await expect(opened).toHaveCount(1)
      expect((await step.boundingBox())?.y).toBe(before?.y)
    } else {
      await expect(step).toHaveCount(0)
    }
  })
}
