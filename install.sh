#!/bin/sh
# Install the packaged .ipk on the connected TouchPad and open its card.
set -e
cd "$(dirname "$0")"
JAR=../vvvvvv-port/toolchain/webOS-SDK-Redux/0.5/share/jars/webos-tools.jar
/opt/homebrew/bin/java -Dpalm.command=palm-launch -jar $JAR --close io.github.incidentist.onsno 2>/dev/null || true
/opt/homebrew/bin/java -Dpalm.command=palm-install -jar $JAR package/io.github.incidentist.onsno_*.ipk
/opt/homebrew/bin/java -Dpalm.command=palm-launch -jar $JAR io.github.incidentist.onsno
