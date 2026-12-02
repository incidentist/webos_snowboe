// Minimal Sonos local-network client (UPnP SOAP on port 1400), ES5 for the TouchPad's WebKit 534.
// Protocol details follow node-sonos (MIT, github.com/bencevans/node-sonos), rewritten with
// XMLHttpRequest + DOMParser and callbacks. webOS apps have no CORS, so we talk to speakers directly.
var Sonos = {
	timeoutMs: 6000,

	services: {
		AVTransport: "/MediaRenderer/AVTransport/Control",
		RenderingControl: "/MediaRenderer/RenderingControl/Control",
		GroupRenderingControl: "/MediaRenderer/GroupRenderingControl/Control",
		ZoneGroupTopology: "/ZoneGroupTopology/Control"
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
				finish(new Error(action + " failed: HTTP " + xhr.status + (code ? " UPnP " + code[1] : "")));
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
			var media = {uri: Sonos.text(res, "CurrentURI"), title: "", art: "", isBroadcast: false};
			var meta = Sonos.text(res, "CurrentURIMetaData");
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
				np.art = track.art || media.art;
				// Between songs (or when stopped) there's no song info, so the station becomes the title.
				if (!np.title) { np.title = np.station; } else { np.album = np.album || np.station; }
				inCallback(null, np);
			});
		});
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
	}
};
