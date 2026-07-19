# Headless rendering backend (renderer/) for Render or any Docker host.
# Uses a plain Node base and installs Chromium + its system libraries via
# Playwright, so the browser version always matches the installed package.
FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

# Install renderer dependencies first (better build caching).
COPY renderer/package.json ./renderer/
RUN cd renderer && npm install --omit=dev

# Install Chromium and the OS libraries it needs (matches the installed Playwright).
RUN cd renderer && npx playwright install --with-deps chromium

# App source. The renderer reuses ../assets/detect.js, so copy that too.
COPY assets ./assets
COPY renderer ./renderer

WORKDIR /app/renderer

# Render provides $PORT at runtime; server.js reads it (defaults to 8787 locally).
CMD ["node", "server.js"]
