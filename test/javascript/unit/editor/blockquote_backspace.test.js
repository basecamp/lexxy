import { afterEach, expect, test } from "vitest"
import { $getRoot, $getSelection, KEY_BACKSPACE_COMMAND } from "lexical"
import { $isQuoteNode } from "@lexical/rich-text"
import { createTestEditor, destroyTestEditor, setContent, tick } from "../helpers/editor_helper"

let editorElement

afterEach(async () => {
  await destroyTestEditor(editorElement)
})

test.each([
  [ "after paragraph", "<p>a</p><blockquote><p></p></blockquote>" ],
  [ "after table", "<table><tr><td>a</td></tr></table><blockquote><p></p></blockquote>" ],
  [ "without a paragraph after table", "<table><tr><td>a</td></tr></table><blockquote></blockquote>" ]
])("Backspace removes an empty blockquote %s", async (_name, html) => {
  editorElement = await createTestEditor()
  await setContent(editorElement, html)
  editorElement.editor.update(() => {
    $getRoot().getChildren().find($isQuoteNode).getFirstChild().select(0, 0)
  }, { discrete: true })

  editorElement.editor.dispatchCommand(KEY_BACKSPACE_COMMAND,
    new KeyboardEvent("keydown", { key: "Backspace", cancelable: true }))
  await tick()

  editorElement.editor.getEditorState().read(() => {
    expect($getRoot().getChildren().some($isQuoteNode)).toBe(false)
    expect($getSelection().anchor.getNode().getParents().map(node => node.getType())).not.toContain("tablecell")
  })
})

test("Backspace keeps a quote after a table that holds a mention", async () => {
  editorElement = await createTestEditor()
  await setContent(editorElement, "<table><tr><td>a</td></tr></table><blockquote><p></p><p>" +
    '<action-text-attachment content-type="application/vnd.actiontext.mention" sgid="test-sgid-123" ' +
    'content="&lt;span class=&quot;person&quot;&gt;Alice&lt;/span&gt;">Alice</action-text-attachment></p></blockquote>')
  editorElement.editor.update(() => {
    $getRoot().getChildren().find($isQuoteNode).getFirstChild().select(0, 0)
  }, { discrete: true })

  editorElement.editor.dispatchCommand(KEY_BACKSPACE_COMMAND,
    new KeyboardEvent("keydown", { key: "Backspace", cancelable: true }))
  await tick()

  expect(editorElement.value).toContain("test-sgid-123")
})
