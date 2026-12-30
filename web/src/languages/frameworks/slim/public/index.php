<?php

use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Message\ServerRequestInterface as Request;
use Slim\Factory\AppFactory;

require __DIR__ . '/../vendor/autoload.php';

$database = new PDO('sqlite:' . __DIR__ . '/../messages.db');
$database->exec('create table if not exists messages (text)');

$app = AppFactory::create();
$app->addErrorMiddleware(true, true, true);

$app->get('/', function (Request $request, Response $response) use ($database) {
    $items = '<li>Hello from Slim</li>';
    foreach ($database->query('select text from messages') as $message) {
        $items .= '<li>' . htmlspecialchars($message['text']) . '</li>';
    }
    $response->getBody()->write("<h1>Messages</h1><ul>$items</ul><form method=\"post\"><input name=\"message\" autofocus><button>Send</button></form>");
    return $response;
});

$app->post('/', function (Request $request, Response $response) use ($database) {
    $database->prepare('insert into messages values (?)')->execute([$request->getParsedBody()['message']]);
    return $response->withHeader('Location', '/')->withStatus(303);
});

$app->run();
