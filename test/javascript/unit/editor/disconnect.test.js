import { afterEach, describe, expect, test } from "vitest"
import { createTestEditor, destroyTestEditor } from "../helpers/editor_helper"

let editorElement

afterEach(async () => {
  await destroyTestEditor(editorElement)
})

describe("disconnecting", () => {
  test("removes the editable content even when reading the value fails", async () => {
    editorElement = await createTestEditor({ value: "<p>written</p>" })
    editorElement.sanitizer.sanitize = () => { throw new Error("unreadable") }
    editorElement.cachedValue = null
    const content = editorElement.editorContentElement

    const errors = []
    const noteError = (event) => {
      errors.push(event.error?.message)
      event.preventDefault()
    }
    window.addEventListener("error", noteError)
    try {
      editorElement.remove()
    } finally {
      window.removeEventListener("error", noteError)
    }

    expect(errors).toEqual([ "unreadable" ])
    expect(editorElement.editorContentElement).toBeNull()
    expect(editorElement.contains(content)).toBe(false)
  })
})
