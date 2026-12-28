port=$1
number=$2
flags=$3
exec /usr/lib/client-ide/wlandr --link "vsock:2:$port" --link-on-demand --buffers kwshm $flags \
  --xwayland /usr/bin/xwayland-satellite --lodpi --xwayland-display "$number" --display "wayland-$number"
