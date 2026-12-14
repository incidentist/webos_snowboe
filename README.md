# snowboe

Sonos controller for the HP TouchPad (webOS CE 3.2.0), Enyo 1 web app `com.binkonomics.snowboe`.
Formerly onsno (`io.github.incidentist.onsno`, renamed 2026-12-14).
It talks to the speakers directly over the LAN with UPnP SOAP on port 1400 (webOS apps have no CORS).

![Home tab](screenshot-home.png)

- **Home** tab: snowboe presets and your Sonos favorites as tiles. Pick rooms under "Play in", tap a tile.
  If the picked rooms aren't one Sonos group yet, snowboe groups them first (like a preset).
- **Groups** in the room picker: the Sonos app's saved groups (read from the speakers, see below) and rooms
  Sonos has grouped right now (dashed). Without webOS CE's curl the saved groups just don't appear.
  Tapping a group selects all its rooms; unselecting one of those rooms turns the group off and leaves
  the rest selected. The preset editor uses the same picker.
  Albums and playlists replace that room's queue (like the Sonos app's "Play Now"); stations and tracks play directly.
- **Favorite art**: a favorite without art gets a placeholder for its kind (playlist, album, track, radio, line-in,
  TV). Hold a favorite with no art to pick an image from the TouchPad's files; snowboe shows a 300x300 center
  crop of it (served by webOS extractfs). Hold one with a picked image to remove it. Saved in `snowboe.favIcons`.
- **Recently played** (snowboe's own list, since Sonos keeps recents in its cloud): favorites and presets started
  from snowboe, plus any radio/line-in/stream snowboe sees playing in a room while it's open. Queue playback
  started elsewhere isn't recorded (a queue can't be replayed later).
- **Presets** (snowboe's own, saved on the TouchPad): a favorite + the rooms to group (first room leads) + an
  optional volume. Tap "+" to make one, hold a preset to edit or delete it.
- **System** tab: every room with what's playing, transport, group and per-speaker volume.
- **Exhibition**: one screen per group (swipe between them) with art, song, station and a Play/Pause button.
  Enable it in Settings > Exhibition (it was enabled on the device with `addDockModeLaunchPoint`).
  Preview it in a card: `tools/palm launch --params '{"preview":true}' com.binkonomics.snowboe`.

Dev: `./package.sh`, then `./install.sh` installs and launches over Wi-Fi (`USB=1 ./install.sh` for novacom).
`tools/screenshot.sh out.png cw` grabs the screen (cw for portrait). More commands: `../tools/touchpad/tp`, see
[its README](../tools/touchpad/README.md).
Launch on a room's System view: `tools/palm launch --params '{"room":"Kitchen"}' com.binkonomics.snowboe`.

## How it works

- `Sonos.js`: ES5 UPnP client (XMLHttpRequest + DOMParser), protocol details from
  [node-sonos](https://github.com/bencevans/node-sonos) (MIT). Favorites are ContentDirectory `FV:2`;
  radio song comes from `r:streamContent`, the station from GetMediaInfo.
- `Household.js`: finds speakers with no setup. webOS's own Bonjour service (`palm://com.palm.zeroconf/browse`
  and `resolve`, `_sonos._tcp`) gives each speaker's IP and household id; SSDP doesn't work because the
  TouchPad's firewall drops the replies, while mDNS (5353) is let in. Rooms come from whichever speaker
  answers first: the last good one, then every Bonjour-found and previously seen speaker at once, then an IP typed
  in the Speakers dialog (app menu, top-left corner; for networks without multicast). Loads are re-tried every 15 s, at once when a
  speaker appears or Wi-Fi comes back (connectionmanager `getstatus`), and when the card is brought forward.
  Same layering as Home Assistant and SoCo (live discovery + cache + manual host). Shared by the card and
  the Exhibition window (same localStorage).
- `BaseApp.js` is a headless root (`noWindow`) that opens `appview.html` (App: Home/System tabs) or
  `exhibitionview.html` (dock), same pattern as ../nowplaying.

- UPnP on port 1400 is the core for everything (queue, playlists, favorites, playback, volume, like node-sonos
  and SoCo). The TLS service below is only for what UPnP lacks, and each such feature hides when it fails.
- `service/` (`com.binkonomics.snowboe.service`, node): the Sonos app's saved groups are "areas" in
  the speakers' JSON API, `GET https://<speaker>:1443/api/v1/households/<id>/areas` with header
  `X-Sonos-Api-Key: 123e4567-e89b-12d3-a456-426655440000` (no sign-in). The household id is UPnP
  `GetZoneGroupAttributes` `CurrentMuseHouseholdId`. Port 1443 needs TLS 1.2, which WebKit and node
  (OpenSSL 0.9.8) lack, so the service's `get` command runs webOS CE's `/usr/bin/curl` (OpenSSL 1.1,
  from `org.webosarchive.ce-files`). It only allows GETs of `/api/v1/...` on an IP's port 1443.
  The same API also has groups, playback, favorites and playlists.
- `package.sh` builds one ipk from `app/`, `service/` and `package-info/` (packageinfo.json).

## Why not wrap play.sonos.com (v0.1)

The TouchPad's WebKit 534.6 can't parse ES2015+ (arrow functions, `let`, classes, `?.`, `??`; no Promise or fetch),
and the Sonos web app is a Next.js bundle that uses all of it, so it stays blank.

## Ideas

- Queue view (ContentDirectory `Q:0`), Sonos playlists (`SQ:`).
- Exhibition (dock mode) now-playing view, like nowplaying.
- UI reference for a fuller tablet controller: [noson-app](https://github.com/janbar/noson-app) (GPL-3, Qt/QML).
