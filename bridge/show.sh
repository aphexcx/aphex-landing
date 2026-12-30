#!/bin/sh
# The night's one command: builds the page and the bridge from what is checked out (seconds, no internet needed), runs the
# bridge with the page and a recording, and keeps the Mac awake meanwhile. Options go to the bridge. With the lights, the Mac's
# Wi-Fi on the node's own network (README.md, "The network on the night"): ./show.sh --lights 192.168.4.1
set -e
cd "$(dirname "$0")"
JAVA_HOME=$(/usr/libexec/java_home -v 17)
export JAVA_HOME
[ -d ../node_modules ] || (cd .. && npm ci)
(cd .. && npm run --silent build)
./gradlew -q installDist
exec caffeinate -dims build/install/bridge/bin/bridge run --page .. \
  --record "$HOME/.aphex-live/recordings/$(date +%Y-%m-%d_%H-%M-%S).jsonl" "$@"
