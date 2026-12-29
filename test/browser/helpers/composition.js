// Playwright can't drive a real IME, so replay the events a browser sends while a dead key or an
// IME composes, making its edits of the text in between. The order is the one recorded in Safari
// for ´ and then e. Only WebKit replaces the composed text when the composition ends; Firefox
// reports the last input after it. Microtasks run after each event, as they do for native ones.
export async function compose(editor, steps, { cancel = false } = {}) {
  const engine = editor.page.context().browser().browserType().name()

  await editor.content.evaluate(async (content, { steps, cancel, engine }) => {
    const selection = getSelection()
    let composedLength = 0

    const dispatch = async (event) => {
      const proceed = content.dispatchEvent(event)
      await new Promise((resolve) => setTimeout(resolve))
      return proceed
    }

    const dispatchComposition = (type, data) => {
      return dispatch(new CompositionEvent(type, { bubbles: true, data }))
    }

    const dispatchInput = (type, inputType, data, { cancelable = false } = {}) => {
      return dispatch(new InputEvent(type, { bubbles: true, cancelable, inputType, data, isComposing: true }))
    }

    const selectComposed = () => {
      if (composedLength > 0) {
        const { focusNode, focusOffset } = selection
        selection.setBaseAndExtent(focusNode, focusOffset - composedLength, focusNode, focusOffset)
      }
    }

    const replaceSelected = (text) => {
      if (selection.focusNode.nodeType !== Node.TEXT_NODE) {
        const node = document.createTextNode("")
        selection.getRangeAt(0).insertNode(node)
        selection.collapse(node, 0)
      }

      const { focusNode, anchorOffset, focusOffset } = selection
      const start = Math.min(anchorOffset, focusOffset)
      focusNode.replaceData(start, Math.abs(focusOffset - anchorOffset), text)
      selection.collapse(focusNode, start + text.length)
      composedLength = text.length
    }

    const replaceComposed = async (inputType, text) => {
      selectComposed()
      await dispatchInput("beforeinput", inputType, text)
      replaceSelected(text ?? "")
      await dispatchInput("input", inputType, text)
    }

    await dispatchComposition("compositionstart", "")

    for (const text of steps) {
      await dispatchComposition("compositionupdate", text)
      await replaceComposed("insertCompositionText", text)
    }

    let committed = steps.at(-1)
    if (cancel) committed = ""

    if (engine === "webkit") {
      await replaceComposed("deleteCompositionText", null)
      if (!cancel && await dispatchInput("beforeinput", "insertFromComposition", committed, { cancelable: true })) replaceSelected(committed)
    } else if (cancel) {
      await replaceComposed("insertCompositionText", "")
    }

    await dispatchComposition("compositionend", committed)
    if (engine === "firefox") await dispatchInput("input", "insertCompositionText", committed)
  }, { steps, cancel, engine })

  await editor.flush()
}
