import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

test.describe("Line separators", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/")
    await page.waitForSelector("lexxy-editor[connected]")
  })

  // Android's Gboard clipboard strip commits a pasted text as typed text (a beforeinput insertText),
  // so every newline arrives inside a single text node.
  test("keeps text with far more than 100 line breaks", async ({ page, editor }) => {
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))

    const lines = Array.from({ length: 150 }, (_, index) => `line ${index}`)
    await editor.focus()
    await commitText(editor, lines.join("\n"))
    await editor.flush()

    expect(errors).toEqual([])
    expect(await editor.value()).toBe(`<p>${lines.join("<br>")}</p>`)
  })

  test("converts every kind of separator into a line break", async ({ editor }) => {
    await editor.focus()
    await commitText(editor, "a\r\nb\u2028c\n\nd\u2029e")
    await editor.flush()

    expect(await editor.value()).toBe("<p>a<br>b<br>c<br><br>d<br>e</p>")
  })
})

async function commitText(editor, text) {
  await editor.locator.evaluate((element, data) => {
    const target = element.querySelector("[contenteditable]")
    target.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true }))
  }, text)
}
