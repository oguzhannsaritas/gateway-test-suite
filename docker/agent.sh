#!/bin/sh
# Connects this container to Jenkins as the agent $AGENT_NAME.
set -eu
until [ -s /agent-key/secret ] && node -e '
  fetch(process.argv[1]).then(async (response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    require("node:fs").writeFileSync("/tmp/agent.jar", Buffer.from(await response.arrayBuffer()));
  }).catch(() => process.exit(1));
' "${JENKINS_ADDRESS}jnlpJars/agent.jar"; do echo 'Waiting for Jenkins'; sleep 3; done
exec java -jar /tmp/agent.jar -url "$JENKINS_ADDRESS" -name "$AGENT_NAME" \
  -secret @/agent-key/secret -webSocket -workDir /home/node/agent
