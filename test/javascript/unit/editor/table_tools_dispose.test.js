import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { createTestEditor, destroyTestEditor, tick } from "../helpers/editor_helper"

let editorElement
let unhandledRejections

function onUnhandledRejection(reason) {
  unhandledRejections.push(reason)
}

beforeEach(() => {
  unhandledRejections = []
  process.on("unhandledRejection", onUnhandledRejection)
})

afterEach(async () => {
  process.off("unhandledRejection", onUnhandledRejection)
  await destroyTestEditor(editorElement)
})

describe("table tools during dispose", () => {
  test("does not throw when the editor is removed while a hover update is pending", async () => {
    editorElement = await createTestEditor({ value: "<table><tbody><tr><td>cell</td></tr></tbody></table>" })
    const tableTools = editorElement.querySelector("lexxy-table-tools")
    expect(tableTools).toBeTruthy()

    // A hover update is scheduled for the next animation frame.
    tableTools.dispatchEvent(new FocusEvent("focusout"))
    // The editor is removed before that frame runs, so dispose() clears tableController.
    editorElement.remove()
    await tick()
    await tick()

    expect(unhandledRejections.map((reason) => String(reason))).toEqual([])
  })
})
