import { $getSelection, $getSiblingCaret, $isDecoratorNode, $isParagraphNode, $splitNode, COMMAND_PRIORITY_HIGH, COMMAND_PRIORITY_NORMAL, DELETE_CHARACTER_COMMAND, KEY_TAB_COMMAND, defineExtension } from "lexical"
import { mergeRegister } from "@lexical/utils"

import { $findOrCreateGalleryForImage, $isImageGalleryNode, ImageGalleryNode } from "../nodes/image_gallery_node"
import { $isActionTextAttachmentNode, ActionTextAttachmentNode } from "../nodes/action_text_attachment_node"
import { ActionTextAttachmentUploadNode } from "../nodes/action_text_attachment_upload_node.js"
import { $isProvisionalParagraphNode } from "../nodes/provisional_paragraph_node"
import { AttachmentDragAndDrop } from "../editor/attachments/drag_and_drop"
import { AttachmentKeyboardMove } from "../editor/attachments/keyboard_move"
import { AttachmentNativeSelection } from "../editor/attachments/native_selection"
import { CustomAttachmentLabels } from "../editor/attachments/custom_attachment_labels"
import { $isAtNodeEdge, $singleSelectedNode } from "../helpers/lexical_helper"

import LexxyExtension from "./lexxy_extension"
import { REWRITE_HISTORY_COMMAND } from "./rewritable_history_extension"

const ATTACHMENT_ATTRIBUTES = [ "alt", "caption", "content", "content-type", "data-direct-upload-id",
  "data-sgid", "filename", "filesize", "height", "href", "presentation", "previewable", "sgid", "url", "width" ]

export class AttachmentsExtension extends LexxyExtension {
  #uploadsCount = 0

  get enabled() {
    return this.editorElement.supportsAttachments
  }

  get allowedElements() {
    return [ { tag: ActionTextAttachmentNode.TAG_NAME, attributes: ATTACHMENT_ATTRIBUTES } ]
  }

  get lexicalExtension() {
    return defineExtension({
      name: "lexxy/action-text-attachments",
      nodes: [
        ActionTextAttachmentNode,
        ActionTextAttachmentUploadNode,
        ImageGalleryNode
      ],
      register: (editor) => {
        const dragAndDrop = new AttachmentDragAndDrop(editor)
        const keyboardMove = new AttachmentKeyboardMove(editor)
        const nativeSelection = new AttachmentNativeSelection(editor)
        const customAttachmentLabels = new CustomAttachmentLabels(editor)

        return mergeRegister(
          editor.registerNodeTransform(ActionTextAttachmentNode, $extractAttachmentFromParagraph),
          editor.registerCommand(DELETE_CHARACTER_COMMAND, $collapseIntoGallery, COMMAND_PRIORITY_NORMAL),
          editor.registerCommand(KEY_TAB_COMMAND, $focusCaptionFromSelectedAttachment, COMMAND_PRIORITY_HIGH),
          editor.registerMutationListener(ActionTextAttachmentUploadNode, this.#handleUploadMutations.bind(this)),
          () => dragAndDrop.destroy(),
          () => keyboardMove.destroy(),
          () => nativeSelection.destroy(),
          () => customAttachmentLabels.destroy()
        )
      }
    })
  }

  #handleUploadMutations(mutations) {
    const previousUploadsCount = this.#uploadsCount
    let progressResets

    for (const [ key, mutation ] of mutations) {
      if (mutation === "created") {
        this.#uploadsCount++
      } else if (mutation === "destroyed") {
        this.#uploadsCount--
        if (this.editorElement.uploadRequests.abort(key)) {
          progressResets ??= {}
          progressResets[key] = { patch: { progress: null } }
        }
      }
    }

    // Let restored uploads start again, copying each affected history entry only once.
    if (progressResets) {
      this.editorElement.editor.dispatchCommand(REWRITE_HISTORY_COMMAND, progressResets)
    }

    if (this.#uploadsCount !== previousUploadsCount) {
      this.#setUploadsValidity()
    }
  }

  #setUploadsValidity() {
    if (this.#uploadsCount) {
      this.setEditorValidity({ customError: true }, this.editorConfig.get("uploadsBusyMessage"))
    } else {
      this.setEditorValidity({})
    }
  }
}

// Decorator nodes can be wrapped in a Paragraph Node by Lexical when contained in a <div>
// We remove them, splitting the node as needed
function $extractAttachmentFromParagraph(attachmentNode) {
  const parentNode = attachmentNode.getParent()
  if (!$isParagraphNode(parentNode)) return

  if (parentNode.getChildrenSize() === 1) {
    parentNode.replace(attachmentNode)
  } else {
    const index = attachmentNode.getIndexWithinParent()
    const [ topParagraph, bottomParagraph ] = $splitNode(parentNode, index)
    topParagraph.insertAfter(attachmentNode)

    for (const p of [ topParagraph, bottomParagraph ]) {
      if (p.isEmpty()) p.remove()
    }
  }
}

function $collapseIntoGallery(backwards) {
  const anchor = $getSelection()?.anchor
  if (!anchor) return false

  if ($collapseAtGalleryEdge(anchor, backwards)) {
    return true
  } else if (backwards) {
    return $collapseAroundEmptyParagraph(anchor)
      || $moveSelectionBeforeGallery(anchor)
  }

  return false
}

function $collapseAroundEmptyParagraph(anchor) {
  const anchorNode = anchor.getNode()

  if ($isEmptyParagraphBetweenImages(anchorNode)) {
    const topGallery = $findOrCreateGalleryForImage(anchorNode.getPreviousSibling())
    const selectionIndex = topGallery.getChildrenSize()

    topGallery.collapseWith(anchorNode.getNextSibling())
    topGallery.select(selectionIndex, selectionIndex)
    anchorNode.remove()
    return true
  } else {
    return false
  }
}

function $isEmptyParagraphBetweenImages(node) {
  return $isParagraphNode(node)
    && node.isEmpty()
    && ImageGalleryNode.canCollapseWith(node.getPreviousSibling())
    && ImageGalleryNode.canCollapseWith(node.getNextSibling())
}

function $collapseAtGalleryEdge(anchor, backwards) {
  const anchorNode = anchor.getNode()
  if (!$isImageGalleryNode(anchorNode)) return false

  const direction = $directionFor(backwards)
  const spacer = $spacerBeside(anchorNode, direction)
  const sibling = $adjacentSibling(spacer ?? anchorNode, direction)
  const isAtGalleryEdge = $isAtNodeEdge(anchor, backwards)

  if (isAtGalleryEdge && anchorNode.collapseWith(sibling, backwards)) {
    if (spacer) spacer.remove()
    const selectionOffset = backwards ? 1 : anchorNode.getChildrenSize() - 1
    anchorNode.select(selectionOffset, selectionOffset)
    return true
  } else {
    return false
  }
}

// The caret slot between a gallery and an adjacent attachment is invisible, so a merge gesture
// has to reach across it and take it along. Only that slot: a paragraph the user left there is
// content, and reaching across it would merge and delete in a single keystroke.
function $spacerBeside(node, direction) {
  const sibling = $adjacentSibling(node, direction)

  if ($isProvisionalParagraphNode(sibling)) {
    return sibling
  } else {
    return null
  }
}

function $adjacentSibling(node, direction) {
  return $getSiblingCaret(node, direction).getNodeAtCaret()
}

function $directionFor(backwards) {
  if (backwards) {
    return "previous"
  } else {
    return "next"
  }
}

function $focusCaptionFromSelectedAttachment(event) {
  const node = $singleSelectedNode()
  if (!event.shiftKey && $isActionTextAttachmentNode(node) && node.focusCaption()) {
    event.preventDefault()
    return true
  } else {
    return false
  }
}

// Manual selection handling to prevent Lexical merging the gallery with a <p> and unwrapping it
function $moveSelectionBeforeGallery(anchor) {
  const previousNode = anchor.getNode().getPreviousSibling()
  if (!$isImageGalleryNode(anchor.getNode()) || !$isAtNodeEdge(anchor, true) || !previousNode) return false

  if ($isDecoratorNode(previousNode)) {
    // Handled by Lexxy decorator selection behavior
    return false
  } else if (previousNode.isEmpty()) {
    previousNode.remove()
  } else {
    previousNode.selectEnd()
  }

  return true
}
