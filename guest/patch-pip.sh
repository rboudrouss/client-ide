#!/bin/sh
# Wheels for every platform come first, then those of Alpine's Python, which the native one does not find by itself.
set -e
replace() {
  sed -i "s@$2@$3@" "$1"
  grep -qF "$3" "$1"
}
cd /usr/lib/python3*/site-packages/pip
replace _vendor/packaging/_musllinux.py '_get_musl_version(sys.executable)' '_get_musl_version("/usr/bin/python3")'
replace _vendor/packaging/tags.py '^_32_BIT_INTERPRETER = .*' '_32_BIT_INTERPRETER = False'
replace _internal/utils/compatibility_tags.py '^    return supported$' '    return sorted(supported, key=lambda tag: tag.platform != "any")'
/usr/bin/python3 -m compileall -q _vendor/packaging _internal/utils
