FROM node:26-alpine AS site
COPY build.mjs /build.mjs
COPY --from=web proxied-hosts.json /proxied-hosts.json
COPY --from=out site /site
RUN node /build.mjs /site /proxied-hosts.json /proxied-hosts.caddy

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=site /proxied-hosts.caddy /etc/caddy/proxied-hosts.caddy
RUN caddy validate --config /etc/caddy/Caddyfile
COPY --from=out image.erofs /srv/files/image.erofs
COPY --from=site /site /srv
