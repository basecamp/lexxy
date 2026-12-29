import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { $getRoot, defineExtension } from "lexical"
import Lexxy from "src/config/lexxy"
import LexxyExtension from "src/extensions/lexxy_extension"
import { createTestEditor, destroyTestEditor } from "../helpers/editor_helper"

const hostHandler = vi.fn()

class ErrorHandlingExtension extends LexxyExtension {
  get enabled() {
    return this.editorConfig.get("handlesErrors") === true
  }

  get lexicalExtension() {
    return defineExtension({ name: "test/error-handling", onError: (error) => hostHandler(error.message) })
  }
}

let previousExtensions, previousReportError, reported, element

beforeAll(() => {
  previousExtensions = Lexxy.global.get("extensions")
  Lexxy.configure({ global: { extensions: [ ErrorHandlingExtension ] }, handling: { handlesErrors: true } })
})

afterAll(() => {
  Lexxy.configure({ global: { extensions: previousExtensions } })
})

beforeEach(() => {
  reported = []
  previousReportError = globalThis.reportError
  globalThis.reportError = (error) => reported.push(error.message)
})

afterEach(async () => {
  globalThis.reportError = previousReportError
  hostHandler.mockClear()
  await destroyTestEditor(element)
})

function failToUpdate() {
  element.editor.update(() => {
    $getRoot().clear()
    throw new Error("failed update")
  }, { discrete: true })
}

test("a failed update is reported, and leaves the content as it was", async () => {
  element = await createTestEditor({ value: "<p>kept</p>" })
  failToUpdate()

  expect(reported).toEqual([ "failed update" ])
  expect(element.value).toContain("kept")
})

test("a host's own error handler replaces the default", async () => {
  element = await createTestEditor({ value: "<p>kept</p>", attributes: { preset: "handling" } })
  failToUpdate()

  expect(hostHandler).toHaveBeenCalledWith("failed update")
  expect(reported).toEqual([])
})
