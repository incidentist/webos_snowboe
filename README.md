# onsno

Sonos controller for the HP TouchPad (webOS CE 3.2.0), Enyo 1 web app `io.github.incidentist.onsno`.
It talks to the speakers directly over the LAN with UPnP SOAP on port 1400 (webOS apps have no CORS).

![onsno on the TouchPad](screenshot.png)

- `./package.sh` builds `package/*.ipk` (Redux 0.5 SDK jar), `./install.sh` installs and launches it.
- Launch on a given room: `palm-launch --params '{"room":"Kitchen"}' io.github.incidentist.onsno`.
- `tools/screenshot.sh out.png` grabs the device screen; `tools/make-icon.py` draws the icon.

## How it works

- `app/source/Sonos.js`: ES5 client (XMLHttpRequest + DOMParser). Protocol details follow
  [node-sonos](https://github.com/bencevans/node-sonos) (MIT). ZoneGroupTopology for rooms/groups,
  AVTransport for state/track/transport, RenderingControl / GroupRenderingControl for volume.
- `app/source/Onsno.js`: UI. Polls topology every 15 s, room summaries every 10 s, the selected room every 2 s.
- A web app can't do SSDP discovery, so it starts from a "seed" speaker IP (toolbar, saved in localStorage)
  and remembers every speaker it has seen as fallbacks.

## Why not wrap play.sonos.com (v0.1)

The TouchPad's WebKit 534.6 can't parse ES2015+ (arrow functions, `let`, classes, `?.`, `??`; no Promise or fetch),
and the Sonos web app is a Next.js bundle that uses all of it, so it stays blank.

## Ideas

- Queue view and favorites/playlists (ContentDirectory Browse of `FV:2`, `Q:0`).
- Group/ungroup rooms (AVTransport SetAVTransportURI `x-rincon:<uuid>`, BecomeCoordinatorOfStandaloneGroup).
- Discovery via a webOS node service (SSDP over UDP) instead of a seed IP.
- Exhibition (dock mode) now-playing view, like nowplaying.
- UI reference for a fuller tablet controller: [noson-app](https://github.com/janbar/noson-app) (GPL-3, Qt/QML).
