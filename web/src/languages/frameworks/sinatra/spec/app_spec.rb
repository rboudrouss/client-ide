ENV["APP_ENV"] = "test"
require_relative "../app"
require "rack/test"

RSpec.describe "the messages" do
  include Rack::Test::Methods

  let(:app) { Sinatra::Application }

  it "are listed" do
    get "/"
    expect(last_response.body).to include("Hello from Sinatra")
  end
end
