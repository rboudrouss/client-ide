FROM node:26-alpine AS site
COPY build.mjs /build.mjs
COPY --from=web proxied-hosts.json /proxied-hosts.json
COPY --from=out site /site
RUN node /build.mjs /site /proxied-hosts.json /proxied-hosts.caddy

FROM node:26-alpine
COPY --from=caddy:2-alpine /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=site /proxied-hosts.caddy /etc/caddy/proxied-hosts.caddy
RUN caddy validate --config /etc/caddy/Caddyfile
COPY --from=out server/server.cjs /server.cjs
COPY --from=out wasm /srv/wasm
COPY --from=out image.erofs /srv/files/image.erofs
COPY --from=site /site /srv
CMD ["node", "/server.cjs", "/data/shares", "caddy", "run", "--config", "/etc/caddy/Caddyfile"]
