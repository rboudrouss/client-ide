export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$HOME/go/bin:$HOME/.local/share/gem/bin:$HOME/.nix-profile/bin:/opt/wasm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export NPM_CONFIG_PREFIX="$HOME/.local"
export PIP_BREAK_SYSTEM_PACKAGES=1
export PIP_DISABLE_PIP_VERSION_CHECK=1
export PIP_NO_COMPILE=0
export GEM_HOME="$HOME/.local/share/gem"
export NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/client-ide.crt
export NIX_SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
export REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt
PS1='\[\e[36m\]\w\[\e[0m\]\$ '
[ -z "$CLIENT_IDE_DEV_SHELL" ] || . "$CLIENT_IDE_DEV_SHELL"
