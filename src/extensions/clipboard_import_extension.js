import { $getEditor, configExtension, defineExtension } from "lexical"
import { ClipboardImportExtension as LexicalClipboardImportExtension } from "@lexical/clipboard"
import LexxyExtension from "./lexxy_extension"
import { permittedSerializedNodes } from "../helpers/clipboard_payload_helper"

export class ClipboardImportExtension extends LexxyExtension {
  get lexicalExtension() {
    return defineExtension({
      name: "lexxy/clipboard-import",
      dependencies: [
        configExtension(LexicalClipboardImportExtension, {
          $importMimeType: { "application/x-lexical-editor": [ $importPermittedNodes ] }
        })
      ]
    })
  }
}

// Paste and drop both import through here. Declining the data leaves Lexical to try the HTML.
function $importPermittedNodes(data, _selection, $next) {
  const payload = parsePayload(data)
  const nodes = payload && permittedSerializedNodes(payload.nodes, $getEditor())

  return nodes ? $next(JSON.stringify({ ...payload, nodes })) : false
}

function parsePayload(data) {
  try {
    return JSON.parse(data)
  } catch {
    return null
  }
}
