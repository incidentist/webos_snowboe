#!/bin/sh
# Grab the TouchPad screen to a PNG over Wi-Fi: tools/screenshot.sh out.png [cw|ccw|180]
# Use cw when the TouchPad stands in portrait. See ../tools/touchpad/README.md.
exec "$(dirname "$0")/../../tools/touchpad/tp" screenshot "${1:-screen.png}" ${2:+"$2"}
