import { $isElementNode, $isTextNode } from "lexical"
import { $dfsWithSlots } from "@lexical/utils"
import { $isImageGalleryNode } from "../nodes/image_gallery_node"
import { filterDisallowedAttachmentNodes } from "./attachment_filter_helper"

// Nodes built from Lexical's clipboard format get the limits that pasted HTML gets from the
// sanitizer. Unlike pasted HTML they keep colors outside the highlight palette, which a document
// can hold. See clipboard_payload_helper for the checks before that.
export function $sanitizeClipboardNodes(nodes, editorElement) {
  const permittedNodes = filterDisallowedAttachmentNodes(nodes, editorElement).filter(node => !$isEmptyGallery(node))

  function sanitizeStyle(css) {
    return css && editorElement.sanitizer.sanitizeStyle(css)
  }

  for (const { node } of permittedNodes.flatMap(node => $dfsWithSlots(node))) {
    if ($isTextNode(node)) {
      node.setStyle(sanitizeStyle(node.getStyle()))
    } else if ($isElementNode(node)) {
      node.setTextStyle(sanitizeStyle(node.getTextStyle()))
    }
  }

  return permittedNodes
}

function $isEmptyGallery(node) {
  return $isImageGalleryNode(node) && node.isEmpty()
}
