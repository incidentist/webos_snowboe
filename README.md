# snowboe

Sonos controller for the HP TouchPad (webOS CE 3.2.0), Enyo 1 web app `com.binkonomics.snowboe`.
Formerly onsno (`io.github.incidentist.onsno`, renamed 2026-12-14).
It talks to the speakers directly over the LAN with UPnP SOAP on port 1400 (webOS apps have no CORS).

![Home tab](screenshot-home.png) ![System tab](screenshot-system.png) ![Exhibition](screenshot-exhibition.png)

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

## Development

### What you need

- A Mac with Homebrew Java (`/opt/homebrew/bin/java`). `package.sh` and `tools/palm` run the Palm SDK tools from
  `../vvvvvv-port/toolchain/webOS-SDK-Redux/0.5/share/jars/webos-tools.jar`.
- The TouchPad on Wi-Fi with SSH set up for `../tools/touchpad/tp` (see [its README](../tools/touchpad/README.md)).
  Run `../tools/touchpad/tp ping` to check, and `../tools/touchpad/tp find` if its IP changed.
  With a USB cable and novacom instead, put `USB=1` in front of `./install.sh`.
- The code must stay ES5 (no arrow functions, `let`, classes, Promise or fetch): the TouchPad's WebKit is from 2011.

### The loop

1. Edit `app/source/*.js` and `app/source/app.css` (the service is `service/GetCommand.js`).
2. Build the package: `./package.sh`. It writes `package/com.binkonomics.snowboe_<version>_all.ipk`.
3. Install it and open it on the TouchPad: `./install.sh`. This closes the running app, installs, and launches it
   (about 5 seconds). Pass launch params to open somewhere specific, for example `./install.sh '{"room":"Kitchen"}'`
   for that room's System view, or `./install.sh '{"preview":true}'` for the Exhibition screen in a card.
4. Look at it: `tools/screenshot.sh shot.png cw` saves the screen (`cw` when the TouchPad stands in portrait).
   If the screen is off you get an old frame, so wake it first:
   `../tools/touchpad/tp luna palm://com.palm.display/control/setState '{"state":"on"}' returnValue`.
5. Read its logs: `../tools/touchpad/tp jslog com.binkonomics.snowboe` (the app's `console.log` lines and errors).
6. Commit with a message that starts with the version, like `snowboe 0.9.6: custom art in System and Exhibition`.

Things to know when testing:

- Launch params only reach the app on a fresh start, so `install.sh` closes it first. `../tools/touchpad/tp close
  com.binkonomics.snowboe` does the same by hand.
- Settings live in the app's localStorage, which webOS keeps in memory while it runs. Editing the database file
  on the device doesn't take; launch with `{"importSettings": {"snowboe.key": "value"}}` instead.
- Removing the app (`tp remove`) deletes its settings.
- Don't test by starting playback on someone's speakers. Setting a volume to its current value, or pausing a room
  that's already paused, are safe ways to check that commands get through.

### Versions

snowboe uses `MAJOR.MINOR.PATCH`. Bump PATCH for fixes, MINOR for new features, and MAJOR when a release
changes something people rely on (like the app id or where settings are kept).

The version is in two files that must match: `app/appinfo.json` and `package-info/packageinfo.json`.
`tools/bump-version.sh 1.0.0` sets both. Bump before every build you hand to someone else,
so each ipk name says which one it is.

### Releasing

1. Make sure the working tree is clean (`git status`) and everything you want is committed.
2. Bump the version (`tools/bump-version.sh 1.0.0`) and write a few lines of release notes in `NOTES.md`.
3. Build: `./package.sh`.
4. Test that exact package on the TouchPad: `./install.sh`, then check Home, System, the Speakers dialog
   (app menu), saved groups, and Exhibition (on the Touchstone, or `./install.sh '{"preview":true}'`). On a TouchPad without webOS CE's curl, saved groups should simply not appear.
5. Commit and tag: `git commit -am "snowboe 1.0.0"` and `git tag v1.0.0`.
6. Publish the ipk. This repo has no remote yet. Once it's on GitHub, push and attach the package to a release:
   `git push --follow-tags` and
   `gh release create v1.0.0 package/com.binkonomics.snowboe_1.0.0_all.ipk --notes-file NOTES.md`.
   The same ipk can go to webOS homebrew feeds (such as the webOS Archive or a Preware feed) later.

People install the ipk with WebOS Quick Install or Preware, or with `palm-install` from the SDK. To use
snowboe as an Exhibition screen they turn it on in Settings > Exhibition.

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
- UI reference for a fuller tablet controller: [noson-app](https://github.com/janbar/noson-app) (GPL-3, Qt/QML).
