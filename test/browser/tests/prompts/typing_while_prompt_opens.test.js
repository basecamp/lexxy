import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

const PROMPT_ITEMS = [ "Card One", "Card Two" ]

function promptItemsHtml(filter) {
  return PROMPT_ITEMS
    .filter((name) => name.toLowerCase().includes(filter.toLowerCase()))
    .map((name) => `
      <lexxy-prompt-item search="${name}" sgid="sgid-${name}">
        <template type="menu">${name}</template>
        <template type="editor"><span class="card-ref">${name}</span></template>
      </lexxy-prompt-item>`)
    .join("")
}

test.describe("Typing while the prompt opens", () => {
  test("filters by what was typed before the first results arrived", async ({ page, editor }) => {
    let requestCount = 0
    let releaseFirstFilter
    const firstFilterReleased = new Promise((resolve) => releaseFirstFilter = resolve)
    const firstFilterRequested = new Promise((resolve) => {
      page.route("**/prompt-items**", async (route) => {
        const filter = new URL(route.request().url()).searchParams.get("filter")
        requestCount++

        // The first request builds the popover; the second is its first filter.
        if (requestCount === 2) {
          resolve()
          await firstFilterReleased
        }

        await route.fulfill({ contentType: "text/html", body: promptItemsHtml(filter) })
      })
    })

    await page.goto("/prompt-hash-remote-filter.html")
    await page.waitForSelector("lexxy-editor[connected]")

    await editor.send("#")
    await firstFilterRequested
    await editor.send("Two")
    releaseFirstFilter()

    const items = page.locator(".lexxy-prompt-menu--visible .lexxy-prompt-menu__item")
    await expect(items).toHaveText([ "Card Two" ])

    await editor.content.press("Enter")
    await expect(editor.content.locator(".card-ref")).toHaveText("Card Two")
  })
})
