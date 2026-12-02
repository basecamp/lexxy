import { $getNodeByKey, $isDecoratorNode } from "lexical"

import { createElement } from "../../helpers/html_helper"
import { $selectedLabelledDecoratorNode } from "../../helpers/lexical_helper"
import { ListenerBin } from "../../helpers/listener_helper"
import { nativeAttachmentLabelRange } from "../../nodes/custom_action_text_attachment_node"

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
        && !nativeAttachmentLabelRange(attachmentElement)) {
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
      const range = nativeAttachmentLabelRange(attachmentElement)
        || this.#activateSelectionLabel(attachmentElement, selectedAttachment.label)
      this.#parkNativeSelection(range)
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
    return { textNode, start: 0, end: textNode.length }
  }

  #parkNativeSelection(range) {
    const selection = window.getSelection()
    if (selection && this.#isEditorFocused && !selectionMatchesRange(selection, range)) {
      const { textNode, start, end } = range
      selection.setBaseAndExtent(textNode, start, textNode, end)
    }
  }

  // Parking the range while a nested control is focused steals its screen reader cursor.
  get #isEditorFocused() {
    const root = this.#editor.getRootElement()
    return root != null && document.activeElement === root
  }
}

function selectionMatchesRange(selection, { textNode, start, end }) {
  return selection.anchorNode === textNode
    && selection.focusNode === textNode
    && selection.anchorOffset === start
    && selection.focusOffset === end
}
