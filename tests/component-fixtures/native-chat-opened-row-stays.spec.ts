import { expect, test, type Locator, type Page } from '@playwright/test'

const TRANSCRIPT = '[data-native-chat-scroll]'

async function openTranscript(page: Page, state: 'settled' | 'live'): Promise<void> {
  await page.goto(
    `/fixtures.html?id=native-chat/viewport/NativeChatTranscriptReading:${state}&theme=dark`,
    { waitUntil: 'domcontentloaded' }
  )
  await expect(page.locator(TRANSCRIPT)).toBeVisible({ timeout: 30_000 })
  await expectAtEnd(page)
}

async function expectAtEnd(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator(TRANSCRIPT)
        .evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)
    )
    .toBeLessThanOrEqual(4)
}

/** Clicks a row while the chat follows its end, and expects that row where it was clicked. */
async function openInPlace(row: Locator): Promise<void> {
  const before = (await row.boundingBox())!
  await row.click()
  await expect(row).toHaveAttribute('aria-expanded', 'true')
  await expect(row).toBeInViewport()
  // Two frames: a pin to the new end lands after the row's own commit.
  await row.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  )
  expect(Math.abs((await row.boundingBox())!.y - before.y)).toBeLessThanOrEqual(1)
}

for (const kind of ['turn', 'tool line']) {
  test(`opening a ${kind} at the end keeps it in place, and closing it follows again`, async ({
    page
  }) => {
    test.setTimeout(90_000)
    await openTranscript(page, kind === 'turn' ? 'settled' : 'live')
    let row = page.locator('button[data-native-chat-turn-status="settled"]').last()
    if (kind === 'tool line') {
      // The running turn's last batch opens without leaving the end, so its line is what may move.
      await page.locator('button[data-native-chat-tool-run-state="live"]').click()
      row = page.getByRole('button', { name: 'cat step-3.txt', exact: false }).last()
      await expectAtEnd(page)
    }
    await openInPlace(row)
    await row.click()
    await page.getByRole('button', { name: 'Add replies' }).click()
    await expect(page.getByText('New reply 2.')).toBeInViewport()
    await expectAtEnd(page)
  })
}
