import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { $getRoot } from "lexical"
import { $insertDataTransferForRichText } from "@lexical/clipboard"
import { $descendantsMatching } from "@lexical/utils"
import { ActionTextAttachmentUploadNode } from "src/nodes/action_text_attachment_upload_node"
import { createTestEditor, destroyTestEditor } from "../helpers/editor_helper"

// Clipboard JSON can't carry a file. A host that keeps the files of its pending uploads can
// give a pasted one its file back as the node is built.

const FILE = new File([ "bytes" ], "photo.png", { type: "image/png" })

let editorElement

beforeEach(async () => {
  editorElement = await createTestEditor()
})

afterEach(() => {
  vi.restoreAllMocks()
  destroyTestEditor(editorElement)
})

test("a pasted upload stays when the host gives it its file back", () => {
  restoreFilesNamed({ "file-1": FILE })
  paste(paragraph(upload({ hostFile: "file-1", progress: 40, blobUrlTemplate: "/blobs/:signed_id/:filename" })))

  expect(pastedUploads()).toEqual([
    { file: FILE, progress: 40, blobUrlTemplate: "/blobs/:signed_id/:filename" }
  ])
})

test("a pasted upload goes when the host has no file for it", () => {
  restoreFilesNamed({ "file-1": FILE })
  paste(paragraph(upload({ hostFile: "file-1" }), upload({ hostFile: "unknown" }), upload({ file: { name: "photo.png" } })))

  expect(pastedUploads().map(({ file }) => file)).toEqual([ FILE ])
})

test("a pasted upload never sends its file to an address from the clipboard", () => {
  restoreFilesNamed({ "file-1": FILE })
  paste(paragraph(upload({ hostFile: "file-1", progress: null, uploadUrl: "https://example.com/uploads" })))

  expect(readUploads(({ file, uploadUrl }) => ({ file, uploadUrl }))).toEqual([ { file: FILE, uploadUrl: undefined } ])
})

function restoreFilesNamed(files) {
  const { importJSON } = ActionTextAttachmentUploadNode
  vi.spyOn(ActionTextAttachmentUploadNode, "importJSON").mockImplementation(function(json) {
    return importJSON.call(this, { ...json, file: files[json.hostFile] ?? json.file })
  })
}

function upload(properties) {
  return { type: "action_text_attachment_upload", version: 1, contentType: "image/png", fileName: "photo.png", progress: 1, ...properties }
}

function paragraph(...children) {
  return { type: "paragraph", version: 1, children }
}

function paste(...nodes) {
  const data = JSON.stringify({ namespace: "Lexxy", nodes })

  editorElement.editor.update(() => {
    $insertDataTransferForRichText({ getData: (type) => type === "application/x-lexical-editor" ? data : "" }, $getRoot().selectEnd())
  }, { discrete: true })
}

function pastedUploads() {
  return readUploads(({ file, progress, blobUrlTemplate }) => ({ file, progress, blobUrlTemplate }))
}

function readUploads(callback) {
  return editorElement.editor.read(() =>
    $descendantsMatching([ $getRoot() ], node => node instanceof ActionTextAttachmentUploadNode).map(callback)
  )
}
