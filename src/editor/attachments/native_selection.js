import { $getNodeByKey, $isDecoratorNode, mergeRegister } from "lexical"

import { createElement } from "../../helpers/html_helper"
import { $selectedLabelledDecoratorNode } from "../../helpers/lexical_helper"
import { ListenerBin, registerEventListener } from "../../helpers/listener_helper"
import { visibleAttachmentLabel } from "../../nodes/custom_action_text_attachment_node"

// Lexical clears the DOM range on NodeSelection, leaving screen readers in focus
// mode to read stray adjacent characters unless we provide a labelled range.
export class AttachmentNativeSelection {
  #editor
  #listeners = new ListenerBin()
  #selectionLabels = new WeakMap()
  #activeLabel = null

  constructor(editor) {
    this.#editor = editor
    this.#listeners.track(
      editor.registerUpdateListener(this.#syncSelection),
      editor.registerRootListener(root => {
        if (root) {
          return mergeRegister(
            registerEventListener(root, "focus", this.#restoreSelection),
            registerEventListener(root, "blur", this.#clearActiveLabel)
          )
        }
      })
    )
  }

  destroy() {
    this.#listeners.dispose()
    this.#clearActiveLabel()
    const root = this.#editor.getRootElement()
    if (root) {
      root.querySelectorAll("[data-lexxy-selection-label=auxiliary]").forEach(label => label.remove())
    }
  }

  #restoreSelection = () => {
    // Reconcile the browser's caret before the update listener selects the label.
    if (this.#editor.read($selectedLabelledDecoratorNode)) this.#editor.focus()
  }

  #syncSelection = ({ editorState, dirtyLeaves }) => {
    editorState.read(() => {
      this.#prepareSelectionLabels(dirtyLeaves)
      this.#selectAttachmentLabel($selectedLabelledDecoratorNode())
    })
  }

  #prepareSelectionLabels(nodeKeys) {
    for (const key of nodeKeys) {
      const node = $getNodeByKey(key)
      const attachmentElement = this.#editor.getElementByKey(key)
      if (attachmentElement
        && $isDecoratorNode(node)
        && node.isKeyboardSelectable()
        && typeof node.label === "string") {
        this.#selectionLabelFor(attachmentElement)
      }
    }
  }

  #selectionLabelFor(attachmentElement) {
    // Inserting and removing selection elements can invalidate host :has() rules
    // and flood screen readers with unrelated accessibility tree changes.
    let labelElement = this.#selectionLabels.get(attachmentElement)
    if (!labelElement) {
      labelElement = createElement("span", { dataset: { lexxySelectionLabel: "auxiliary" }, ariaHidden: "true" })
      labelElement.append(document.createTextNode(""))
      this.#selectionLabels.set(attachmentElement, labelElement)
    }
    if (labelElement.parentNode !== attachmentElement) {
      attachmentElement.append(labelElement)
    }
    return labelElement
  }

  #selectAttachmentLabel(selectedAttachment) {
    const root = this.#editor.getRootElement()
    // Selecting text while an attachment control has focus steals its screen reader cursor.
    const attachmentElement = selectedAttachment && root && root.ownerDocument.activeElement === root
      && this.#editor.getElementByKey(selectedAttachment.key)

    if (this.#activeLabel && (!attachmentElement || this.#activeLabel.element.parentElement !== attachmentElement)) {
      this.#clearActiveLabel()
    }

    if (attachmentElement) {
      const range = this.#showSelectionLabel(attachmentElement, selectedAttachment.label)
      const selection = root.ownerDocument.getSelection()
      if (selection && !selectionMatchesRange(selection, range)) {
        const { textNode, start, end } = range
        selection.setBaseAndExtent(textNode, start, textNode, end)
      }
    }
  }

  #showSelectionLabel(attachmentElement, label) {
    const labelElement = this.#selectionLabelFor(attachmentElement)
    const textNode = labelElement.firstChild
    const text = label || "Attachment"
    if (textNode.data !== text) {
      textNode.data = text
    }
    if (!this.#activeLabel) {
      const visibleLabel = visibleAttachmentLabel(attachmentElement)
      const originalAriaHidden = visibleLabel?.ariaHidden
      if (visibleLabel && originalAriaHidden !== "true") visibleLabel.ariaHidden = "true"
      labelElement.ariaHidden = "false"
      this.#activeLabel = { element: labelElement, visibleLabel, originalAriaHidden }
    }
    return { textNode, start: 0, end: textNode.length }
  }

  #clearActiveLabel = () => {
    if (this.#activeLabel) {
      const { element, visibleLabel, originalAriaHidden } = this.#activeLabel
      element.ariaHidden = "true"
      element.firstChild.data = ""
      if (visibleLabel && visibleLabel.ariaHidden !== originalAriaHidden) visibleLabel.ariaHidden = originalAriaHidden
      this.#activeLabel = null
    }
  }
}

function selectionMatchesRange(selection, { textNode, start, end }) {
  return selection.anchorNode === textNode
    && selection.focusNode === textNode
    && selection.anchorOffset === start
    && selection.focusOffset === end
}
