set -e
image=$1
saved=$2
history=$3
db=/lib/apk/db
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

save() {
  mkdir -p "$saved"
  cp "$image/lib/apk/db/installed" "$image/etc/apk/world" "$saved"
  cp "$image/usr/lib/kw-image" "$saved/image"
}

busybox cmp -s "$image/usr/lib/kw-image" "$saved/image" && exit
if busybox cmp -s "$image/lib/apk/db/installed" $db/installed || { [ ! -e "$saved/image" ] && [ ! -s "$history" ]; }; then
  save
  exit
fi
[ -e "$saved/image" ] && old=$saved || { old=$work/old; mkdir "$old"; cp "$image/lib/apk/db/installed" "$image/etc/apk/world" "$old"; }

awk '
  BEGIN { RS = ""; FS = "\n"; ORS = "\n\n" }
  FNR == 1 { file++ }
  { name = checksum = ""; for (i = 1; i <= NF; i++) { if ($i ~ /^P:/) name = $i; if ($i ~ /^C:/) checksum = $i } }
  file == 1 { old[name] = checksum }
  file == 2 { present[name] = 1; if (old[name] != checksum) { own[name] = 1; print } }
  file == 3 && !(name in own) && ((name in present) || !(name in old)) { print }
' "$old/installed" $db/installed "$image/lib/apk/db/installed" > "$work/installed"
{ cat /etc/apk/world; grep -vxFf "$old/world" "$image/etc/apk/world" || true; } | sort -u > "$work/world"
cat "$image/lib/apk/db/triggers" $db/triggers | sort -u > "$work/triggers"
mkdir "$work/scripts"
for scripts in "$image/lib/apk/db/scripts.tar.gz" $db/scripts.tar.gz; do tar -xzf "$scripts" -C "$work/scripts"; done
(cd "$work/scripts" && tar -czf ../scripts.tar.gz *)

cp "$work/installed" "$work/triggers" "$work/scripts.tar.gz" $db
cp "$work/world" /etc/apk/world
save
/etc/apk/commit_hooks.d/native-programs post-commit
