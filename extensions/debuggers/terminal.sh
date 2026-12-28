trap 'exit 0' INT TERM
echo "$$ $(tty)" > "$1"
sleep 2147483647 &
wait
