class Embed
  include ActiveModel::Model
  include GlobalID::Identification
  include ActionText::Attachable

  attr_accessor :id

  def self.find(id)
    new(id: id)
  end

  def to_editor_content_attachment_partial_path
    "embeds/editor"
  end
end
