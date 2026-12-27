import { getCSSFromStyleObject, getStyleObjectFromCSS } from "@lexical/selection"
import { canonicalizersFor } from "../extensions/highlight_extension"
import { applyCanonicalizers } from "./format_helper"

const ATTACHMENT_TYPES = [ "action_text_attachment", "custom_action_text_attachment" ]

// Fields an attachment node must never carry in from pasted clipboard JSON.
// previewStatusUrl and pendingPreview drive a credentialed background fetch;
// previewSrc and uploadError steer rendering; tagName is inert after #1254 but
// has no business arriving as node data.
const DISALLOWED_ATTACHMENT_FIELDS = [ "previewStatusUrl", "pendingPreview", "previewSrc", "uploadError", "tagName" ]

// The only style properties $applyHighlightStyle admits from pasted HTML.
const ADMITTED_TEXT_STYLE_PROPERTIES = [ "color", "background-color" ]

// application/x-lexical-editor clipboard JSON is attacker-craftable and is
// deserialized as trusted editor state, so it skips the filtering the HTML
// paste path gets. Reduce the serialized tree to what the DOM path would admit
// before it reaches $generateNodesFromSerializedNodes: drop upload nodes and
// disallowed-type attachments, strip dangerous fields off the attachments we
// keep, and narrow text styles to the admitted, canonicalized highlight colors.
// Pure and recursive; the input nodes are left untouched.
export function sanitizeSerializedClipboardNodes(nodes, editorElement) {
  const canonicalizers = canonicalizersFor(editorElement)
  return sanitizeNodes(nodes, editorElement, canonicalizers)
}

function sanitizeNodes(nodes, editorElement, canonicalizers) {
  return nodes
    .filter((node) => !isDroppedNode(node, editorElement))
    .map((node) => sanitizeNode(node, editorElement, canonicalizers))
}

function isDroppedNode(node, editorElement) {
  if (node.type === "action_text_attachment_upload") {
    return true
  } else if (isAttachmentNode(node)) {
    return !editorElement.permitsAttachmentContentType(node.contentType)
  } else {
    return false
  }
}

function sanitizeNode(node, editorElement, canonicalizers) {
  let sanitized
  if (isAttachmentNode(node)) {
    sanitized = withoutDisallowedAttachmentFields(node)
  } else if (node.type === "text") {
    sanitized = withAdmittedTextStyle(node, canonicalizers)
  } else {
    sanitized = { ...node }
  }

  if (Array.isArray(node.children)) {
    sanitized.children = sanitizeNodes(node.children, editorElement, canonicalizers)
  }

  return sanitized
}

function isAttachmentNode(node) {
  return ATTACHMENT_TYPES.includes(node.type)
}

function withoutDisallowedAttachmentFields(node) {
  const sanitized = { ...node }
  for (const field of DISALLOWED_ATTACHMENT_FIELDS) {
    delete sanitized[field]
  }
  return sanitized
}

function withAdmittedTextStyle(node, canonicalizers) {
  if (!node.style) return { ...node }

  const styles = getStyleObjectFromCSS(node.style)
  const admitted = {}
  for (const property of ADMITTED_TEXT_STYLE_PROPERTIES) {
    if (styles[property]) admitted[property] = styles[property]
  }

  const style = admittedStyleString(admitted, canonicalizers)
  return { ...node, style }
}

function admittedStyleString(admitted, canonicalizers) {
  if (Object.keys(admitted).length === 0) {
    return ""
  } else {
    return applyCanonicalizers(getCSSFromStyleObject(admitted), canonicalizers)
  }
}
