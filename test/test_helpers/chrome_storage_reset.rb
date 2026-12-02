require "capybara"
require "uri"

module ChromeStorageReset
  private
    def execute_cdp(command, params = {})
      return super unless command == "Storage.clearDataForOrigin" && params[:origin] == "*"

      storage_types = params.fetch(:storageTypes).split(",")
      super("Network.clearBrowserCookies") if storage_types.delete("cookies")

      if storage_types.any?
        visited_origins.each do |origin|
          super(command, origin: origin, storageTypes: storage_types.join(","))
        end
      end
    end

    def visited_origins
      history = execute_cdp("Page.getNavigationHistory")
      history.fetch("entries").filter_map do |entry|
        url = entry.fetch("url")
        URI.parse(url).origin if url.start_with?("http://", "https://")
      end.uniq
    end
end

# ChromeDriver 158 rejects wildcard origins. Remove once Capybara handles the reset.
# https://github.com/teamcapybara/capybara/issues/2865
Capybara::Selenium::Driver::ChromeDriver.prepend(ChromeStorageReset)
