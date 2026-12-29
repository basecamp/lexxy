import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

// Any page can put application/x-lexical-editor on the clipboard or on a drag, so the
// nodes it describes deserve no more trust than pasted HTML.

const OVERLAY_STYLE = "position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:2147483647;background-image:url(/overlay.png)"
const STATUS_PATH = "/attacker-chosen-path"

const textNode = (text, style = "") => ({ type: "text", version: 1, text, style, format: 0, mode: "normal", detail: 0 })
const paragraph = (...children) => ({ type: "paragraph", version: 1, format: "", indent: 0, direction: null, children })
const attachment = (attributes) => ({ type: "action_text_attachment", version: 1, sgid: "crafted-sgid", src: "/file", ...attributes })
const root = (...children) => ({ type: "root", version: 1, format: "", indent: 0, direction: null, children })
const upload = (attributes) => ({ type: "action_text_attachment_upload", version: 1, contentType: "image/png", fileName: "ghost.png", progress: 1, ...attributes })
const table = (...cells) => ({ type: "table", version: 1, children: [ { type: "tablerow", version: 1, children: cells } ] })
const cell = (attributes) => ({ type: "tablecell", version: 1, headerState: 0, children: [ paragraph(textNode("cell")) ], ...attributes })
const payload = (...nodes) => JSON.stringify({ namespace: "Lexxy", nodes })

const ingresses = {
  paste: (editor, lexical) => editor.paste("fallback", { html: "<p>fallback</p>", lexical }),
  drop: (editor, lexical) => dropFromForeignPage(editor, lexical),
}

async function dropFromForeignPage(editor, lexical) {
  await editor.content.evaluate((root, lexical) => {
    const target = root.querySelector("p")
    const { left, top, height } = target.getBoundingClientRect()
    const dataTransfer = new DataTransfer()
    dataTransfer.setData("text/plain", "fallback")
    dataTransfer.setData("application/x-lexical-editor", lexical)
    dataTransfer.setData("application/x-lexical-drag", JSON.stringify({ editorKey: "foreign" }))
    target.dispatchEvent(new DragEvent("drop", {
      bubbles: true, cancelable: true, dataTransfer, clientX: left + 5, clientY: top + height / 2
    }))
  }, lexical)
  await editor.flush()
}

const editorState = (editor) => editor.locator.evaluate((el) => JSON.stringify(el.editor.getEditorState()))

// Lexical reads a root as the live document, so none of this may reach the editor.
const HOSTILE_CONTENT = [
  paragraph(textNode("evil", OVERLAY_STYLE)),
  attachment({ contentType: "image/png", fileName: "a.png", pendingPreview: true, previewStatusUrl: STATUS_PATH }),
  attachment({ contentType: "application/pdf", fileName: "forbidden.pdf" }),
  upload()
]

const ROOT_PAYLOADS = {
  "on its own": payload(root(...HOSTILE_CONTENT)),
  "before data that fails to parse": payload(root(...HOSTILE_CONTENT), { type: "table", version: 1, children: [ null ] }),
  "inside a paragraph": payload(paragraph(root(...HOSTILE_CONTENT))),
  "inside a slot": payload({ ...paragraph(textNode("host")), $slots: { root: root(...HOSTILE_CONTENT) } })
}

for (const [ ingress, insert ] of Object.entries(ingresses)) {
  test.describe(`Lexical clipboard JSON by ${ingress}`, () => {
    test.beforeEach(async ({ page, editor }) => {
      await page.goto("/attachments-permitted-image-png.html")
      await editor.waitForConnected()
      await editor.setValue("<p>hello</p>")
      await editor.focus()
    })

    test("control: genuine text is inserted from the JSON, keeping its highlight", async ({ editor }) => {
      await insert(editor, payload(paragraph(textNode("from-json", "color: var(--highlight-1);"))))

      await expect(editor.content).toContainText("from-json")
      await expect(editor.content).not.toContainText("fallback")
      expect(await editor.content.locator("[style*='--highlight-1']").count()).toBe(1)
    })

    test("control: a permitted attachment is inserted and a forbidden type is not", async ({ editor }) => {
      await insert(editor, payload(
        attachment({ contentType: "image/png", fileName: "allowed.png" }),
        attachment({ contentType: "application/pdf", fileName: "forbidden.pdf" }),
      ))

      await expect(editor.content.locator("figure.attachment")).toHaveCount(1)
      expect(await editor.value()).not.toContain("application/pdf")
    })

    test("never fetches a status URL named by the payload", async ({ page, editor }) => {
      const requests = []
      await page.context().addCookies([ { name: "session", value: "victim", url: page.url() } ])
      await page.route(`**${STATUS_PATH}*`, async (route) => {
        requests.push({ method: route.request().method(), cookie: (await route.request().allHeaders()).cookie })
        await route.fulfill({ status: 200, body: "" })
      })

      await insert(editor, payload(attachment({
        contentType: "image/png", fileName: "a.png", pendingPreview: true, previewStatusUrl: `${STATUS_PATH}?x=1`
      })))
      await expect(editor.content.locator("figure.attachment")).toHaveCount(1)
      await page.waitForTimeout(8_000)

      expect(requests).toEqual([])
      // Hosts that share the document check that this is text.
      expect(await editorState(editor)).toContain('"previewStatusUrl":""')
    })

    test("keeps only highlight styles on text", async ({ editor }) => {
      await insert(editor, payload(paragraph(textNode("overlay", OVERLAY_STYLE))))
      await expect(editor.content).toContainText("overlay")

      const span = editor.content.locator("span", { hasText: "overlay" })
      expect(await span.evaluate((el) => {
        const { position, backgroundImage } = getComputedStyle(el)
        const { width, height } = el.getBoundingClientRect()
        return { position, backgroundImage, coversPage: width >= innerWidth && height >= innerHeight }
      })).toEqual({ position: "static", backgroundImage: "none", coversPage: false })
    })

    test("keeps only highlight styles on text typed into a pasted block", async ({ page, editor }) => {
      await insert(editor, payload({ ...paragraph(), textStyle: OVERLAY_STYLE }, paragraph(textNode("marker"))))
      await expect(editor.content).toContainText("marker")
      expect(await editorState(editor)).not.toContain("position")

      await editor.placeCaretInside("marker", 0)
      await page.keyboard.press("ArrowUp")
      await page.keyboard.type("typed")
      await editor.flush()

      await expect(editor.content.locator("p", { hasText: /^typed$/ })).toHaveCount(1)
      expect(await editor.innerHTML()).not.toContain("position")
    })

    test("applies the same rules to nodes nested in slots", async ({ editor }) => {
      // Between two paragraphs, so the host isn't merged into the text around it.
      await insert(editor, payload(paragraph(textNode("before")), {
        ...paragraph(textNode("marker")),
        $slots: {
          text: paragraph(textNode("slotted", OVERLAY_STYLE)),
          forbidden: attachment({ contentType: "application/pdf", fileName: "forbidden.pdf" }),
          upload: upload()
        }
      }, paragraph(textNode("after"))))
      await expect(editor.content).toContainText("marker")

      const state = await editorState(editor)
      expect(state).toContain("slotted")
      expect(state).not.toContain("position")
      expect(state).not.toContain("forbidden.pdf")
      expect(state).not.toContain("ghost.png")
      await expect(editor.content.locator("figure.attachment")).toHaveCount(0)
      expect(await editor.locator.evaluate((el) => el.checkValidity())).toBe(true)
    })

    test("doesn't let an upload with no real file block the form", async ({ editor }) => {
      await insert(editor, payload(
        paragraph(textNode("marker")), upload(), upload({ file: { name: "ghost.png", type: "image/png" } })
      ))
      await expect(editor.content).toContainText("marker")

      expect(await editor.locator.evaluate((el) => ({
        valid: el.checkValidity(), message: el.internals.validationMessage, bars: el.querySelectorAll("progress").length
      }))).toEqual({ valid: true, message: "", bars: 0 })
    })

    for (const [ position, lexical ] of Object.entries(ROOT_PAYLOADS)) {
      test(`doesn't let a root ${position} write to the document`, async ({ page, editor }) => {
        const requests = []
        await page.route(`**${STATUS_PATH}`, (route) => {
          requests.push(route.request().url())
          return route.fulfill({ status: 200, body: "" })
        })

        await insert(editor, lexical)
        await expect(editor.content).toContainText("fallback")
        await expect(editor.content).toContainText("hello")
        // The first status check would come after three seconds.
        await page.waitForTimeout(3_500)

        expect(await editorState(editor)).not.toMatch(/evil|position|forbidden\.pdf|ghost\.png/)
        expect(await editor.locator.evaluate((el) => el.checkValidity())).toBe(true)
        expect(requests).toEqual([])
      })
    }

    test("limits how far a table cell can span", async ({ editor }) => {
      await insert(editor, payload(table(cell({ colSpan: 5_000, rowSpan: 1_001 }), cell({ rowSpan: 70_000 }))))
      await expect(editor.content).toContainText("cell")

      const state = await editorState(editor)
      expect(state).toContain('"colSpan":1000,')
      expect(state).toContain('"rowSpan":1001')
      expect(state).toContain('"rowSpan":65534')
      expect(state).not.toMatch(/:(5000|70000)\b/)
    })

    test("ignores attachment details that copying doesn't write", async ({ page, editor }) => {
      const requests = []
      page.on("request", (request) => requests.push(new URL(request.url()).pathname))
      await insert(editor, payload(paragraph(textNode("marker")), attachment({
        contentType: "image/png", fileName: "a.png", previewSrc: "/attacker-preview.png", uploadError: true
      })))

      await expect(editor.content.locator("figure.attachment")).toHaveCount(1)
      await expect(editor.content.locator("figure.attachment--error")).toHaveCount(0)
      expect(requests).toContain("/file")
      expect(requests).not.toContain("/attacker-preview.png")
    })

    test("still works after an attachment whose details have the wrong type", async ({ page, editor }) => {
      await insert(editor, payload(paragraph(textNode("marker")), attachment({
        contentType: "image/png", fileName: 5, altText: {}, caption: [ "caption" ], width: {}, fileSize: []
      })))
      await expect(editor.content.locator("figure.attachment")).toHaveCount(1)

      await editor.placeCaretInside("marker", 0)
      await page.keyboard.type("typed ")
      await editor.flush()
      expect(await editor.value()).toContain("typed marker")
    })

    test("reports data that Lexical fails to build, and still saves what is typed next", async ({ page, editor }) => {
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))

      await insert(editor, payload(table(textNode("not a cell"))))
      await editor.placeCaretInside("hello", 0)
      await page.keyboard.type("typed ")
      await editor.flush()

      expect(await editor.value()).toContain("typed hello")
      expect(errors).toContainEqual(expect.stringContaining("TableRowNode"))
    })

    test("falls back for the node type Lexical keeps to itself", async ({ page, editor }) => {
      await insert(editor, payload(paragraph({ type: "artificial", version: 1, children: [ textNode("evil") ] })))
      await expect(editor.content).toContainText("fallback")
      await expect(editor.content).not.toContainText("evil")

      await editor.placeCaretInside("fallback", 0)
      await page.keyboard.type("typed ")
      await editor.flush()
      expect(await editor.value()).toContain("typed fallback")
    })
  })
}

for (const [ name, node ] of Object.entries({
  "an upload with no file": upload(),
  "a forbidden attachment": attachment({ contentType: "application/pdf", fileName: "forbidden.pdf" }),
  "a gallery of forbidden attachments": {
    type: "image_gallery", version: 1, children: [ "a.jpg", "b.jpg" ].map((fileName) => attachment({ contentType: "image/jpeg", fileName }))
  }
})) {
  test(`pasting only ${name} leaves a selected attachment alone`, async ({ page, editor }) => {
    await page.route("**/file", (route) => route.fulfill({ path: "test/fixtures/files/example.png", contentType: "image/png" }))
    await page.goto("/attachments-permitted-image-png.html")
    await editor.waitForConnected()
    await editor.setValue('<p>before</p><action-text-attachment sgid="keep" content-type="image/png" url="/file" filename="keep.png"></action-text-attachment><p>after</p>')
    await editor.content.locator("figure.attachment img").click()
    await editor.flush()
    expect(await editor.locator.evaluate((el) => el.editor.read(() => el.editor.getEditorState()._selection?._nodes?.size))).toBe(1)

    await editor.paste("", { lexical: payload(node) })
    await editor.flush()

    expect(await editor.value()).toContain('sgid="keep"')
  })
}

test("control: the same overlay style pasted as HTML is dropped", async ({ page, editor }) => {
  await page.goto("/attachments-permitted-image-png.html")
  await editor.waitForConnected()
  await editor.focus()
  await editor.paste("overlay", { html: `<p><span style="${OVERLAY_STYLE}">overlay</span></p>` })

  await expect(editor.content).toContainText("overlay")
  expect(await editor.innerHTML()).not.toContain("position")
})
