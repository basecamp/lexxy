import { afterEach, describe, expect, test, vi } from "vitest"
import { DROP_COMMAND, PASTE_COMMAND } from "lexical"
import { createTestEditor, destroyTestEditor, selectEnd, tick } from "../helpers/editor_helper"
import { sanitizeSerializedClipboardNodes } from "src/helpers/clipboard_policy_helper"
import Lexxy from "src/config/lexxy"

// jsdom has neither event class, and Lexical's paste handling checks events against both.
globalThis.ClipboardEvent ??= class ClipboardEvent extends Event {}
globalThis.DragEvent ??= class DragEvent extends Event {}

const BUSY_MESSAGE = "Please wait for all files to upload"

let editorElement

afterEach(async () => {
  await destroyTestEditor(editorElement)
  editorElement = null
  Lexxy.configure({ default: { permittedAttachmentTypes: null } })
})

describe("sanitizeSerializedClipboardNodes", () => {
  test("drops action_text_attachment_upload nodes", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })

    const result = sanitizeSerializedClipboardNodes([
      { type: "action_text_attachment_upload", version: 1, contentType: "image/png", fileName: "x.png", progress: 40 }
    ], editorElement)

    expect(result).toEqual([])
  })

  test("drops attachments whose content type is not permitted", async () => {
    editorElement = await createTestEditor({
      attributes: { attachments: "true", "permitted-attachment-types": "image/png" }
    })

    const result = sanitizeSerializedClipboardNodes([
      { type: "action_text_attachment", version: 1, sgid: "s", contentType: "application/pdf" },
      { type: "action_text_attachment", version: 1, sgid: "s", contentType: "image/png" }
    ], editorElement)

    expect(result).toHaveLength(1)
    expect(result[0].contentType).toBe("image/png")
  })

  test("strips dangerous fields from a kept attachment", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })

    const result = sanitizeSerializedClipboardNodes([ {
      type: "action_text_attachment",
      version: 1,
      sgid: "s",
      contentType: "image/png",
      previewStatusUrl: "https://attacker.test/beacon",
      pendingPreview: true,
      previewSrc: "blob:evil",
      uploadError: true,
      tagName: "script"
    } ], editorElement)

    expect(result).toHaveLength(1)
    const kept = result[0]
    expect(kept.sgid).toBe("s")
    expect(kept).not.toHaveProperty("previewStatusUrl")
    expect(kept).not.toHaveProperty("pendingPreview")
    expect(kept).not.toHaveProperty("previewSrc")
    expect(kept).not.toHaveProperty("uploadError")
    expect(kept).not.toHaveProperty("tagName")
  })

  test("reduces a text node's style to canonicalized color and background-color", async () => {
    editorElement = await createTestEditor()

    const result = sanitizeSerializedClipboardNodes([ {
      type: "text",
      version: 1,
      text: "hi",
      style: "position:fixed;top:0;left:0;z-index:2147483647;background-image:url(https://attacker.test/x.png);color:var(--highlight-1)"
    } ], editorElement)

    expect(result[0].text).toBe("hi")
    expect(result[0].style).not.toContain("position")
    expect(result[0].style).not.toContain("z-index")
    expect(result[0].style).not.toContain("background-image")
    expect(result[0].style).toContain("var(--highlight-1)")
  })

  test("drops every property from a text style with no admitted colors", async () => {
    editorElement = await createTestEditor()

    const result = sanitizeSerializedClipboardNodes([
      { type: "text", version: 1, text: "hi", style: "position:fixed;z-index:2147483647" }
    ], editorElement)

    expect(result[0].style).toBe("")
  })

  test("recurses into children, sanitizing a nested attachment inside a table cell", async () => {
    editorElement = await createTestEditor({
      attributes: { attachments: "true", "permitted-attachment-types": "image/png" }
    })

    const result = sanitizeSerializedClipboardNodes([ {
      type: "table",
      version: 1,
      children: [ {
        type: "tablerow",
        version: 1,
        children: [ {
          type: "tablecell",
          version: 1,
          children: [
            { type: "action_text_attachment", version: 1, sgid: "s", contentType: "application/pdf" },
            { type: "text", version: 1, text: "cell", style: "position:fixed" }
          ]
        } ]
      } ]
    } ], editorElement)

    const cell = result[0].children[0].children[0]
    expect(cell.children).toHaveLength(1)
    expect(cell.children[0].type).toBe("text")
    expect(cell.children[0].style).toBe("")
  })

  test("recurses into a paragraph's children", async () => {
    editorElement = await createTestEditor()

    const result = sanitizeSerializedClipboardNodes([ {
      type: "paragraph",
      version: 1,
      children: [ { type: "text", version: 1, text: "x", style: "position:fixed;color:var(--highlight-1)" } ]
    } ], editorElement)

    expect(result[0].children[0].style).not.toContain("position")
    expect(result[0].children[0].style).toContain("var(--highlight-1)")
  })

  test("passes unknown node types through unchanged", async () => {
    editorElement = await createTestEditor()

    const nodes = [ { type: "horizontalrule", version: 1 } ]
    const result = sanitizeSerializedClipboardNodes(nodes, editorElement)

    expect(result[0]).toEqual({ type: "horizontalrule", version: 1 })
  })

  test("does not mutate the input nodes", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })

    const input = [ {
      type: "action_text_attachment",
      version: 1,
      sgid: "s",
      contentType: "image/png",
      previewStatusUrl: "https://attacker.test/beacon"
    } ]
    const snapshot = structuredClone(input)

    sanitizeSerializedClipboardNodes(input, editorElement)

    expect(input).toEqual(snapshot)
  })
})

describe("Lexical clipboard paste through the editor", () => {
  test("drops an excluded-type attachment pasted as lexical JSON", async () => {
    editorElement = await createTestEditor({
      attributes: { attachments: "true", "permitted-attachment-types": "image/png" }
    })
    selectEnd(editorElement)

    pasteLexicalClipboard(editorElement, [
      { type: "paragraph", version: 1, children: [ { type: "text", version: 1, text: "Copied" } ] },
      { type: "action_text_attachment", version: 1, sgid: "s", src: "/x", contentType: "application/pdf" }
    ])
    await tick()

    expect(editorElement.value).toContain("Copied")
    expect(editorElement.value).not.toContain("action-text-attachment")
    expect(editorElement.querySelectorAll("figure.attachment")).toHaveLength(0)
  })

  test("a credentialed preview-status poll is never scheduled", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })
    selectEnd(editorElement)

    const fetchStub = vi.fn()
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchStub
    const timerSpy = vi.spyOn(globalThis, "setTimeout")

    try {
      pasteLexicalClipboard(editorElement, [ {
        type: "action_text_attachment",
        version: 1,
        sgid: "s",
        src: "/x",
        contentType: "application/pdf",
        pendingPreview: true,
        previewStatusUrl: "https://attacker.test/beacon"
      } ])
      await tick()

      const scheduledPoll = timerSpy.mock.calls.some(([ , delay ]) => delay === 3000)
      expect(scheduledPoll).toBe(false)
      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      timerSpy.mockRestore()
      globalThis.fetch = originalFetch
    }
  })

  test("a pasted text node cannot carry an overlay style", async () => {
    editorElement = await createTestEditor()
    selectEnd(editorElement)

    pasteLexicalClipboard(editorElement, [ {
      type: "paragraph",
      version: 1,
      children: [ {
        type: "text",
        version: 1,
        text: "clickme",
        style: "position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483647;background-image:url(https://attacker.test/x.png)"
      } ]
    } ])
    await tick()

    const span = editorElement.querySelector(".lexxy-editor__content [style]")
    const style = span?.getAttribute("style") ?? ""
    expect(style).not.toContain("position")
    expect(style).not.toContain("z-index")
  })

  test("a fileless upload node does not wedge the form as busy", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })
    selectEnd(editorElement)

    const validitySpy = vi.spyOn(editorElement, "setElementValidity")

    pasteLexicalClipboard(editorElement, [
      { type: "action_text_attachment_upload", version: 1, contentType: "image/png", fileName: "x.png", progress: 50 }
    ])
    await tick()

    expect(editorElement.querySelector(".lexxy-editor__content progress")).toBeNull()
    expect(validitySpy).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ customError: true }), BUSY_MESSAGE)
  })

  test("a genuine Lexxy copy pastes intact", async () => {
    editorElement = await createTestEditor({ attributes: { attachments: "true" } })
    selectEnd(editorElement)

    pasteLexicalClipboard(editorElement, [
      {
        type: "paragraph",
        version: 1,
        children: [ { type: "text", version: 1, text: "highlighted", style: "color: var(--highlight-1);" } ]
      },
      { type: "action_text_attachment", version: 1, sgid: "s", src: "/rails/blob/x.png", contentType: "image/png", fileName: "x.png" }
    ])
    await tick()

    expect(editorElement.value).toContain("highlighted")
    expect(editorElement.value).toContain("var(--highlight-1)")
    expect(editorElement.value).toContain("action-text-attachment")
    expect(editorElement.value).toContain(`content-type="image/png"`)
  })
})

describe("Foreign Lexical drop ingress", () => {
  const injected = [ { type: "paragraph", version: 1, children: [ { type: "text", version: 1, text: "INJECTED" } ] } ]

  test("a foreign Lexical drag is rejected before it deserializes", async () => {
    editorElement = await createTestEditor()
    selectEnd(editorElement)

    const event = dropEvent(editorElement, { editorKey: "some-other-editor" }, injected)
    const handled = editorElement.editor.dispatchCommand(DROP_COMMAND, event)
    await tick()

    expect(handled).toBe(true)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(editorElement.value).not.toContain("INJECTED")
  })

  test("a same-editor Lexical drag is left to Lexical's own handling", async () => {
    editorElement = await createTestEditor()
    selectEnd(editorElement)

    const event = dropEvent(editorElement, { editorKey: editorElement.editor.getKey() }, injected)
    editorElement.editor.dispatchCommand(DROP_COMMAND, event)
    await tick()

    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  test("a drop without a Lexical drag marker is left alone", async () => {
    editorElement = await createTestEditor()
    selectEnd(editorElement)

    const data = { "application/x-lexical-editor": JSON.stringify({ namespace: editorElement.editor._config.namespace, nodes: injected }) }
    const event = new DragEvent("drop")
    event.preventDefault = vi.fn()
    event.dataTransfer = { types: Object.keys(data), files: [], getData: (type) => data[type] ?? "" }

    editorElement.editor.dispatchCommand(DROP_COMMAND, event)
    await tick()

    expect(event.preventDefault).not.toHaveBeenCalled()
  })
})

function dropEvent(editorElement, marker, nodes) {
  const data = {
    "application/x-lexical-drag": JSON.stringify(marker),
    "application/x-lexical-editor": JSON.stringify({ namespace: editorElement.editor._config.namespace, nodes })
  }
  const event = new DragEvent("drop")
  event.preventDefault = vi.fn()
  event.dataTransfer = {
    types: Object.keys(data),
    files: [],
    getData: (type) => data[type] ?? ""
  }
  return event
}

function pasteLexicalClipboard(editorElement, nodes) {
  const data = {
    "application/x-lexical-editor": JSON.stringify({ namespace: editorElement.editor._config.namespace, nodes }),
    "text/plain": "Copied",
    "text/html": "<p>Copied</p>"
  }
  const event = new ClipboardEvent("paste")
  event.clipboardData = {
    types: Object.keys(data),
    files: [],
    items: [],
    getData: (type) => data[type] ?? ""
  }
  editorElement.editor.dispatchCommand(PASTE_COMMAND, event)
}
