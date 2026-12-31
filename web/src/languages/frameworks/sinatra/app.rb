require "sinatra"
require "yaml/store"

STORE = YAML::Store.new("messages.yml")

get "/" do
  @messages = STORE.transaction(true) { STORE.fetch(:messages, []) }
  erb :messages
end

post "/" do
  STORE.transaction { (STORE[:messages] ||= []) << params[:message] }
  redirect "/", 303
end

__END__

@@ messages
<h1>Messages</h1>
<ul>
  <li>Hello from Sinatra</li>
  <% @messages.each do |message| %>
    <li><%= Rack::Utils.escape_html(message) %></li>
  <% end %>
</ul>
<form method="post"><input name="message" autofocus><button>Send</button></form>
