require "application_system_test_case"

# The editor → save → render → re-edit round trip AGENTS.md requires for a change to
# clipboard deserialization, driven by a crafted application/x-lexical-editor payload.
# Two properties, at two different hops.
#
# The security one lands before the save: a crafted text node carrying a fixed-position
# overlay style (position/z-index/background-image) renders that style on the live span
# when the lexical payload is trusted verbatim. The clipboard policy reduces a pasted
# text node's style to the admitted highlight colors, so no element becomes an overlay.
#
# The round trip is the regression half. A genuine attachment pasted in the same payload
# still has to survive Action Text: the saved value, the attachable resolved from its
# sgid on the rendered page, and the re-inflated document on re-edit.
class LexicalPastePolicyRoundTripTest < ApplicationSystemTestCase
  OVERLAY_STYLE = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483647;background-image:url(https://attacker.test/x.png)".freeze

  test "a crafted overlay style is stripped and a genuine attachment still round-trips" do
    person = people(:james)

    visit edit_post_path(posts(:empty))
    wait_for_editor

    find_editor.paste "", lexical: policy_payload(person)
    find_editor.flush_lexical_updates

    assert_text "clickjack"
    assert_no_fixed_overlay_in_editor
    assert_mention_in_editor(person)

    click_on "Update Post"

    within "article.post" do
      assert_selector %(action-text-attachment[sgid][content-type="#{person.content_type}"] bc-mention[gid="#{person.to_gid}"]), text: person.name
    end
    assert_no_fixed_overlay_on_page

    click_on "Edit this post"
    wait_for_editor

    assert_mention_in_editor(person)
  end

  private
    def policy_payload(person)
      {
        namespace: "Lexxy",
        nodes: [
          {
            type: "paragraph",
            version: 1,
            children: [ {
              type: "text",
              version: 1,
              text: "clickjack",
              detail: 0,
              format: 0,
              mode: "normal",
              style: OVERLAY_STYLE
            } ]
          },
          {
            type: "custom_action_text_attachment",
            version: 1,
            sgid: person.attachable_sgid,
            contentType: person.content_type,
            innerHtml: %(<bc-mention gid="#{person.to_gid}">#{person.name}</bc-mention>)
          }
        ]
      }
    end

    def assert_mention_in_editor(person)
      within find_editor.content_element do
        assert_selector "action-text-attachment[content-type='#{person.content_type}']", text: person.name, visible: :all
      end
    end

    def assert_no_fixed_overlay_in_editor
      assert_equal 0, fixed_position_count(find_editor.content_element),
        "a pasted text node rendered as a fixed-position overlay"
    end

    def assert_no_fixed_overlay_on_page
      count = page.evaluate_script <<~JS
        Array.from(document.querySelectorAll("article.post *")).filter((el) => getComputedStyle(el).position === "fixed").length
      JS
      assert_equal 0, count
    end

    def fixed_position_count(scope)
      scope.evaluate_script <<~JS
        Array.from(this.querySelectorAll("*")).filter((el) => getComputedStyle(el).position === "fixed").length
      JS
    end
end
