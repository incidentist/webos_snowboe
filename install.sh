#!/bin/sh
# Install the packaged .ipk on the TouchPad and open its card.
# Over Wi-Fi by default (../tools/touchpad/tp); USB=1 ./install.sh uses novacom and the Palm SDK instead.
# Pass launch params as $1, e.g. ./install.sh '{"room":"Kitchen"}'
set -e
cd "$(dirname "$0")"
IPK=$(ls package/io.github.incidentist.onsno_*.ipk)
if [ -z "$USB" ]; then
  exec ../tools/touchpad/tp deploy "$IPK" "${1:-{\}}"
fi
JAR=../vvvvvv-port/toolchain/webOS-SDK-Redux/0.5/share/jars/webos-tools.jar
/opt/homebrew/bin/java -Dpalm.command=palm-launch -jar $JAR --close io.github.incidentist.onsno 2>/dev/null || true
/opt/homebrew/bin/java -Dpalm.command=palm-install -jar $JAR "$IPK"
/opt/homebrew/bin/java -Dpalm.command=palm-launch -jar $JAR ${1:+--params "$1"} io.github.incidentist.onsno
