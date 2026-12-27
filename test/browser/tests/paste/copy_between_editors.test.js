import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { assertEditorHtml } from "../../helpers/assertions.js"
import { mockActiveStorageUploads } from "../../helpers/active_storage_mock.js"

const IMAGE = '<action-text-attachment sgid="image-sgid" content-type="image/png" url="/image.png" filename="image.png" filesize="10" width="4" height="4" previewable="true" presentation="gallery"></action-text-attachment>'

const DOCUMENTS = {
  "formatted text": "<p>plain <strong>bold</strong> <em>italic</em> <s>struck</s> <u>underlined</u> <code>code</code></p>",
  "highlights": '<p>a <mark style="color: var(--highlight-1);">text color</mark> b <mark style="background-color: var(--highlight-bg-2);">background</mark> c <strong><mark style="color: var(--highlight-3);background-color: var(--highlight-bg-4);">both</mark></strong></p>',
  "colors outside the palette": '<p>a <mark style="color: rgb(200, 30, 30);">text color</mark> b <mark style="background-color: rgb(250, 240, 90);">background</mark></p>',
  "headings and quotes": "<h2>Title</h2><blockquote><p>quoted</p></blockquote><p>after</p>",
  "nested lists": "<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul><ol><li>first</li><li>second</li></ol><p>after</p>",
  "links": '<p>see <a href="https://37signals.com">the site</a> now</p>',
  "code blocks": '<p>before</p><pre data-language="ruby">def hello\n  puts "hi"\nend</pre><p>after</p>',
  "tables": "<p>before</p><table><tbody><tr><th>Name</th><th>Role</th></tr><tr><td>Ann</td><td>Design</td></tr></tbody></table><p>after</p>",
  "dividers": "<p>before</p><hr><p>after</p>",
  "attachments": `<p>before</p>${IMAGE}<p>after</p>`,
  "mentions": '<p>hi <action-text-attachment sgid="mention-sgid" content-type="application/vnd.actiontext.mention" content="&lt;span class=&quot;person&quot;&gt;Ann&lt;/span&gt;"></action-text-attachment> there</p>'
}

async function openEditor(page, editor) {
  await page.goto("/attachments.html")
  await editor.waitForConnected()
}

async function copyAll(editor, type = "copy") {
  await editor.focus()
  await editor.page.keyboard.press("ControlOrMeta+a")
  await editor.flush()

  return editor.content.evaluate(async (el, type) => {
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
    const copied = {}
    // Firefox empties the clipboard data of a synthetic event once it's dispatched.
    event.clipboardData.setData = (type, data) => { copied[type] = data }
    el.dispatchEvent(event)
    // Lexical fills the clipboard in an update of its own.
    await new Promise(requestAnimationFrame)
    return copied
  }, type)
}

async function paste(editor, copied) {
  await editor.focus()
  // HTML of its own, so a test can't pass on the HTML when the Lexical data is refused.
  await editor.paste("fallback", { html: "<p>fallback</p>", lexical: copied["application/x-lexical-editor"] })
}

test.describe("Copying between editors", () => {
  test.beforeEach(async ({ page, editor }) => {
    await page.route("**/image.png", (route) => route.fulfill({ path: "test/fixtures/files/example.png" }))
    await openEditor(page, editor)
  })

  for (const [ name, html ] of Object.entries(DOCUMENTS)) {
    test(`keeps ${name}`, async ({ page, editor }) => {
      await editor.setValue(html)
      await editor.flush()
      const original = await editor.value()

      const copied = await copyAll(editor)
      expect(copied["application/x-lexical-editor"]).toBeTruthy()

      await openEditor(page, editor)
      await paste(editor, copied)

      await assertEditorHtml(editor, original)
      expect(await editor.value()).toBe(original)
    })

    test(`moves ${name} with cut and paste`, async ({ editor }) => {
      await editor.setValue(html)
      await editor.flush()
      const original = await editor.value()

      const cut = await copyAll(editor, "cut")
      expect(await editor.value()).toBe("")
      await paste(editor, cut)

      await assertEditorHtml(editor, original)
    })
  }

  test("text typed straight after pasting a highlight matches it", async ({ page, editor }) => {
    await editor.setValue('<p><mark style="color: var(--highlight-1);">colored</mark></p>')
    const copied = await copyAll(editor)

    await openEditor(page, editor)
    await paste(editor, copied)
    await page.keyboard.type("!")
    await editor.flush()

    await expect(editor.content.locator("[style*='--highlight-1']")).toHaveText("colored!")
  })

  test("a background highlight doesn't pick up the page's text color", async ({ page, editor }) => {
    await editor.setValue('<p><mark style="background-color: var(--highlight-bg-2);">background</mark></p>')
    const original = await editor.value()
    const copied = await copyAll(editor)

    await openEditor(page, editor)
    // The page's color is one that the palette offers.
    await page.evaluate(() => { document.documentElement.style.color = document.body.style.color = "var(--highlight-1)" })
    await paste(editor, copied)

    await assertEditorHtml(editor, original)
  })

  test("text typed after a pasted highlight keeps the highlight", async ({ page, editor }) => {
    await editor.setValue(DOCUMENTS.highlights)
    const copied = await copyAll(editor)

    await openEditor(page, editor)
    await paste(editor, copied)
    await editor.placeCaretInside("text color", 4)
    await page.keyboard.type("!")
    await editor.flush()

    await expect(editor.content.locator("[style*='--highlight-1']")).toHaveText("text! color")
  })

  test("a copied attachment whose preview is still processing stays a file icon until reloaded", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page, { includePreviewStatusUrl: true })
    const figures = editor.content.locator("figure.attachment[data-content-type='application/pdf']")

    await editor.uploadFile("test/fixtures/files/dummy.pdf", { via: "file" })
    await expect(figures.locator("progress")).toHaveCount(0)
    await expect.poll(async () => (await editor.value()).includes("sgid")).toBe(true)
    const copied = await copyAll(editor)
    expect(copied["application/x-lexical-editor"]).toContain("previewStatusUrl")

    await openEditor(page, editor)
    calls.previewStatusRequests.length = 0
    await paste(editor, copied)

    await expect(figures.locator(".attachment__icon")).toBeVisible()
    // The first status check would come after three seconds.
    await page.waitForTimeout(4_000)
    await expect(figures.locator("img")).toHaveCount(0)
    expect(calls.previewStatusRequests).toHaveLength(0)

    const saved = await editor.value()
    await openEditor(page, editor)
    await editor.setValue(saved)
    await expect(figures.locator(".attachment__container img")).toBeVisible()
  })
})
