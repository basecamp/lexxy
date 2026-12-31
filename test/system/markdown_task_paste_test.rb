require "application_system_test_case"

class MarkdownTaskPasteTest < ApplicationSystemTestCase
  test "task markers survive saving and re-editing a pasted Markdown list" do
    visit edit_post_path(posts(:empty))
    find_editor.paste "- [X] Book tickets\n- [ ] Pack"
    find_editor.within_contents { assert_tasks }

    click_on "Update Post"
    assert_tasks

    click_on "Edit this post"
    find_editor.within_contents { assert_tasks }
  end

  private
    def assert_tasks
      assert_selector "ul > li", exact_text: "[x] Book tickets"
      assert_selector "ul > li", exact_text: "[ ] Pack"
    end
end
