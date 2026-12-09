import { describe, expect, test } from "vitest"
import { $getRoot, $getSelection, $isRangeSelection } from "lexical"
import { createTestEditor, destroyTestEditor, selectFirstText, setContent, tick } from "../helpers/editor_helper"

function insertText(editorElement, text) {
  editorElement.editor.update(() => {
    const selection = $getSelection()
    if ($isRangeSelection(selection)) selection.insertText(text)
  }, { discrete: true })
  return tick()
}

function nodeTypes(editorElement) {
  return editorElement.editor.read(() => $getRoot().getFirstChild().getChildren().map((node) => node.getType()))
}

describe("line separators", () => {
  test("keeps every line of text with far more than 100 line breaks", async () => {
    const editorElement = await createTestEditor()
    await setContent(editorElement, "<p>Hi</p>")
    selectFirstText(editorElement, "Hi".length)

    const lines = Array.from({ length: 150 }, (_, index) => `line ${index}`)
    await insertText(editorElement, lines.join("\n"))

    const types = nodeTypes(editorElement)
    expect(types.filter((type) => type === "linebreak")).toHaveLength(149)
    expect(types.filter((type) => type === "text")).toHaveLength(150)
    expect(editorElement.value).toBe(`<p>Hi${lines.join("<br>")}</p>`)

    await destroyTestEditor(editorElement)
  })

  test("converts a mix of separators", async () => {
    const editorElement = await createTestEditor()
    await setContent(editorElement, "<p>Hi</p>")
    selectFirstText(editorElement, "Hi".length)

    await insertText(editorElement, "a\r\nb\u2028c\n\nd\u2029e")

    expect(editorElement.value).toBe("<p>Hia<br>b<br>c<br><br>d<br>e</p>")

    await destroyTestEditor(editorElement)
  })
})
