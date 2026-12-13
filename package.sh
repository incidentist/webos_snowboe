#!/bin/sh
# Build package/io.github.incidentist.onsno_<version>_all.ipk from app/.
set -e
cd "$(dirname "$0")"
JAR=../vvvvvv-port/toolchain/webOS-SDK-Redux/0.5/share/jars/webos-tools.jar
rm -rf package && mkdir package
/opt/homebrew/bin/java -Dpalm.command=palm-package -jar $JAR --outdir=package app service package-info
ls package
