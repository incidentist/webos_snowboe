# onsno

Enyo 1 web app for the HP TouchPad (webOS CE 3.2.0), id `io.github.incidentist.onsno`.
v0.1.0 is a full-screen `WebView` pointed at https://play.sonos.com/ with Back / Home / Reload.

- `./package.sh` builds `package/*.ipk` (Redux 0.5 SDK jar), `./install.sh` installs and launches it.
- `tools/screenshot.sh out.png` grabs the device screen; `tools/make-icon.py` draws the icon.

## Status (2026-12-02): play.sonos.com does not render

The page loads over HTTPS and redirects to `/en-us/login`, but stays blank. The TouchPad's
engine is AppleWebKit/534.6 (2010). `Onsno.probeEngine()` logs on launch that it cannot parse
arrow functions, `let`, `class`, template literals, spread, `?.` or `??`, and has no `Promise`
or `fetch`. The Sonos web app is a Next.js bundle (~2.5 MB of JS) that uses all of these
(thousands of `=>`, ~1400 `?.`), so it dies with a SyntaxError before drawing anything.

## Options

1. Native controller over local UPnP: the five Sonos players answer on `http://<ip>:1400`
   from the TouchPad (verified with curl on the device), and webOS apps have no CORS.
2. Small helper server on a home server (e.g. node-sonos-http-api) with a simple TouchPad UI.
3. Proxy play.sonos.com through a transpiler to ES5 + polyfills (big, slow, fragile).
