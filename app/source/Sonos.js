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

	// inCallback(err, {title, artist, album, art, position, duration, stream})
	getTrack: function(host, inCallback) {
		Sonos.call(host, "AVTransport", "GetPositionInfo", {InstanceID: 0}, function(err, res) {
			if (err) { return inCallback(err); }
			var track = {position: Sonos.text(res, "RelTime"), duration: Sonos.text(res, "TrackDuration"),
				uri: Sonos.text(res, "TrackURI"), title: "", artist: "", album: "", art: ""};
			var meta = Sonos.text(res, "TrackMetaData");
			if (meta && meta != "NOT_IMPLEMENTED") {
				var didl = Sonos.parseXml(meta);
				track.title = Sonos.text(didl, "title");
				track.artist = Sonos.text(didl, "creator");
				track.album = Sonos.text(didl, "album");
				// Radio streams put "Artist - Title" here instead of in title/creator.
				track.stream = Sonos.text(didl, "streamContent");
				var art = Sonos.text(didl, "albumArtURI");
				if (art) { track.art = art.charAt(0) == "/" ? "http://" + host + ":1400" + art : art; }
			}
			inCallback(null, track);
		});
	},

	// Media info for the current source (station name for radio).
	getMediaTitle: function(host, inCallback) {
		Sonos.call(host, "AVTransport", "GetMediaInfo", {InstanceID: 0}, function(err, res) {
			if (err) { return inCallback(err); }
			var meta = Sonos.text(res, "CurrentURIMetaData");
			inCallback(null, meta && meta != "NOT_IMPLEMENTED" ? Sonos.text(Sonos.parseXml(meta), "title") : "");
		});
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
