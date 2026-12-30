import { afterAll, afterEach, beforeAll, expect, test } from "vitest"
import { $getRoot, $isParagraphNode, defineExtension } from "lexical"
import { $insertDataTransferForRichText } from "@lexical/clipboard"
import Lexxy from "src/config/lexxy"
import LexxyExtension from "src/extensions/lexxy_extension"
import { CustomActionTextAttachmentNode } from "src/nodes/custom_action_text_attachment_node"
import { createTestEditor, destroyTestEditor } from "../helpers/editor_helper"

// A host's own attachment class can store what it likes under names that Lexxy's other
// attachment class uses, so checking the clipboard data must leave those alone.

const CAPTION = { text: "Planning", lang: "en" }

class CaptionedNode extends CustomActionTextAttachmentNode {
  static getType() {
    return "captioned"
  }

  static clone(node) {
    return new CaptionedNode({ ...node }, node.__key)
  }

  static importJSON(serializedNode) {
    return new CaptionedNode({ ...serializedNode })
  }

  constructor(properties = {}, key) {
    super(properties, key)
    this.caption = properties.caption
  }

  exportJSON() {
    return { ...super.exportJSON(), type: "captioned", caption: this.caption }
  }
}

class CaptionedExtension extends LexxyExtension {
  get lexicalExtension() {
    return defineExtension({ name: "test/captioned", nodes: [ CaptionedNode ] })
  }
}

let previousExtensions, editorElement

beforeAll(() => {
  previousExtensions = Lexxy.global.get("extensions")
  Lexxy.configure({ global: { extensions: [ CaptionedExtension ] } })
})

afterEach(() => destroyTestEditor(editorElement))

afterAll(() => {
  Lexxy.configure({ global: { extensions: previousExtensions } })
})

test("a pasted attachment keeps the properties its own class adds", async () => {
  editorElement = await createTestEditor()
  const node = { type: "captioned", version: 1, sgid: "s", contentType: "application/vnd.test", innerHtml: "<b>hi</b>", plainText: "hi", caption: CAPTION }
  const data = JSON.stringify({ namespace: "Lexxy", nodes: [ { type: "paragraph", version: 1, children: [ node ] } ] })

  editorElement.editor.update(() => {
    $insertDataTransferForRichText({ getData: (type) => type === "application/x-lexical-editor" ? data : "" }, $getRoot().selectEnd())
  }, { discrete: true })

  const captions = editorElement.editor.getEditorState().read(() =>
    $getRoot().getChildren().filter($isParagraphNode).flatMap(paragraph => paragraph.getChildren()).filter(child => child instanceof CaptionedNode).map(child => child.caption)
  )
  expect(captions).toEqual([ CAPTION ])
})
