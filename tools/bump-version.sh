#!/bin/sh
# Set snowboe's version in both places webOS reads it: tools/bump-version.sh 1.0.0
set -e
cd "$(dirname "$0")/.."
V=$1
echo "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "usage: tools/bump-version.sh MAJOR.MINOR.PATCH" >&2; exit 1; }
for f in app/appinfo.json package-info/packageinfo.json; do
  sed -i.bak -E "s/\"version\": \"[^\"]*\"/\"version\": \"$V\"/" "$f" && rm "$f.bak"
done
grep -H '"version"' app/appinfo.json package-info/packageinfo.json
