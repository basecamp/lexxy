import { readFileSync } from "node:fs"
import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { mockActiveStorageUploads } from "../../helpers/active_storage_mock.js"

test.describe("Aborting an in-flight upload when its attachment is removed", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/attachments.html")
    await page.waitForSelector("lexxy-editor[connected]")
    await page.waitForSelector("lexxy-toolbar[connected]")
  })

  test("trashing an uploading attachment aborts the upload connection", async ({ page, editor }) => {
    await mockActiveStorageUploads(page, { holdFileUploads: true })

    const diskUploadStarted = page.waitForRequest((request) =>
      request.url().includes("/rails/active_storage/disk/") && request.method() === "PUT",
    )

    const abortedRequests = []
    page.on("requestfailed", (request) => {
      if (request.url().includes("/rails/active_storage/disk/")) {
        abortedRequests.push(request)
      }
    })

    await editor.uploadFile("test/fixtures/files/example.png")

    const figure = page.locator("figure.attachment")
    await expect(figure).toBeVisible({ timeout: 10_000 })
    await expect(figure.locator("progress")).toBeVisible()

    await diskUploadStarted

    await figure.locator("img").click()
    await editor.send("Delete")
    await expect(figure).toHaveCount(0)

    await expect.poll(() => abortedRequests.length, { timeout: 10_000 }).toBeGreaterThan(0)
  })

  test("an attachment removed while its blob is being created is restored by undo as uploaded", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page, { delayDirectUploadResponse: true })
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))

    await editor.uploadFile("test/fixtures/files/example.png")

    const figure = page.locator("figure.attachment")
    await expect(figure).toBeVisible({ timeout: 10_000 })

    await figure.locator("img").click()
    await editor.send("Delete")
    await expect(figure).toHaveCount(0)

    const fileStored = page.waitForResponse((response) =>
      response.url().includes("/rails/active_storage/disk/") && response.request().method() === "PUT",
    )
    await calls.releaseDirectUploadResponses()
    await fileStored
    await editor.flush()

    await page.getByRole("button", { name: "Undo" }).click()

    await expect(figure.locator("img")).toHaveAttribute("src", /\/rails\/active_storage\/blobs\//, { timeout: 10_000 })
    await expect(figure.locator("progress")).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test("undoing deletion restarts an aborted upload only until it completes", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page)
    const figure = page.locator("figure.attachment")
    const held = await holdUploads(page, 1)

    await editor.send("Draft")
    await editor.uploadFile("test/fixtures/files/example.png")
    await expect.poll(() => held.length).toBe(1)
    await expect(figure.locator("progress")).toBeVisible()

    const aborted = page.waitForEvent("requestfailed", (request) => request === held[0])
    await figure.locator("img").click()
    await editor.send("Delete")
    await expect(figure).toHaveCount(0)
    await aborted

    await page.getByRole("button", { name: "Undo" }).click()
    await expectUploaded(editor, calls)

    await figure.locator("img").click()
    await editor.send("Delete")
    await expect(figure).toHaveCount(0)
    await page.getByRole("button", { name: "Undo" }).click()
    await expectUploaded(editor, calls)
    expect(calls.blobCreations).toHaveLength(2)
  })

  test("redoing insertion restarts the upload after each undo", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page)
    const held = await holdUploads(page, 2)

    await editor.send("Draft")
    await editor.uploadFile("test/fixtures/files/example.png")

    for (let i = 0; i < 2; i++) {
      await expect.poll(() => held.length).toBe(i + 1)
      const aborted = page.waitForEvent("requestfailed", (request) => request === held[i])
      await page.getByRole("button", { name: "Undo" }).click()
      await expect(page.locator("figure.attachment")).toHaveCount(0)
      await aborted
      await page.getByRole("button", { name: "Redo" }).click()
    }

    await expectUploaded(editor, calls)
    expect(calls.blobCreations).toHaveLength(3)
  })

  test("undoing deletion during blob creation keeps the original upload", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page, { delayDirectUploadResponse: true })
    const figure = page.locator("figure.attachment")

    await editor.send("Draft")
    await editor.uploadFile("test/fixtures/files/example.png")
    await expect.poll(() => calls.blobCreations.length).toBe(1)

    await figure.locator("img").click()
    await editor.send("Delete")
    await expect(figure).toHaveCount(0)
    await page.getByRole("button", { name: "Undo" }).click()
    await expect(figure.locator("progress")).toBeVisible()

    await calls.releaseDirectUploadResponses()
    await expectUploaded(editor, calls)
    expect(calls.blobCreations).toHaveLength(1)
  })

  test("undoing a gallery deletion restarts only the canceled transfer", async ({ page, editor }) => {
    const calls = await mockActiveStorageUploads(page)
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))

    let pending
    let active
    const blobId = (name) => calls.blobCreations.findLastIndex((blob) => blob.filename === name) + 1

    await page.route("**/rails/active_storage/direct_uploads", (route) => {
      if (route.request().postDataJSON().blob.filename === "pending.png" && !pending) {
        pending = route
      } else {
        return route.fallback()
      }
    })
    await page.route("**/rails/active_storage/disk/**", (route) => {
      if (!active && route.request().url().endsWith(`/mock-signed-id-${blobId("active.png")}`)) {
        active = route.request()
      } else {
        return route.fallback()
      }
    })

    const names = [ "active.png", "pending.png", "complete.png" ]
    const buffer = readFileSync("test/fixtures/files/example2.png")
    const figures = editor.content.locator(".attachment-gallery figure.attachment")

    await editor.send("Draft")
    await editor.uploadFile(names.map((name) => ({ name, mimeType: "image/png", buffer })))
    await expect.poll(() => Boolean(pending && active)).toBe(true)
    await expect(figures).toHaveCount(3)
    await expect(figures).toContainText(names)
    await expect(figures.locator("progress")).toHaveCount(2)
    const completed = `mock-sgid-${blobId("complete.png")}`
    await expect.poll(() => editor.value()).toContain(`sgid="${completed}"`)

    const aborted = page.waitForEvent("requestfailed", (request) => request === active)
    await editor.focus()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.press("Delete")
    await expect(figures).toHaveCount(0)
    await aborted

    await page.getByRole("button", { name: "Undo" }).click()
    await expect(figures).toHaveCount(3)
    await expect(figures).toContainText(names)
    await expect(figures.locator("progress")).toHaveCount(1)
    await expect(figures.nth(1).locator("progress")).toBeVisible()
    expect(await editor.locator.evaluate((el) => el.form.checkValidity())).toBe(false)

    await pending.fallback()
    await expect(figures.locator("progress")).toHaveCount(0)
    await expect.poll(() => editor.locator.evaluate((el) => el.form.checkValidity())).toBe(true)
    expect(calls.blobCreations.map((blob) => blob.filename).sort()).toEqual([ ...names, "active.png" ].sort())
    expect(calls.fileUploads).toHaveLength(3)
    expect(await submitAttachments(editor)).toEqual([
      [ "active.png", `mock-sgid-${blobId("active.png")}` ],
      [ "pending.png", `mock-sgid-${blobId("pending.png")}` ],
      [ "complete.png", completed ],
    ])
    expect(errors).toEqual([])
  })
})

async function holdUploads(page, times) {
  const requests = []
  await page.route("**/rails/active_storage/disk/**", (route) => {
    requests.push(route.request())
  }, { times })
  return requests
}

async function expectUploaded(editor, calls) {
  const figure = editor.locator.locator("figure.attachment")
  await expect(figure).toBeVisible()
  await expect(figure.locator("progress")).toHaveCount(0)
  await expect.poll(() => editor.value()).toContain(`sgid="mock-sgid-${calls.blobCreations.length}"`)
  await expect.poll(() => editor.locator.evaluate((el) => el.checkValidity() && el.form.checkValidity())).toBe(true)
  expect(calls.fileUploads).toHaveLength(1)
}

async function submitAttachments(editor) {
  return editor.locator.evaluate((el) => {
    el.setAttribute("name", "body")
    let attachments
    el.form.onsubmit = (event) => {
      event.preventDefault()
      const html = new FormData(el.form).get("body")
      const doc = new DOMParser().parseFromString(html, "text/html")
      attachments = Array.from(doc.querySelectorAll("action-text-attachment"), (node) =>
        [ node.getAttribute("filename"), node.getAttribute("sgid") ]
      )
    }
    el.form.requestSubmit()
    return attachments
  })
}
