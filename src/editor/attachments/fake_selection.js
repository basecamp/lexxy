import { $getNodeByKey, $isDecoratorNode } from "lexical"

import { createElement } from "../../helpers/html_helper"
import { $selectedLabelledDecoratorNode } from "../../helpers/lexical_helper"
import { ListenerBin } from "../../helpers/listener_helper"
import { nativeAttachmentLabelText } from "../../nodes/custom_action_text_attachment_node"

// Lexical clears the DOM range on NodeSelection, leaving screen readers in focus
// mode to read stray adjacent characters unless we provide a labelled range.
export class AttachmentFakeSelection {
  #editor
  #listeners = new ListenerBin()
  #selectionLabels = new WeakMap()
  #activeLabelElement = null

  constructor(editor) {
    this.#editor = editor
    this.#listeners.track(
      editor.registerUpdateListener(({ editorState, dirtyLeaves }) => {
        editorState.read(() => {
          this.#prepareSelectionLabels(dirtyLeaves)
          this.#updateSelection($selectedLabelledDecoratorNode())
        })
      })
    )
  }

  destroy() {
    this.#listeners.dispose()
    const root = this.#editor.getRootElement()
    if (root) {
      root.querySelectorAll(".lexxy-fake-selection").forEach(labelElement => labelElement.remove())
    }
    this.#activeLabelElement = null
  }

  #prepareSelectionLabels(nodeKeys) {
    for (const key of nodeKeys) {
      const node = $getNodeByKey(key)
      const attachmentElement = this.#editor.getElementByKey(key)
      if (attachmentElement
        && $isDecoratorNode(node)
        && node.isKeyboardSelectable()
        && typeof node.label === "string"
        && !nativeAttachmentLabelText(attachmentElement)) {
        this.#prepareSelectionLabel(attachmentElement)
      }
    }
  }

  #prepareSelectionLabel(attachmentElement) {
    // Inserting and removing selection elements can invalidate host :has() rules
    // and flood screen readers with unrelated accessibility tree changes.
    let labelElement = this.#selectionLabels.get(attachmentElement)
    if (!labelElement) {
      labelElement = createElement("span", { className: "lexxy-fake-selection", ariaHidden: "true" })
      labelElement.append(document.createTextNode(""))
      this.#selectionLabels.set(attachmentElement, labelElement)
    }
    if (labelElement.parentNode !== attachmentElement) {
      attachmentElement.append(labelElement)
    }
    return labelElement
  }

  #updateSelection(selectedAttachment) {
    const attachmentElement = selectedAttachment && this.#editor.getElementByKey(selectedAttachment.key)
    const previousLabelElement = this.#activeLabelElement

    this.#activeLabelElement = null
    if (attachmentElement) {
      const textNode = nativeAttachmentLabelText(attachmentElement)
        || this.#activateSelectionLabel(attachmentElement, selectedAttachment.label)
      this.#parkNativeSelection(textNode)
    }

    if (previousLabelElement && previousLabelElement !== this.#activeLabelElement) {
      previousLabelElement.ariaHidden = "true"
      previousLabelElement.firstChild.data = ""
    }
  }

  #activateSelectionLabel(attachmentElement, label) {
    const labelElement = this.#prepareSelectionLabel(attachmentElement)
    const textNode = labelElement.firstChild
    const text = label || "Attachment"
    if (textNode.data !== text) {
      textNode.data = text
    }
    if (labelElement.ariaHidden !== "false") {
      labelElement.ariaHidden = "false"
    }
    this.#activeLabelElement = labelElement
    return textNode
  }

  #parkNativeSelection(textNode) {
    const selection = window.getSelection()
    if (selection && this.#isEditorFocused && !selectionCoversTextNode(selection, textNode)) {
      selection.setBaseAndExtent(textNode, 0, textNode, textNode.length)
    }
  }

  // Parking the range while a nested control is focused steals its screen reader cursor.
  get #isEditorFocused() {
    const root = this.#editor.getRootElement()
    return root != null && document.activeElement === root
  }
}

function selectionCoversTextNode(selection, textNode) {
  return selection.anchorNode === textNode
    && selection.focusNode === textNode
    && selection.anchorOffset === 0
    && selection.focusOffset === textNode.length
}
