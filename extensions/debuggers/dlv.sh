#!/bin/sh
[ -x /usr/bin/dlv ] || apk add delve >&2
GOARCH=arm64 exec /usr/bin/dlv --only-same-user=false "$@"
