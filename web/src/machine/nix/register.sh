set -e
mkdir -p "$1" /nix/var/nix/gcroots/client-ide "$NIX_CACHE_HOME"
ln -sfn "$1" /nix/var/nix/gcroots/client-ide/
nix-store --load-db
/usr/bin/python3 - "$1" "$2" "$NIX_CACHE_HOME/fetcher-cache-v4.sqlite" <<'PYTHON'
import json, os, sqlite3, sys, time
path, revision, cache = sys.argv[1:]
database = sqlite3.connect(cache)
database.execute("create table if not exists Cache (domain text not null, key text not null, value text not null, timestamp integer not null, primary key (domain, key))")
key = {"fingerprint": revision, "method": "nar", "name": "source", "path": "/", "store": "/nix/store"}
encode = lambda value: json.dumps(value, separators=(",", ":"))
database.execute("insert or replace into Cache values ('fetchToStore', ?, ?, ?)", (encode(key), encode({"storePath": os.path.basename(path)}), int(time.time())))
database.commit()
PYTHON
