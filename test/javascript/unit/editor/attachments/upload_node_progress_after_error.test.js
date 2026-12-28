import { afterEach, describe, expect, test } from "vitest"
import { $getNodeByKey, $getRoot } from "lexical"
import { createTestEditor, destroyTestEditor, tick } from "../../helpers/editor_helper"
import { ActionTextAttachmentUploadNode } from "src/nodes/action_text_attachment_upload_node"

let editorElement

afterEach(async () => {
  await destroyTestEditor(editorElement)
})

function insertFailedUploadNode(editorElement) {
  let key
  editorElement.editor.update(() => {
    const node = new ActionTextAttachmentUploadNode({ fileName: "report.pdf", contentType: "application/pdf", progress: 40, uploadError: true })
    $getRoot().append(node)
    key = node.getKey()
  }, { discrete: true })
  return key
}

function setProgress(editorElement, key, progress) {
  editorElement.editor.update(() => {
    $getNodeByKey(key).getWritable().progress = progress
  }, { discrete: true })
}

describe("upload node progress after an upload error", () => {
  test("keeps the error tile", async () => {
    editorElement = await createTestEditor()
    const key = insertFailedUploadNode(editorElement)
    await tick()

    expect(() => setProgress(editorElement, key, 80)).not.toThrow()
    expect(editorElement.querySelector("figure.attachment--error")).not.toBeNull()
  })
})
