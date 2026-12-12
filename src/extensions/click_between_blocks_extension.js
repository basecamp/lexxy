import { $getRoot, $getSelection, $isElementNode, CLICK_COMMAND, COMMAND_PRIORITY_LOW, defineExtension } from "lexical"
import { $isImageGalleryNode } from "../nodes/image_gallery_node"
import LexxyExtension from "./lexxy_extension"

export class ClickBetweenBlocksExtension extends LexxyExtension {
  get lexicalExtension() {
    return defineExtension({
      name: "lexxy/click-between-blocks",
      register: (editor) => editor.registerCommand(
        CLICK_COMMAND,
        (event) => $placeCaretNextToClick(editor, event),
        COMMAND_PRIORITY_LOW
      )
    })
  }
}

// A click in the space between two blocks, such as the margin under an attachment, targets the
// editable itself. Chromium and Safari put the caret in the nearest block. Firefox puts it in the
// nearest text, which is the caption inside the attachment above. Lexical has no node for that
// position, so it clears the selection and typing is lost.
function $placeCaretNextToClick(editor, event) {
  if (event.target !== editor.getRootElement() || $getSelection() !== null) return false

  const blocks = $getRoot().getChildren().filter($isTextBlock)
  const blockBelow = blocks.find(block => blockRect(editor, block).top >= event.clientY)
  const blockAbove = blocks.findLast(block => blockRect(editor, block).bottom <= event.clientY)

  if (blockBelow) {
    blockBelow.selectStart()
    return true
  } else if (blockAbove) {
    blockAbove.selectEnd()
    return true
  } else {
    return false
  }
}

function $isTextBlock(node) {
  return $isElementNode(node) && !$isImageGalleryNode(node)
}

function blockRect(editor, block) {
  return editor.getElementByKey(block.getKey()).getBoundingClientRect()
}
