#!/bin/sh
# Wheels for every platform come first, then those of Alpine's Python, which the native one does not find by itself.
# The versions built into the native Python are preferred to newer ones, even when their only wheels are for glibc, whose extensions are not used.
# Virtual environments get the same pip.
set -e
built_in=$(sed 's/.*/"&"/' /opt/wasm/guest/python-packages | paste -sd ,)
replace() {
  sed -i "s@$2@$3@" "$1"
  grep -qF "$(printf "$3")" "$1"
}
patch_pip() {
  replace _vendor/packaging/_musllinux.py '_get_musl_version(sys.executable)' '_get_musl_version("/usr/bin/python3")'
  replace _vendor/packaging/tags.py '^_32_BIT_INTERPRETER = .*' '_32_BIT_INTERPRETER = False'
  replace _internal/utils/compatibility_tags.py '^    return supported$' '    return sorted(supported, key=lambda tag: tag.platform != "any")'
  replace _internal/models/wheel.py '^        self\.version = str(_version)$' "&\n        if f\"{self.name}-{self.version}\" in {$built_in}:\n            self.file_tags |= {Tag(tag.interpreter, tag.abi, \"musllinux_1_1_aarch64\") for tag in self.file_tags if tag.platform.startswith(\"manylinux\") and tag.platform.endswith(\"_aarch64\")}"
  replace _internal/index/package_finder.py '^            candidate\.version,$' "            f\"{canonicalize_name(candidate.name)}-{candidate.version}\" in {$built_in},\n            candidate.version,"
}
cd /usr/lib/python3*/site-packages/pip
patch_pip
/usr/bin/python3 -m compileall -q _vendor/packaging _internal/utils _internal/index _internal/models
for name in pip pip3; do
  sed '1s@.*@#!/opt/wasm/bin/python3@' /usr/bin/pip3 > /usr/local/bin/$name
  chmod 755 /usr/local/bin/$name
done

wheel=$(echo /usr/lib/python3*/ensurepip/_bundled/pip-*.whl)
content=$(mktemp -d)
/usr/bin/python3 -m zipfile -e "$wheel" "$content"
cd "$content/pip"
patch_pip
cd "$content"
rm "$wheel"
/usr/bin/python3 -m zipfile -c "$wheel" *
cd /
rm -r "$content"
