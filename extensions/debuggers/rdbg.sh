#!/bin/sh
# usage: rdbg.sh DIRECTORY COMMAND...
open="rdbg --open --sock-path=$1/socket --command --"
trap "touch '$1/ended'" EXIT
shift
clear

root=$PWD
until [ -e "$root/Gemfile" ] || [ "$root" = / ]; do root=$(dirname "$root"); done
if [ "$root" = / ]; then
  command -v rdbg > /dev/null || gem install --no-document debug || exit
  $open "$@"
  exit
fi

if ! grep -q '^    debug (' "$root/Gemfile.lock" 2> /dev/null; then
  with_debug=/tmp/client-ide/debug$root
  mkdir -p "$with_debug"
  cp "$root/Gemfile.lock" "$with_debug" 2> /dev/null
  printf 'eval_gemfile "%s"\ngem "debug"\n' "$root/Gemfile" > "$with_debug/Gemfile"
  export BUNDLE_GEMFILE="$with_debug/Gemfile"
fi
bundle check > /dev/null || bundle install || exit
bundle exec $open "$@"
