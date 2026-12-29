# Open House in containers. compose.yaml beside this file builds them and starts them (docs/deploy.md).
#
#   site     the site and its database's tables, on Node alone
#   run      built on the first, with what a run needs: Python, uv and Claude Code
#   proxy    Caddy, which gets the certificate for https by itself
#
# No image of these is published. You build your own, and sign in to Claude Code with your own plan or key.
# None runs as root, and no secret can get in: each COPY names what it takes, and nothing here takes data/.

FROM node:24-trixie-slim AS site
WORKDIR /opt/open-house
COPY site/package.json site/
COPY site/host site/host
COPY site/worker site/worker
COPY site/migrations site/migrations
COPY site/postcodes site/postcodes
RUN install -d -o node -g node -m 700 /data
ENV HOUSE_DATA=/data HOUSE_LISTEN=0.0.0.0:8787
USER node
ENTRYPOINT ["node", "site/host/serve.mjs"]


FROM site AS run
USER root
# Claude Code comes from Anthropic's own packages, whose key has to be the one that https://code.claude.com/docs/en/setup names.
RUN set -eu; export GNUPGHOME=/tmp/gnupg; install -d -m 700 $GNUPGHOME; \
    apt-get update -q; apt-get install -qy --no-install-recommends ca-certificates curl gnupg python3 tzdata; \
    install -d /etc/apt/keyrings; curl -fsSL https://downloads.claude.ai/keys/claude-code.asc -o /etc/apt/keyrings/claude-code.asc; \
    gpg --batch --with-colons --show-keys /etc/apt/keyrings/claude-code.asc | grep -q '^fpr:*31DDDE24DDFAB679F42D7BD2BAA929FF1A7ECACE:'; \
    echo "deb [signed-by=/etc/apt/keyrings/claude-code.asc] https://downloads.claude.ai/claude-code/apt/stable stable main" > /etc/apt/sources.list.d/claude-code.list; \
    apt-get update -q; apt-get install -qy --no-install-recommends claude-code; \
    rm -rf /tmp/* /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
COPY pyproject.toml uv.lock ROUTINE.md ./
COPY .claude/settings.json .claude/
COPY .claude/agents .claude/agents
COPY .claude/hooks .claude/hooks
COPY house house
COPY schema schema
COPY config/context.md config/
COPY deploy/run.py deploy/daily.sh deploy/
# The code and its packages belong to root, so a run cannot change what it runs. It writes in out/ and in its own home.
ENV HOME=/var/lib/open-house-run UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_DOWNLOADS=never UV_NO_CACHE=1 DISABLE_AUTOUPDATER=1
RUN uv sync --locked --no-dev && uv run --no-sync python -m compileall -q house && install -d -o node -g node -m 700 out $HOME
ENV UV_NO_SYNC=1 TZ=Europe/Brussels RUN_AT=08:07
USER node
ENTRYPOINT []
CMD ["deploy/daily.sh"]


FROM caddy:2-alpine AS proxy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
RUN chown -R 1000:1000 /data /config
USER 1000:1000
