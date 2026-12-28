set -e
directory=$1
shell=$2
mkdir -p "$directory"
rm -f "$directory/environment"
nix print-dev-env --profile "$directory/profile" ".#$shell" > "$directory/shell.new"
mv "$directory/shell.new" "$directory/shell.sh"
if nix-store -qR "$directory/profile" | grep -q -- -libglvnd-; then
  echo 'Adding the OpenGL driver' >&2
  nix build --inputs-from . --out-link "$OPENGL_DRIVER" nixpkgs#mesa
fi
echo 'Running the hook of the shell' >&2
bash -c '. "$1/shell.sh"; env -0 > "$1/environment"' bash "$directory" < /dev/null >&2 || true
[ -f "$directory/environment" ] || bash -c '. <(sed "\$d" "$1/shell.sh"); env -0 > "$1/environment"' bash "$directory" < /dev/null >&2
cat "$directory/environment"
rm "$directory/environment"
