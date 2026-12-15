import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

const IMAGE = `<action-text-attachment content-type="image/png" url="http://example.com/pixel.png" filename="pixel.png" width="2" height="2" presentation="gallery"></action-text-attachment>`

test.describe("Clicking just below an attachment", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/attachments-enabled.html")
    await page.waitForSelector("lexxy-editor[connected]")
  })

  test("places the caret in the block below the attachment", async ({ page, editor }) => {
    await editor.setValue(`<p>Plain text</p>${IMAGE}<p>Below</p>`)
    await editor.flush()

    await clickJustBelow(page, editor.content.locator("figure.attachment"))
    await editor.send("Typed")

    await expect(editor.content.locator("p").last()).toContainText("Typed")
    await expect(editor.content.locator("p").first()).toHaveText("Plain text")
  })

  test("places the caret in the provisional paragraph when the attachment is last", async ({ page, editor }) => {
    await editor.setValue(`<p>Plain text</p>${IMAGE}`)
    await editor.flush()

    await clickJustBelow(page, editor.content.locator("figure.attachment"))
    await editor.send("Typed")

    await expect(editor.content.locator("p").last()).toHaveText("Typed")
    await expect(editor.content.locator("p").first()).toHaveText("Plain text")
  })
})

async function clickJustBelow(page, locator) {
  const box = await locator.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 5)
}
