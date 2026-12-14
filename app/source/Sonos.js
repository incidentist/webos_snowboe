// Minimal Sonos local-network client (UPnP SOAP on port 1400), ES5 for the TouchPad's WebKit 534.
// Protocol details follow node-sonos (MIT, github.com/bencevans/node-sonos), rewritten with
// XMLHttpRequest + DOMParser and callbacks. webOS apps have no CORS, so we talk to speakers directly.
var Sonos = {
	timeoutMs: 6000,

	services: {
		AVTransport: "/MediaRenderer/AVTransport/Control",
		RenderingControl: "/MediaRenderer/RenderingControl/Control",
		GroupRenderingControl: "/MediaRenderer/GroupRenderingControl/Control",
		ZoneGroupTopology: "/ZoneGroupTopology/Control",
		ContentDirectory: "/MediaServer/ContentDirectory/Control"
	},

	escapeXml: function(s) {
		return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	},

	parseXml: function(text) {
		return new DOMParser().parseFromString(text, "text/xml");
	},

	// First element with this local name (ignores namespace prefixes), or null.
	find: function(node, localName) {
		var all = node.getElementsByTagName("*");
		for (var i = 0; i < all.length; i++) {
			if (all[i].localName == localName) { return all[i]; }
		}
		return null;
	},

	findAll: function(node, localName) {
		var out = [], all = node.getElementsByTagName("*");
		for (var i = 0; i < all.length; i++) {
			if (all[i].localName == localName) { out.push(all[i]); }
		}
		return out;
	},

	text: function(node, localName) {
		var n = node && Sonos.find(node, localName);
		return n ? n.textContent : "";
	},

	// Call a UPnP action. inCallback(err, responseElement) where responseElement is <u:ActionResponse>.
	call: function(host, service, action, args, inCallback) {
		var urn = "urn:schemas-upnp-org:service:" + service + ":1";
		var body = "<u:" + action + " xmlns:u=\"" + urn + "\">";
		for (var k in args) {
			body += "<" + k + ">" + Sonos.escapeXml(args[k]) + "</" + k + ">";
		}
		body += "</u:" + action + ">";
		var envelope = "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
			"<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">" +
			"<s:Body>" + body + "</s:Body></s:Envelope>";

		var xhr = new XMLHttpRequest(), done = false;
		var finish = function(err, result) {
			if (done) { return; }
			done = true;
			clearTimeout(timer);
			inCallback(err, result);
		};
		var timer = setTimeout(function() { xhr.abort(); finish(new Error(action + " to " + host + " timed out")); }, Sonos.timeoutMs);
		xhr.open("POST", "http://" + host + ":1400" + Sonos.services[service], true);
		xhr.setRequestHeader("SOAPAction", "\"" + urn + "#" + action + "\"");
		xhr.setRequestHeader("Content-Type", "text/xml; charset=\"utf-8\"");
		xhr.onreadystatechange = function() {
			if (xhr.readyState != 4) { return; }
			if (xhr.status != 200) {
				var code = xhr.responseText && xhr.responseText.match(/<errorCode>(\d+)<\/errorCode>/);
				var e = new Error(action + " failed: HTTP " + xhr.status + (code ? " UPnP " + code[1] : ""));
				e.noAnswer = xhr.status == 0;   // the connection dropped; the speaker may still have done it
				e.upnpCode = code ? +code[1] : 0;
				// 800 on AddURIToQueue/SetAVTransportURI: the music service wouldn't hand over the item.
				if (e.upnpCode == 800 && /URI/.test(action)) {
					e.message = "That content is unavailable.";
					e.unavailable = true;
				}
				finish(e);
				return;
			}
			var doc = Sonos.parseXml(xhr.responseText);
			finish(null, Sonos.find(doc, action + "Response") || doc);
		};
		xhr.send(envelope);
	},

	hostFromLocation: function(location) {
		var m = /^http:\/\/([^:\/]+)/.exec(location || "");
		return m ? m[1] : "";
	},

	// Groups (zones) on the household, as seen by any one speaker.
	// inCallback(err, [{id, name, coordinator: {uuid, host, name}, members: [{uuid, host, name}]}])
	// The household id the speakers' JSON API wants (longer than the hhid in Bonjour's TXT record).
	getHouseholdId: function(host, inCallback) {
		Sonos.call(host, "ZoneGroupTopology", "GetZoneGroupAttributes", {}, function(err, res) {
			if (err) { return inCallback(err); }
			inCallback(null, Sonos.text(res, "CurrentMuseHouseholdId"));
		});
	},
	getGroups: function(host, inCallback) {
		Sonos.call(host, "ZoneGroupTopology", "GetZoneGroupState", {}, function(err, res) {
			if (err) { return inCallback(err); }
			var state = Sonos.parseXml(Sonos.text(res, "ZoneGroupState"));
			var groups = [];
			Sonos.findAll(state, "ZoneGroup").forEach(function(g) {
				var coordinatorId = g.getAttribute("Coordinator");
				var group = {id: g.getAttribute("ID"), members: [], coordinator: null};
				for (var i = 0; i < g.childNodes.length; i++) {
					var m = g.childNodes[i];
					// Skip bonded surrounds/subs; they show up as Invisible members.
					if (m.localName != "ZoneGroupMember" || m.getAttribute("Invisible") == "1") { continue; }
					var player = {uuid: m.getAttribute("UUID"), name: m.getAttribute("ZoneName"),
						host: Sonos.hostFromLocation(m.getAttribute("Location"))};
					if (player.uuid == coordinatorId) {
						group.coordinator = player;
						group.members.unshift(player);
					} else {
						group.members.push(player);
					}
				}
				if (!group.coordinator) { return; }
				group.name = group.coordinator.name + (group.members.length > 1 ? " + " + (group.members.length - 1) : "");
				groups.push(group);
			});
			groups.sort(function(a, b) { return a.name < b.name ? -1 : 1; });
			inCallback(null, groups);
		});
	},

	// "PLAYING", "PAUSED_PLAYBACK", "STOPPED", "TRANSITIONING"
	getTransportState: function(host, inCallback) {
		Sonos.call(host, "AVTransport", "GetTransportInfo", {InstanceID: 0}, function(err, res) {
			inCallback(err, res && Sonos.text(res, "CurrentTransportState"));
		});
	},

	// Raw track info. inCallback(err, {title, artist, album, art, position, duration, uri, stream})
	getTrack: function(host, inCallback) {
		Sonos.call(host, "AVTransport", "GetPositionInfo", {InstanceID: 0}, function(err, res) {
			if (err) { return inCallback(err); }
			var track = {position: Sonos.text(res, "RelTime"), duration: Sonos.text(res, "TrackDuration"),
				uri: Sonos.text(res, "TrackURI"), title: "", artist: "", album: "", art: "", stream: ""};
			var meta = Sonos.text(res, "TrackMetaData");
			if (meta && meta != "NOT_IMPLEMENTED") {
				var didl = Sonos.parseXml(meta);
				track.title = Sonos.text(didl, "title");
				track.artist = Sonos.text(didl, "creator");
				track.album = Sonos.text(didl, "album");
				// Radio streams put the current song (ICY StreamTitle) here; title is just the URL's file name.
				track.stream = Sonos.text(didl, "streamContent");
				track.art = Sonos.absoluteUrl(host, Sonos.text(didl, "albumArtURI"));
			}
			inCallback(null, track);
		});
	},

	// The current source, e.g. a radio station. inCallback(err, {title, art, isBroadcast, uri})
	getMedia: function(host, inCallback) {
		Sonos.call(host, "AVTransport", "GetMediaInfo", {InstanceID: 0}, function(err, res) {
			if (err) { return inCallback(err); }
			var media = {uri: Sonos.text(res, "CurrentURI"), title: "", art: "", isBroadcast: false, meta: ""};
			var meta = Sonos.text(res, "CurrentURIMetaData");
			media.meta = meta == "NOT_IMPLEMENTED" ? "" : meta;
			if (meta && meta != "NOT_IMPLEMENTED") {
				var didl = Sonos.parseXml(meta);
				media.title = Sonos.text(didl, "title");
				media.art = Sonos.absoluteUrl(host, Sonos.text(didl, "albumArtURI"));
				media.isBroadcast = Sonos.text(didl, "class").indexOf("audioBroadcast") >= 0;
			}
			inCallback(null, media);
		});
	},

	absoluteUrl: function(host, url) {
		return url && url.charAt(0) == "/" ? "http://" + host + ":1400" + url : (url || "");
	},

	// What a person would call "now playing": track info merged with the station for radio.
	// inCallback(err, {title, artist, album, art, position, duration, uri, isRadio, station})
	getNowPlaying: function(host, inCallback) {
		Sonos.getTrack(host, function(err, track) {
			if (err) { return inCallback(err); }
			var isStream = track.stream !== "" || /^(x-rincon-mp3radio|aac|x-sonosapi-stream|x-sonosapi-radio|x-sonosapi-hls:|hls-radio|x-rincon-stream):/.test(track.uri) ||
				(Sonos.seconds(track.duration) == 0 && /^(http|https|x-rincon-mp3radio|aac):/.test(track.uri));
			if (!isStream) { return inCallback(null, track); }
			Sonos.getMedia(host, function(err, media) {
				if (err || !media.isBroadcast && !track.stream) { return inCallback(null, track); }
				var np = Sonos.parseStreamContent(track.stream);
				np.position = track.position;
				np.duration = track.duration;
				np.uri = track.uri;
				np.isRadio = true;
				np.station = media.title || track.title;
				np.mediaUri = media.uri;
				np.art = track.art || media.art;
				// Between songs (or when stopped) there's no song info, so the station becomes the title.
				if (!np.title) { np.title = np.station; } else { np.album = np.album || np.station; }
				inCallback(null, np);
			});
		});
	},

	// Custom favorite icons picked in snowboe, by favorite URI: {uri: image URL}.
	icons: function() {
		try { return JSON.parse(localStorage.getItem("snowboe.favIcons") || "{}"); } catch (e) { return {}; }
	},
	setIcon: function(uri, url) {
		var icons = Sonos.icons();
		if (url) { icons[uri] = url; } else { delete icons[uri]; }
		localStorage.setItem("snowboe.favIcons", JSON.stringify(icons));
	},
	// A URI without the flags= and sn= parameters, which Sonos changes between a favorite and what's playing.
	uriKey: function(uri) {
		return String(uri || "").replace(/([?&])(flags|sn)=[^&]*/g, "$1").replace(/[?&]+$/, "").replace(/&&+/g, "&").replace(/\?&/, "?");
	},
	// The custom icon for a URI, or "".
	iconFor: function(uri) {
		if (!uri) { return ""; }
		var icons = Sonos.icons(), key = Sonos.uriKey(uri);
		for (var u in icons) { if (Sonos.uriKey(u) == key) { return icons[u]; } }
		return "";
	},
	// The art to show for what's playing: a custom icon for the favorite that's playing, else Sonos's
	// art, else the placeholder for its kind (radio, line-in, TV...). Empty when nothing is playing.
	nowPlayingArt: function(np) {
		var custom = Sonos.iconFor(np.mediaUri) || Sonos.iconFor(np.uri);
		if (custom) { return custom; }
		if (np.art) { return np.art; }
		if (!np.uri) { return ""; }
		return "images/kinds/" + Sonos.artKind({uri: np.mediaUri || np.uri, isRadio: np.isRadio}) + ".png";
	},

	// streamContent is usually "Artist - Title", sometimes "TYPE=SNG|TITLE t|ARTIST a|ALBUM b",
	// or a status like ZPSTR_CONNECTING while the stream starts.
	parseStreamContent: function(s) {
		var out = {title: "", artist: "", album: ""};
		if (!s) { return out; }
		if (/^ZPSTR_/.test(s)) {
			out.artist = {ZPSTR_CONNECTING: "Connecting…", ZPSTR_BUFFERING: "Buffering…"}[s] || "";
			return out;
		}
		if (s.indexOf("TYPE=") == 0 || s.indexOf("|TITLE ") >= 0) {
			s.split("|").forEach(function(part) {
				var m = /^(TITLE|ARTIST|ALBUM) (.*)$/.exec(part);
				if (m) { out[m[1].toLowerCase()] = m[2]; }
			});
			return out;
		}
		var i = s.indexOf(" - ");
		if (i > 0) {
			out.artist = s.slice(0, i);
			out.title = s.slice(i + 3);
		} else {
			out.title = s;
		}
		return out;
	},

	seconds: function(hms) {
		var p = (hms || "").split(":");
		return p.length == 3 ? (parseInt(p[0], 10) * 3600 + parseInt(p[1], 10) * 60 + parseInt(p[2], 10)) || 0 : 0;
	},

	play: function(host, cb) { Sonos.call(host, "AVTransport", "Play", {InstanceID: 0, Speed: 1}, cb || function() {}); },
	pause: function(host, cb) { Sonos.call(host, "AVTransport", "Pause", {InstanceID: 0}, cb || function() {}); },
	next: function(host, cb) { Sonos.call(host, "AVTransport", "Next", {InstanceID: 0}, cb || function() {}); },
	previous: function(host, cb) { Sonos.call(host, "AVTransport", "Previous", {InstanceID: 0}, cb || function() {}); },

	getVolume: function(host, inCallback) {
		Sonos.call(host, "RenderingControl", "GetVolume", {InstanceID: 0, Channel: "Master"}, function(err, res) {
			inCallback(err, res && parseInt(Sonos.text(res, "CurrentVolume"), 10));
		});
	},
	setVolume: function(host, volume, cb) {
		Sonos.call(host, "RenderingControl", "SetVolume", {InstanceID: 0, Channel: "Master", DesiredVolume: Math.round(volume)}, cb || function() {});
	},

	// Group volume must be sent to the coordinator. Snapshot first so relative member levels are kept.
	getGroupVolume: function(coordinatorHost, inCallback) {
		Sonos.call(coordinatorHost, "GroupRenderingControl", "GetGroupVolume", {InstanceID: 0}, function(err, res) {
			inCallback(err, res && parseInt(Sonos.text(res, "CurrentVolume"), 10));
		});
	},
	setGroupVolume: function(coordinatorHost, volume, cb) {
		Sonos.call(coordinatorHost, "GroupRenderingControl", "SnapshotGroupVolume", {InstanceID: 0}, function() {
			Sonos.call(coordinatorHost, "GroupRenderingControl", "SetGroupVolume", {InstanceID: 0, DesiredVolume: Math.round(volume)}, cb || function() {});
		});
	},

	// ---- Favorites ("My Sonos") ----

	// inCallback(err, [{title, uri, meta, art, upnpClass, isContainer, isRadio}])
	// What kind of thing an item is, for placeholder art: playlist, album, track, radio, linein, tv or generic.
	// item: a favorite or recent ({uri, upnpClass?, isRadio?, isContainer?}).
	artKind: function(item) {
		var cls = item.upnpClass || "", uri = item.uri || "";
		if (/^x-sonos-htastream:/.test(uri)) { return "tv"; }
		if (cls.indexOf("linein") >= 0 || /^x-rincon-stream:/.test(uri)) { return "linein"; }
		if (item.isRadio || cls.indexOf("audioBroadcast") >= 0 || /^x-(rincon-mp3radio|sonosapi-stream|sonosapi-radio):/.test(uri)) { return "radio"; }
		if (cls.indexOf("playlistContainer") >= 0 || /^x-rincon-playlist:/.test(uri)) { return "playlist"; }
		if (cls.indexOf("album") >= 0) { return "album"; }
		if (cls.indexOf("musicTrack") >= 0) { return "track"; }
		if (item.isContainer) { return "playlist"; }
		return "generic";
	},
	getFavorites: function(host, inCallback) {
		Sonos.call(host, "ContentDirectory", "Browse", {ObjectID: "FV:2", BrowseFlag: "BrowseDirectChildren",
			Filter: "*", StartingIndex: 0, RequestedCount: 200, SortCriteria: ""}, function(err, res) {
			if (err) { return inCallback(err); }
			var didl = Sonos.parseXml(Sonos.text(res, "Result"));
			var out = [];
			Sonos.findAll(didl, "item").forEach(function(item) {
				// resMD is the DIDL to hand back to the speaker when playing; its class says what it is.
				var meta = Sonos.text(item, "resMD");
				var cls = meta ? Sonos.text(Sonos.parseXml(meta), "class") : "";
				var fav = {title: Sonos.text(item, "title"), uri: Sonos.text(item, "res"), meta: meta, upnpClass: cls,
					art: Sonos.absoluteUrl(host, Sonos.text(item, "albumArtURI"))};
				fav.isContainer = cls.indexOf("object.container") == 0 || /^x-rincon-(cpcontainer|playlist):/.test(fav.uri);
				fav.isRadio = cls.indexOf("audioBroadcast") >= 0;
				out.push(fav);
			});
			inCallback(null, out);
		});
	},

	// Start a favorite on a group coordinator. Albums and playlists replace the queue (like the Sonos
	// app's "Play Now"); stations, single tracks and line-in are set as the transport URI directly.
	// SetAVTransportURI, but when the speaker drops the connection without answering (seen as "HTTP 0" while
	// it regroups or tunes a station), check whether it took the URI anyway before calling it a failure,
	// and try once more if it didn't.
	setUri: function(host, uri, meta, inCallback, retried) {
		Sonos.call(host, "AVTransport", "SetAVTransportURI", {InstanceID: 0, CurrentURI: uri, CurrentURIMetaData: meta}, function(err) {
			if (!err || !err.noAnswer) { return inCallback(err); }
			setTimeout(function() {
				Sonos.getMedia(host, function(err2, media) {
					var base = function(u) { return (u || "").split("?")[0]; };
					if (!err2 && base(media.uri) == base(uri)) { return inCallback(null); }
					if (retried) { return inCallback(err); }
					Sonos.setUri(host, uri, meta, inCallback, true);
				});
			}, 1000);
		});
	},
	playFavorite: function(coordinator, fav, inCallback) {
		var host = coordinator.host, cb = inCallback || function() {};
		var play = function(err) {
			if (err) { return cb(err); }
			Sonos.play(host, cb);
		};
		if (!fav.isContainer) {
			Sonos.setUri(host, fav.uri, fav.meta, play);
			return;
		}
		Sonos.call(host, "AVTransport", "RemoveAllTracksFromQueue", {InstanceID: 0}, function(err) {
			if (err) { return cb(err); }
			Sonos.call(host, "AVTransport", "AddURIToQueue", {InstanceID: 0, EnqueuedURI: fav.uri, EnqueuedURIMetaData: fav.meta,
				DesiredFirstTrackNumberEnqueued: 0, EnqueueAsNext: 0}, function(err) {
				if (err) { return cb(err); }
				Sonos.setUri(host, "x-rincon-queue:" + coordinator.uuid + "#0", "", play);
			});
		});
	},

	// ---- Grouping ----

	// Make player follow the coordinator (join its group).
	joinGroup: function(player, coordinator, cb) {
		Sonos.setUri(player.host, "x-rincon:" + coordinator.uuid, "", cb || function() {});
	},
	// Take player out of whatever group it is in.
	leaveGroup: function(player, cb) {
		Sonos.call(player.host, "AVTransport", "BecomeCoordinatorOfStandaloneGroup", {InstanceID: 0}, cb || function() {});
	},

	// Run async steps one after another: steps are function(next), next(err) moves on (errors are collected).
	series: function(steps, inCallback) {
		var errors = [];
		var run = function(i) {
			if (i >= steps.length) { return inCallback(errors.length ? new Error(errors.join("; ")) : null); }
			steps[i](function(err) {
				if (err) { errors.push(err.message || String(err)); }
				run(i + 1);
			});
		};
		run(0);
	},

	// Group exactly these players (first one leads), start the favorite, and set each volume.
	// players: [{uuid, host, name}], groups: current getGroups() result, volume: number or null.
	playPreset: function(players, groups, fav, volume, inCallback) {
		var lead = players[0], steps = [], inPreset = {};
		players.forEach(function(p) { inPreset[p.uuid] = true; });
		groups.forEach(function(g) {
			var leadHere = false;
			g.members.forEach(function(m) { if (m.uuid == lead.uuid) { leadHere = true; } });
			g.members.forEach(function(m) {
				// Drop rooms that are grouped with the lead but aren't part of the preset.
				if (leadHere && !inPreset[m.uuid] && g.members.length > 1) {
					steps.push(function(next) { Sonos.leaveGroup(m, next); });
				}
			});
			// The lead must not be following some other coordinator.
			if (leadHere && g.coordinator.uuid != lead.uuid) {
				steps.push(function(next) { Sonos.leaveGroup(lead, next); });
			}
		});
		players.slice(1).forEach(function(p) {
			steps.push(function(next) { Sonos.joinGroup(p, lead, next); });
		});
		if (fav) {
			steps.push(function(next) { Sonos.playFavorite(lead, fav, next); });
		}
		if (volume !== null && volume !== undefined) {
			players.forEach(function(p) {
				steps.push(function(next) { Sonos.setVolume(p.host, volume, next); });
			});
		}
		Sonos.series(steps, inCallback || function() {});
	}
};
