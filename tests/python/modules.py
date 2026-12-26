import asyncio, bz2, concurrent.futures, datetime, decimal, errno, hashlib, json, lzma, os, socket, sqlite3, struct, sys, tempfile, zlib

text = ("the same text again and again " * 500).encode()
for module in (zlib, bz2, lzma):
    assert module.decompress(module.compress(text)) == text, module
print(zlib.crc32(text), hashlib.sha256(text).hexdigest(), hashlib.blake2b(text).hexdigest()[:20])
print(sys.platform, os.name, sys.version_info[:2], os.uname().machine, sys.maxunicode)
print(2 ** 200 % 10 ** 30, 0.1 + 0.2, decimal.Decimal(1) / 7, struct.pack("<qd", -5, 2.5))
print(sorted(errno.errorcode.items()), os.strerror(errno.EHOSTDOWN))
print(datetime.datetime(2026, 1, 2, tzinfo=datetime.UTC).isoformat(), json.dumps({"é": [1, None, 2.5]}))

with tempfile.TemporaryDirectory() as directory:
    database = sqlite3.connect(os.path.join(directory, "test.db"))
    database.execute("create virtual table notes using fts5(body)")
    database.executemany("insert into notes values (?)", [("first note",), ("second one",)])
    database.commit()
    print(database.execute("select body from notes where notes match 'second'").fetchall(), sorted(os.listdir(directory)))
    database.close()

with concurrent.futures.ThreadPoolExecutor(4) as pool:
    print(list(pool.map(lambda n: n * n, range(8))))


with socket.socket() as unused:
    unused.bind(("127.0.0.1", 0))
    with socket.socket() as client:
        print(client.connect_ex(unused.getsockname()))


async def talk():
    async def answer(reader, writer):
        writer.write((await reader.readline()).upper())
        writer.close()

    server = await asyncio.start_server(answer, "127.0.0.1", 0)
    reader, writer = await asyncio.open_connection(*server.sockets[0].getsockname())
    writer.write(b"over a socket\n")
    print(await reader.read())
    process = await asyncio.create_subprocess_shell("cat", stdin=-1, stdout=-1)
    print(await process.communicate(b"through a process"))


asyncio.run(talk())
