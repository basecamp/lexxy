import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

// Playwright commits the text as a composition in Firefox. When one ends in a line break, Lexical
// dispatches KEY_ENTER_COMMAND without an event, and Lexxy's handlers throw reading it.
const FIREFOX_SKIP_REASON = "A composition that ends in a line break throws in Firefox"

// page.keyboard.insertText commits the text the way a keyboard or an input method does, with the browser's own
// default action behind it. With the caret inside existing text that default splits the block at a newline.
test.describe("Lines committed inside existing text", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/")
    await page.waitForSelector("lexxy-editor[connected]")
  })

  const cases = {
    "the middle of a paragraph": [ "<p>onetwo</p>", 3, "<p>onea<br>b<br>ctwo</p>" ],
    "the start of a paragraph": [ "<p>onetwo</p>", 0, "<p>a<br>b<br>conetwo</p>" ],
    "the end of a paragraph": [ "<p>onetwo</p>", 6, "<p>onetwoa<br>b<br>c</p>" ],
    "a list item": [ "<ul><li>onetwo</li></ul>", 3, "<ul><li value=\"1\">onea<br>b<br>ctwo</li></ul>" ],
    "a heading": [ "<h2>onetwo</h2>", 3, "<h2>onea<br>b<br>ctwo</h2>" ],
    "bold text": [ "<p><strong>onetwo</strong></p>", 3, "<p><strong>onea</strong><br><strong>b</strong><br><strong>ctwo</strong></p>" ],
  }

  for (const [ place, [ html, offset, expected ] ] of Object.entries(cases)) {
    test(`keeps the lines and the text around them in ${place}`, async ({ page, editor }) => {
      await editor.setValue(html)
      await editor.placeCaretInside("onetwo", offset)
      await page.keyboard.insertText("a\nb\nc")
      await editor.flush()

      expect(await editor.value()).toBe(expected)
    })
  }

  test("keeps lines separated by a carriage return and a newline", async ({ page, editor }) => {
    await editor.setValue("<p>onetwo</p>")
    await editor.placeCaretInside("onetwo", 3)
    await page.keyboard.insertText("a\r\nb")
    await editor.flush()

    expect(await editor.value()).toBe("<p>onea<br>btwo</p>")
  })

  test("keeps a line that ends in a break", async ({ page, editor, browserName }) => {
    test.skip(browserName === "firefox", FIREFOX_SKIP_REASON)

    await editor.setValue("<p>onetwo</p>")
    await editor.placeCaretInside("onetwo", 3)
    await page.keyboard.insertText("a\n")
    await editor.flush()

    expect(await editor.value()).toBe("<p>onea<br>two</p>")
  })

  test("leaves the caret after the inserted lines", async ({ page, editor }) => {
    await editor.setValue("<p>onetwo</p>")
    await editor.placeCaretInside("onetwo", 3)
    await page.keyboard.insertText("a\nb")
    await editor.flush()
    await page.keyboard.insertText("X")
    await editor.flush()

    expect(await editor.value()).toBe("<p>onea<br>bXtwo</p>")
  })

  const undoCases = {
    "several lines": [ "a\nb", "<p>onetwoa<br>b</p>" ],
    "a line break": [ "\n", "<p>onetwo<br><br></p>" ],
    "a paragraph break": [ "\n\n", "<p>onetwo</p><p><br></p>" ],
  }

  for (const [ name, [ text, inserted ] ] of Object.entries(undoCases)) {
    test(`undoes ${name} back to the text before it`, async ({ page, editor, browserName }) => {
      test.skip(browserName === "firefox" && text.endsWith("\n"), FIREFOX_SKIP_REASON)

      await editor.setValue("<p>onetwo</p>")
      await editor.placeCaretInside("onetwo", 6)
      await page.keyboard.insertText(text)
      await editor.flush()
      expect(await editor.value()).toBe(inserted)

      await page.keyboard.press("ControlOrMeta+z")
      await editor.flush()
      expect(await editor.value()).toBe("<p>onetwo</p>")
    })
  }
})
