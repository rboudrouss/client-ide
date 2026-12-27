FROM node:26-alpine AS site
COPY compress.mjs /compress.mjs
COPY --from=out site /site
RUN node /compress.mjs /site

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
RUN caddy validate --config /etc/caddy/Caddyfile
COPY --from=out image.erofs /srv/files/image.erofs
COPY --from=site /site /srv
