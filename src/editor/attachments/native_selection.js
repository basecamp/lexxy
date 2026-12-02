import { $getNodeByKey, $isDecoratorNode } from "lexical"

import { createElement } from "../../helpers/html_helper"
import { $selectedLabelledDecoratorNode } from "../../helpers/lexical_helper"
import { ListenerBin } from "../../helpers/listener_helper"
import { visibleAttachmentLabelRange } from "../../nodes/custom_action_text_attachment_node"

const FALLBACK_LABEL_CLASS = "lexxy-fake-selection"

// Lexical clears the DOM range on NodeSelection, leaving screen readers in focus
// mode to read stray adjacent characters unless we provide a labelled range.
export class AttachmentNativeSelection {
  #editor
  #listeners = new ListenerBin()
  #fallbackLabels = new WeakMap()
  #activeFallbackLabel = null

  constructor(editor) {
    this.#editor = editor
    this.#listeners.track(editor.registerUpdateListener(this.#syncSelection))
  }

  destroy() {
    this.#listeners.dispose()
    const root = this.#editor.getRootElement()
    if (root) {
      root.querySelectorAll(`.${FALLBACK_LABEL_CLASS}`).forEach(labelElement => labelElement.remove())
    }
    this.#activeFallbackLabel = null
  }

  #syncSelection = ({ editorState, dirtyLeaves }) => {
    editorState.read(() => {
      this.#prepareFallbackLabels(dirtyLeaves)
      this.#selectAttachmentLabel($selectedLabelledDecoratorNode())
    })
  }

  #prepareFallbackLabels(nodeKeys) {
    for (const key of nodeKeys) {
      const node = $getNodeByKey(key)
      const attachmentElement = this.#editor.getElementByKey(key)
      if (attachmentElement
        && $isDecoratorNode(node)
        && node.isKeyboardSelectable()
        && typeof node.label === "string"
        && !visibleAttachmentLabelRange(attachmentElement)) {
        this.#fallbackLabelFor(attachmentElement)
      }
    }
  }

  #fallbackLabelFor(attachmentElement) {
    // Inserting and removing selection elements can invalidate host :has() rules
    // and flood screen readers with unrelated accessibility tree changes.
    let labelElement = this.#fallbackLabels.get(attachmentElement)
    if (!labelElement) {
      labelElement = createElement("span", { className: FALLBACK_LABEL_CLASS, ariaHidden: "true" })
      labelElement.append(document.createTextNode(""))
      this.#fallbackLabels.set(attachmentElement, labelElement)
    }
    if (labelElement.parentNode !== attachmentElement) {
      attachmentElement.append(labelElement)
    }
    return labelElement
  }

  #selectAttachmentLabel(selectedAttachment) {
    const attachmentElement = selectedAttachment && this.#editor.getElementByKey(selectedAttachment.key)
    const previousFallbackLabel = this.#activeFallbackLabel

    this.#activeFallbackLabel = null
    if (attachmentElement) {
      const range = visibleAttachmentLabelRange(attachmentElement)
        || this.#showFallbackLabel(attachmentElement, selectedAttachment.label)
      this.#selectRange(range)
    }

    if (previousFallbackLabel && previousFallbackLabel !== this.#activeFallbackLabel) {
      previousFallbackLabel.ariaHidden = "true"
      previousFallbackLabel.firstChild.data = ""
    }
  }

  #showFallbackLabel(attachmentElement, label) {
    const labelElement = this.#fallbackLabelFor(attachmentElement)
    const textNode = labelElement.firstChild
    const text = label || "Attachment"
    if (textNode.data !== text) {
      textNode.data = text
    }
    if (labelElement.ariaHidden !== "false") {
      labelElement.ariaHidden = "false"
    }
    this.#activeFallbackLabel = labelElement
    return { textNode, start: 0, end: textNode.length }
  }

  #selectRange(range) {
    const root = this.#editor.getRootElement()
    // Selecting text while an attachment control has focus steals its screen reader cursor.
    if (root && root.ownerDocument.activeElement === root) {
      const selection = root.ownerDocument.getSelection()
      const { textNode, start, end } = range
      if (selection && !selectionMatchesRange(selection, range)) {
        selection.setBaseAndExtent(textNode, start, textNode, end)
      }
    }
  }
}

function selectionMatchesRange(selection, { textNode, start, end }) {
  return selection.anchorNode === textNode
    && selection.focusNode === textNode
    && selection.anchorOffset === start
    && selection.focusOffset === end
}
