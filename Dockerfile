FROM oven/bun:1.4.5-alpine

WORKDIR /app

COPY --chown=bun:bun package.json ./
COPY --chown=bun:bun src ./src
COPY --chown=bun:bun memory ./memory

ENV MEMBANK_HOST=0.0.0.0
ENV MEMBANK_PORT=7788
ENV MEMBANK_ROOT=/app/memory

EXPOSE 7788

USER bun

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e 'fetch("http://127.0.0.1:7788/health").then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))'

CMD ["bun", "run", "src/server.js"]
