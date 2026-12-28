import { readFileSync } from "node:fs"
import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { assertEditorBlocks } from "../../helpers/assertions.js"
import { mockActiveStorageUploads } from "../../helpers/active_storage_mock.js"

const IMAGE = (name) => `<action-text-attachment content-type="image/png" url="http://example.com/${name}.png" filename="${name}.png" width="100" height="100"></action-text-attachment>`
const FILE = '<action-text-attachment content-type="application/zip" url="http://example.com/notes.zip" filename="notes.zip"></action-text-attachment>'
const EMPTY_PARAGRAPH = "<p><br></p>"

const EXAMPLE_PNG = readFileSync("test/fixtures/files/example.png").toString("base64")

test.describe("Backspace on an empty line after an image", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/attachments.html")
    await page.waitForSelector("lexxy-editor[connected]")
  })

  test("selects a pasted image, then removes it", async ({ page, editor }) => {
    await mockActiveStorageUploads(page)
    await editor.paste("", { files: [ { base64: EXAMPLE_PNG, name: "canoe.png", type: "image/png" } ] })
    await expect(editor.content.locator("figure.attachment progress")).toHaveCount(0)
    await expect(editor.content.locator("figure.attachment")).toHaveCount(1)

    await editor.send("Backspace")
    await assertSelected(editor, "figure.attachment")

    await editor.send("Backspace")
    await expect(editor.content.locator("figure.attachment")).toHaveCount(0)
  })

  test("selects the image under text, then removes it and undo brings it back", async ({ editor }) => {
    await editor.setValue(`<p>above</p>${IMAGE("one")}${EMPTY_PARAGRAPH}`)
    await placeCaretInEmptyParagraph(editor)

    await editor.send("Backspace")
    await assertSelected(editor, "figure.attachment")

    await editor.send("Backspace")
    await expect(editor.content.locator("figure.attachment")).toHaveCount(0)
    await expect(editor.content).toContainText("above")

    await editor.content.press("ControlOrMeta+z")
    await expect(editor.content.locator("figure.attachment")).toHaveCount(1)
  })

  test("selects the image when there is text below the empty line", async ({ editor }) => {
    await editor.setValue(`${IMAGE("one")}${EMPTY_PARAGRAPH}<p>below</p>`)
    await placeCaretInEmptyParagraph(editor)

    await editor.send("Backspace")

    await assertSelected(editor, "figure.attachment")
    await expect(editor.content).toContainText("below")
  })

  test("selects the image when a file follows the empty line", async ({ editor }) => {
    await editor.setValue(`${IMAGE("one")}${EMPTY_PARAGRAPH}${FILE}`)
    await placeCaretInEmptyParagraph(editor)

    await editor.send("Backspace")

    await assertSelected(editor, "figure.attachment--preview")
    await expect(editor.content.locator("figure.attachment")).toHaveCount(2)
  })

  test("still joins the images around an empty line into a gallery", async ({ editor }) => {
    await editor.setValue(`${IMAGE("one")}${EMPTY_PARAGRAPH}${IMAGE("two")}`)
    await placeCaretInEmptyParagraph(editor)

    await editor.send("Backspace")

    await assertEditorBlocks(editor, [ "div" ])
    await expect(editor.content.locator(".attachment-gallery figure.attachment")).toHaveCount(2)
  })
})

async function placeCaretInEmptyParagraph(editor) {
  await editor.flush()
  await editor.content.locator("figure.attachment + p:not(.provisional-paragraph)").click()
  await editor.flush()
}

async function assertSelected(editor, selector) {
  await editor.flush()
  await expect(editor.content.locator(`${selector}.node--selected`)).toHaveCount(1)
}
