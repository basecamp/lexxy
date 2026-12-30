import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

test.describe("Escape from the main toolbar", () => {
  test("Escape closes the overflow menu before its enclosing dialog", async ({ page, editor }) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto("/editor-in-dialog.html")
    await page.evaluate(() => document.querySelector("dialog").showModal())
    await page.waitForSelector("lexxy-toolbar[connected][overflowing]")
    await editor.content.click()
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("End")

    const dialog = page.getByRole("dialog", { name: "Edit" })
    const trigger = dialog.getByRole("button", { name: "More options" })
    const menu = dialog.getByRole("menu", { name: "More options" })
    await expect(trigger).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(menu.getByRole("menuitem").first()).toBeFocused()

    await page.keyboard.press("Escape")
    await expect(dialog).toBeVisible()
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()

    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  })

  for (const name of [ "bold", "format", "highlight", "link" ]) {
    test(`Escape keeps focus on ${name} when no dropdown is open`, async ({ page, editor }) => {
      await page.goto("/")
      await page.waitForSelector("lexxy-toolbar[connected]")
      await editor.setValue("<p>Hello everyone</p>")
      await editor.content.click()
      await editor.flush()
      await page.keyboard.press("Shift+Tab")

      const button = page.locator(`lexxy-toolbar button[name='${name}']`)
      for (let step = 0; step < 20 && !(await button.evaluate(element => element === document.activeElement)); step++) {
        await page.keyboard.press("ArrowRight")
      }
      await expect(button).toBeFocused()

      await page.keyboard.press("Escape")
      await expect(button).toBeFocused()
    })
  }
})
