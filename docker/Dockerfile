# The Gateway-TestSuite images. ./kur.sh builds and starts all of them.
#   panel    interface, API and browser recording
#   mongo    MongoDB with the panel's account and the backup script
#   jenkins  Jenkins, ready to run the tests
#   agent    the Jenkins agents that run them

# ── Interface ───────────────────────────────────────────────────────────
FROM node:26-trixie-slim AS client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY vite.config.js index.html tokens.css ./
COPY public public
COPY shared shared
COPY src src
# The interface is built for the path it is opened at (see PANEL_URL).
ARG PANEL_URL
RUN PANEL_URL="$PANEL_URL" npm run build

# ── Node and Chromium, shared by the panel and the agents ───────────────
FROM node:26-trixie-slim AS browser
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
  && npx playwright install --with-deps chromium ffmpeg \
  && apt-get install -y --no-install-recommends ffmpeg \
  && chown -R node:node /ms-playwright \
  && rm -rf /var/lib/apt/lists/* /root/.npm

# ── Panel ───────────────────────────────────────────────────────────────
FROM browser AS panel
ENV NODE_ENV=production
COPY shared shared
COPY bin bin
COPY server server
COPY --from=client /app/dist dist
USER node
EXPOSE 5003
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:5003/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/server.js"]

# ── Jenkins agent ───────────────────────────────────────────────────────
FROM browser AS agent
RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-25-jre-headless golang-go python3 rsync \
  && rm -rf /var/lib/apt/lists/* \
  && cksum package-lock.json | cut -d' ' -f1,2 > node_modules/.gts-lock
ENV GTS_NODE_MODULES=/app/node_modules
COPY playwright.config.js ./
COPY shared shared
COPY bin bin
COPY server server
COPY --chmod=755 docker/agent.sh /usr/local/bin/gateway-agent
USER node
CMD ["gateway-agent"]

# ── Jenkins ─────────────────────────────────────────────────────────────
FROM jenkins/jenkins:lts-jdk25 AS jenkins
ENV JAVA_OPTS=-Djenkins.install.runSetupWizard=false
RUN jenkins-plugin-cli --plugins workflow-aggregator timestamper matrix-auth credentials-binding plain-credentials
USER root
RUN install -d -o jenkins -g jenkins -m 700 /agent-keys/gateway-browser /agent-keys/gateway-backend
USER jenkins
COPY docker/jenkins-init.groovy /usr/share/jenkins/ref/init.groovy.d/gateway-testsuite.groovy.override
COPY Jenkinsfile /usr/share/jenkins/

# ── MongoDB ─────────────────────────────────────────────────────────────
FROM mongo:8.0 AS mongo
COPY docker/mongo-init.js /docker-entrypoint-initdb.d/
COPY --chmod=755 docker/backup.sh /usr/local/bin/backup
