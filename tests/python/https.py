import asyncio
import socket
import ssl
import urllib.request

with urllib.request.urlopen('https://pypi.org/simple/six/') as response:
    print(response.status, len(response.read()) > 1000)


async def ask():
    reader, writer = await asyncio.open_connection('pypi.org', 443, ssl=True)
    writer.write(b'GET /simple/six/ HTTP/1.1\r\nHost: pypi.org\r\nConnection: close\r\n\r\n')
    status = (await reader.readline())[:12].decode()
    print(status, len(await reader.read()) > 1000)
    writer.close()
    await writer.wait_closed()


asyncio.run(ask())

server = socket.create_server(('127.0.0.1', 0))
client = socket.create_connection(server.getsockname())
try:
    ssl.create_default_context().wrap_socket(client, server_hostname='localhost')
except ssl.SSLError:
    print('refused')
