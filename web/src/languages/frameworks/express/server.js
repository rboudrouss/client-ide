import express from 'express';

const app = express();
const messages = ['Hello from Express'];

app.use(express.urlencoded());

app.get('/', (request, response) => {
  const items = messages.map((message) => `<li>${message.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</li>`);
  response.send(`<h1>Messages</h1><ul>${items.join('')}</ul><form method="post"><input name="message" autofocus><button>Send</button></form>`);
});

app.post('/', (request, response) => {
  messages.push(request.body.message);
  response.redirect('/');
});

app.listen(3000, () => console.log('http://localhost:3000'));
