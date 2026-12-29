import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { compose } from "../../helpers/composition.js"

const FILE = attachment("notes.zip", "application/zip")
const IMAGE = attachment("one.png", "image/png", 'width="100" height="100"')
const GALLERY = `<div class="attachment-gallery attachment-gallery--2">${IMAGE}${attachment("two.png", "image/png", 'width="100" height="100"')}</div>`
const TABLE = "<table><tbody><tr><td>cell</td></tr></tbody></table>"
const QUOTE = "<blockquote><p>quoted</p></blockquote>"
const EMPTY_LINE = "<p><br></p>"

const PLACES = {
  "before a file": { html: FILE },
  "after a file": { html: FILE, index: -1 },
  "between two files": { html: `${FILE}${attachment("report.pdf", "application/pdf")}`, index: 1 },
  "between a file and a quote": { html: `${FILE}${QUOTE}`, index: 1 },
  "before an image": { html: IMAGE },
  "after an image": { html: IMAGE, index: -1 },
  "between a gallery and a file": { html: `${GALLERY}${FILE}` },
  "before a divider": { html: "<hr>" },
  "after a divider": { html: "<hr>", index: -1 },
  "before a table": { html: TABLE },
  "after a table": { html: TABLE, index: -1 },
}

test.describe("Composing where the caret has no paragraph of its own", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/attachments.html")
    await page.waitForSelector("lexxy-editor[connected]")
  })

  test("saves a sentence that starts with an accented letter, reached from a file with the arrow", async ({ editor }) => {
    await editor.setValue(FILE)
    await moveCaretPastFile(editor)

    await compose(editor, [ "´", "É" ])
    await editor.content.pressSequentially("l viene")

    await assertSavedBeside(editor, "<p>Él viene</p>")
  })

  for (const [ place, { html, index = 0 } ] of Object.entries(PLACES)) {
    test(`saves a word composed ${place}`, async ({ editor }) => {
      await editor.setValue(html)
      await placeCaretInSpacer(editor, index)

      await compose(editor, [ "´", "é" ])

      await assertSavedBeside(editor, "<p>é</p>")
    })
  }

  test("saves a word composed in several steps, syllable by syllable", async ({ editor }) => {
    await editor.setValue(FILE)
    await placeCaretInSpacer(editor, -1)

    await compose(editor, [ "ㅎ", "하", "한" ])
    await compose(editor, [ "ㄱ", "그", "글" ])

    await assertSavedBeside(editor, "<p>한글</p>")
  })

  test("saves nothing of a cancelled composition", async ({ editor }) => {
    await editor.setValue(FILE)
    const before = await editor.value()
    await placeCaretInSpacer(editor, -1)

    await compose(editor, [ "s", "す" ], { cancel: true })

    expect((await editor.value()).replace(EMPTY_LINE, "")).toBe(before)

    await editor.content.pressSequentially("a")
    await assertSavedBeside(editor, "<p>a</p>")
  })

  test("undoes and redoes a composed word", async ({ editor }) => {
    await editor.setValue(FILE)
    const before = await editor.value()
    await moveCaretPastFile(editor)
    await compose(editor, [ "´", "é" ])

    await editor.content.press("ControlOrMeta+z")
    await expect(editor.content).not.toContainText("é")
    expect((await editor.value()).replace(EMPTY_LINE, "")).toBe(before)

    await editor.content.press("ControlOrMeta+Shift+z")
    await assertSavedBeside(editor, "<p>é</p>")
  })

  test("still saves a plain letter, and undoes it", async ({ editor }) => {
    await editor.setValue(FILE)
    const before = await editor.value()
    await moveCaretPastFile(editor)

    await editor.content.pressSequentially("a")
    await assertSavedBeside(editor, "<p>a</p>")

    await editor.content.press("ControlOrMeta+z")
    await expect.poll(async () => (await editor.value()).replace(EMPTY_LINE, "")).toBe(before)
  })

  test("composes in an ordinary paragraph as before", async ({ editor }) => {
    await editor.setValue("<p>caf</p>")
    await editor.placeCaretInside("caf", 3)

    await compose(editor, [ "´", "é" ])
    await editor.content.pressSequentially("s")

    expect(await editor.value()).toBe("<p>cafés</p>")
  })
})

function attachment(filename, contentType, attributes = "") {
  return `<action-text-attachment content-type="${contentType}" url="http://example.com/${filename}" filename="${filename}" ${attributes}></action-text-attachment>`
}

async function moveCaretPastFile(editor) {
  await editor.content.locator("figure.attachment").click()
  await editor.content.press("ArrowRight")
}

async function placeCaretInSpacer(editor, index) {
  await editor.focus()
  await editor.locator.evaluate((element, index) => {
    return new Promise((resolve) => {
      element.editor.update(() => {
        const nodes = Array.from(element.editor._pendingEditorState._nodeMap.values())
        const spacers = nodes.filter((node) => node.isAttached() && node.getType() === "provisional_paragraph")
        spacers.sort((a, b) => a.getIndexWithinParent() - b.getIndexWithinParent()).at(index).selectStart()
      }, { onUpdate: resolve })
    })
  }, index)
  await editor.flush()
}

async function assertSavedBeside(editor, paragraph) {
  await expect.poll(async () => textBlocks(await editor.value())).toEqual([ paragraph ])
}

function textBlocks(html) {
  return html.replace(/<blockquote>.*?<\/blockquote>|<table>.*?<\/table>/gs, "").match(/<p>.*?<\/p>/gs)
}
