#!/bin/sh
# The night's one command: builds the page and the bridge if they are not built, then runs the bridge with the page and a
# recording, and keeps the Mac awake while it runs. More options go to the bridge: ./show.sh --player 6
set -e
cd "$(dirname "$0")"
JAVA_HOME=$(/usr/libexec/java_home -v 17)
export JAVA_HOME
[ -d ../node_modules ] || (cd .. && npm ci)
[ -f ../dist/visualizer.js ] || (cd .. && npm run build)
[ -x build/install/bridge/bin/bridge ] || ./gradlew installDist
exec caffeinate -dims build/install/bridge/bin/bridge run --page .. \
  --record "$HOME/.aphex-live/recordings/$(date +%Y-%m-%d_%H-%M-%S).jsonl" "$@"
