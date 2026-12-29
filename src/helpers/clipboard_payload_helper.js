import { ArtificialNode__DO_NOT_USE as ArtificialNode, RootNode } from "lexical"
import { TableCellNode } from "@lexical/table"
import { ActionTextAttachmentNode } from "../nodes/action_text_attachment_node"
import { ActionTextAttachmentUploadNode } from "../nodes/action_text_attachment_upload_node"
import { CustomActionTextAttachmentNode } from "../nodes/custom_action_text_attachment_node"

// Only the properties each class reads itself. A subclass may give the others any type.
const ATTACHMENT_TEXT_PROPERTIES = [ "sgid", "href", "src", "altText", "caption", "contentType", "fileName" ]
const ATTACHMENT_SIZE_PROPERTIES = [ "fileSize", "width", "height" ]
const CUSTOM_ATTACHMENT_TEXT_PROPERTIES = [ "sgid", "contentType", "innerHtml", "plainText" ]

// The limits browsers put on a table cell in HTML.
const MAX_CELL_SPANS = { colSpan: 1_000, rowSpan: 65_534 }

// Lexical reads a root as the live document, and appends its children there. The
// artificial node is only its temporary container for other nodes, and can't be rendered.
const UNPASTEABLE_CLASSES = [ RootNode, ArtificialNode ]

// Any page can write Lexical's clipboard format, and Lexical builds nodes from it as it reads.
// These checks run on the JSON, before a node exists to change the document or load a URL.
//
// Returns the serialized nodes that are safe to build, or null when the data can't be used.
export function permittedSerializedNodes(serializedNodes, editor) {
  try {
    return serializedNodes.flatMap(node => permittedNode(node, editor))
  } catch {
    return null
  }
}

function permittedNode(serializedNode, editor) {
  const nodeClass = editor._nodes.get(serializedNode.type)?.klass

  if (!nodeClass || UNPASTEABLE_CLASSES.some(unpasteable => isKindOf(nodeClass, unpasteable))) throw new TypeError(`Can't paste a ${serializedNode.type} node`)

  const node = { ...serializedNode }
  if (isKindOf(nodeClass, ActionTextAttachmentNode)) limitAttachment(node)
  if (isKindOf(nodeClass, ActionTextAttachmentUploadNode)) limitUpload(node)
  if (isKindOf(nodeClass, CustomActionTextAttachmentNode)) keepOnly(node, CUSTOM_ATTACHMENT_TEXT_PROPERTIES, [ "string" ])
  if (isKindOf(nodeClass, TableCellNode)) limitCellSpans(node)
  if (node.children) node.children = node.children.flatMap(child => permittedNode(child, editor))
  if (node.$slots) node.$slots = permittedSlots(node.$slots, editor)

  return [ node ]
}

function permittedSlots(slots, editor) {
  return Object.fromEntries(
    Object.entries(slots).flatMap(([ name, slot ]) => permittedNode(slot, editor).map(node => [ name, node ]))
  )
}

function limitAttachment(node) {
  keepOnly(node, ATTACHMENT_TEXT_PROPERTIES, [ "string" ])
  keepOnly(node, ATTACHMENT_SIZE_PROPERTIES, [ "string", "number" ])

  // Copying doesn't write these. They belong to an upload in the editor that made it.
  delete node.previewSrc
  delete node.uploadError

  // The editor would poll this URL with the user's cookies. A host that shares the document may
  // check each property's type, so blank it with a string.
  if (node.previewStatusUrl) node.previewStatusUrl = ""
}

// A host can give a pasted upload its file back, which must not go to an address from the clipboard.
function limitUpload(node) {
  delete node.uploadUrl
  keepOnly(node, [ "blobUrlTemplate" ], [ "string" ])
  keepOnly(node, [ "progress" ], [ "number" ])
}

function limitCellSpans(cell) {
  for (const [ property, limit ] of Object.entries(MAX_CELL_SPANS)) {
    if (cell[property] > limit) cell[property] = limit
  }
}

function keepOnly(node, properties, types) {
  for (const property of properties) {
    if (node[property] !== null && !types.includes(typeof node[property])) delete node[property]
  }
}

function isKindOf(nodeClass, ancestor) {
  return nodeClass === ancestor || nodeClass.prototype instanceof ancestor
}
