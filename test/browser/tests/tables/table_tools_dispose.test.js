import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { startMonitoringConsole } from "../../helpers/assertions.js"

test.describe("Table tools during dispose", () => {
  test("does not report errors when the editor is removed while a hover update is pending", async ({ page, editor }) => {
    startMonitoringConsole(page)
    await page.goto("/")
    await page.waitForSelector("lexxy-editor[connected]")
    await page.waitForSelector("lexxy-toolbar[connected]")
    await editor.clickToolbarButton("insertTable")
    await editor.content.locator("table th").first().click()
    await expect(editor.locator.locator("lexxy-table-tools")).toBeAttached()

    await editor.locator.evaluate((editorElement) => {
      window.__unhandledRejections = []
      window.addEventListener("unhandledrejection", (event) => {
        window.__unhandledRejections.push(String(event.reason))
      })

      const tableTools = editorElement.querySelector("lexxy-table-tools")
      tableTools.dispatchEvent(new FocusEvent("focusout"))
      editorElement.remove()
    })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

    expect(await page.evaluate(() => window.__unhandledRejections)).toEqual([])
    expect(page).toHaveNoErrors()
  })
})
