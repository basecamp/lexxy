import { mergeRegister } from "@lexical/utils"
import { $getSelection, $isNodeSelection, $isRangeSelection } from "lexical"
import { ListenerBin, registerEventListener } from "../../helpers/listener_helper"
import { $isCustomActionTextAttachmentNode, visibleAttachmentLabelRange } from "../../nodes/custom_action_text_attachment_node"

// Using a mention's label as avatar alt text can interrupt line-by-line reading,
// but character navigation needs it near the caret to announce the mention.
export class CustomAttachmentLabels {
  #editor
  #listeners = new ListenerBin()
  #activeLabel = null
  #navigatingHorizontally = false

  constructor(editor) {
    this.#editor = editor
    this.#listeners.track(
      editor.registerUpdateListener(this.#syncLabel),
      editor.registerRootListener(this.#listenToRoot)
    )
  }

  destroy() {
    this.#listeners.dispose()
    this.#resetCaretNavigation()
  }

  #syncLabel = ({ editorState }) => {
    const root = this.#editor.getRootElement()
    if (root && root.ownerDocument.activeElement === root) {
      editorState.read(() => this.#updateExposedLabel($getSelection()))
    } else {
      this.#resetCaretNavigation()
    }
  }

  #updateExposedLabel(selection) {
    const attachment = $selectedCustomAttachment(selection) || $customAttachmentNearCaret(selection)
    if (attachment) {
      this.#exposeAttachmentLabel(attachment)
    } else {
      this.#restoreActiveLabel()
    }
  }

  #exposeAttachmentLabel(attachment) {
    const element = this.#editor.getElementByKey(attachment.getKey())
    const hasVisibleLabel = Boolean(element && visibleAttachmentLabelRange(element))

    // The avatar would interrupt the surrounding text when a screen reader reads the whole line.
    if (!element || (hasVisibleLabel && !this.#navigatingHorizontally)) {
      this.#restoreActiveLabel()
    } else if (element !== this.#activeLabel?.element) {
      this.#restoreActiveLabel()
      attachment.exposeLabel(element)
      this.#activeLabel = { element, attachment, hasVisibleLabel }
    }
  }

  #restoreActiveLabel() {
    if (this.#activeLabel) {
      const { attachment, element } = this.#activeLabel
      attachment.restoreLabel(element)
      this.#activeLabel = null
    }
  }

  #listenToRoot = (root) => {
    if (root) {
      // Handling blur as a Lexical command would start an update that can reclaim focus.
      return mergeRegister(
        registerEventListener(root, "keydown", this.#trackArrowNavigation, true),
        registerEventListener(root, "pointerdown", this.#stopHorizontalNavigation, true),
        registerEventListener(root, "blur", this.#resetCaretNavigation)
      )
    }
  }

  #trackArrowNavigation = (event) => {
    if (!event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      this.#navigatingHorizontally = true
    } else {
      this.#stopHorizontalNavigation()
    }
  }

  #stopHorizontalNavigation = () => {
    this.#navigatingHorizontally = false
    if (this.#activeLabel?.hasVisibleLabel) this.#restoreActiveLabel()
  }

  #resetCaretNavigation = () => {
    this.#navigatingHorizontally = false
    this.#restoreActiveLabel()
  }
}

function $selectedCustomAttachment(selection) {
  if ($isNodeSelection(selection)) {
    const nodes = selection.getNodes()
    if (nodes.length === 1 && $isCustomActionTextAttachmentNode(nodes[0])) {
      return nodes[0]
    } else {
      return null
    }
  } else {
    return null
  }
}

// Screen readers need the label one character early to announce it as the caret
// crosses the figure.
function $customAttachmentNearCaret(selection) {
  if ($isRangeSelection(selection) && selection.isCollapsed()) {
    const anchor = selection.anchor
    const anchorNode = anchor.getNode()
    const candidates = []

    if (anchor.type === "text") {
      const toEnd = anchorNode.getTextContentSize() - anchor.offset
      if (toEnd <= 1) candidates.push({ node: anchorNode.getNextSibling(), distance: toEnd })
      if (anchor.offset <= 1) candidates.push({ node: anchorNode.getPreviousSibling(), distance: anchor.offset })
    } else {
      candidates.push({ node: anchorNode.getChildAtIndex(anchor.offset), distance: 0 })
      candidates.push({ node: anchorNode.getChildAtIndex(anchor.offset - 1), distance: 0 })
    }

    const nearest = candidates
      .filter(({ node }) => $isCustomActionTextAttachmentNode(node))
      .sort((a, b) => a.distance - b.distance)[0]

    return nearest?.node ?? null
  } else {
    return null
  }
}
