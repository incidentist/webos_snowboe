// Finds the household's rooms with no setup, and keeps finding them when IPs or Wi-Fi change.
//
// Where speakers come from, fastest first (the same layering Home Assistant and SoCo use:
// a live discovery source, a cache, and a manual IP for networks that block multicast):
//   1. the speaker that answered last time;
//   2. Bonjour: webOS's own com.palm.zeroconf service browses _sonos._tcp (Sonos advertises it,
//      and the TouchPad's firewall lets mDNS in; SSDP replies get dropped by it);
//   3. every speaker seen before (onsno.knownHosts);
//   4. an IP typed in the Speakers dialog (onsno.seed), for networks without multicast.
// Any one speaker's ZoneGroupTopology lists every room, so one answer is enough.
var Household = {
	getSeed: function() { return localStorage.getItem("onsno.seed") || ""; },
	setSeed: function(host) {
		if (host) { localStorage.setItem("onsno.seed", host); } else { localStorage.removeItem("onsno.seed"); }
	},

	// ---- Bonjour discovery ----
	discovered: {},      // uuid -> {uuid, name, host, hhid, at}
	listeners: [],
	// fn() is called when a speaker turns up or goes away.
	onDiscovery: function(fn) { Household.listeners.push(fn); },
	notify: function() { Household.listeners.forEach(function(fn) { fn(); }); },

	startDiscovery: function() {
		if (typeof PalmServiceBridge == "undefined") { return; }   // desktop browser
		Household.stopDiscovery();
		var b = new PalmServiceBridge();
		b.onservicecallback = function(json) {
			var r;
			try { r = JSON.parse(json); } catch (e) { return; }
			if (!r.instanceName) { return; }
			var uuid = r.instanceName.split("@")[0];
			if (r.eventType == "Add") {
				Household.resolve(r.instanceName, r.domainName);
			} else if (r.eventType == "Rmv" && Household.discovered[uuid]) {
				delete Household.discovered[uuid];
				Household.notify();
			}
		};
		b.call("palm://com.palm.zeroconf/browse", JSON.stringify({regType: "_sonos._tcp", subscribe: true}));
		Household.browser = b;
		Household.discoveryStartedAt = new Date().getTime();
	},
	stopDiscovery: function() {
		if (Household.browser) { try { Household.browser.cancel(); } catch (e) {} }
		Household.browser = null;
	},
	// Browsing can quietly die when Wi-Fi drops; restart it, at most every 30 s.
	restartDiscovery: function() {
		if (new Date().getTime() - (Household.discoveryStartedAt || 0) < 30000) { return; }
		Household.startDiscovery();
	},
	resolve: function(instanceName, domainName) {
		var b = new PalmServiceBridge(), timer;
		var done = function() { clearTimeout(timer); try { b.cancel(); } catch (e) {} };
		b.onservicecallback = function(json) {
			var r;
			try { r = JSON.parse(json); } catch (e) { return; }
			if (!r.IPv4Address) { return; }
			var txt = {};
			(r.textRecord || []).forEach(function(kv) { var i = kv.indexOf("="); if (i > 0) { txt[kv.slice(0, i)] = kv.slice(i + 1); } });
			var uuid = txt.uuid || instanceName.split("@")[0];
			Household.discovered[uuid] = {uuid: uuid, name: instanceName.split("@")[1] || uuid, host: r.IPv4Address,
				hhid: txt.hhid || "", at: new Date().getTime()};
			done();
			Household.notify();
		};
		b.call("palm://com.palm.zeroconf/resolve", JSON.stringify({regType: "_sonos._tcp", domainName: domainName || "local.",
			instanceName: instanceName, subscribe: true}));
		timer = setTimeout(done, 10000);
	},
	// Speakers found by Bonjour, in the household we used last (a home rarely has two).
	discoveredHosts: function() {
		var hh = localStorage.getItem("onsno.household"), out = [], k, d;
		for (k in Household.discovered) {
			d = Household.discovered[k];
			if (!hh || !d.hhid || d.hhid == hh) { out.push(d.host); }
		}
		return out;
	},

	// ---- loading the rooms ----
	// inCallback(err, groups). Calls made while a load is running share its answer.
	waiting: null,
	load: function(inCallback) {
		if (Household.waiting) { Household.waiting.push(inCallback); return; }
		Household.waiting = [inCallback];
		Household.loadNow(function(err, groups) {
			var cbs = Household.waiting;
			Household.waiting = null;
			cbs.forEach(function(cb) { cb(err, groups); });
		});
	},
	loadNow: function(inCallback) {
		var first = Household.lastHost ? [Household.lastHost] : [], rest = [];
		var add = function(list, h) { if (h && first.indexOf(h) < 0 && rest.indexOf(h) < 0) { list.push(h); } };
		Household.discoveredHosts().forEach(function(h) { add(rest, h); });
		(JSON.parse(localStorage.getItem("onsno.knownHosts") || "[]")).forEach(function(h) { add(rest, h); });
		add(rest, Household.getSeed());
		if (!first.length && !rest.length) {
			Household.restartDiscovery();
			return inCallback(new Error(Household.discoveryStartedAt ? "Looking for Sonos speakers…" : "No Sonos speakers found"));
		}
		var success = function(host, groups) {
			var known = [];
			groups.forEach(function(g) { g.members.forEach(function(m) { known.push(m.host); }); });
			localStorage.setItem("onsno.knownHosts", JSON.stringify(known));
			Household.lastHost = host;
			Household.connected = true;
			Household.failures = 0;
			// Remember which household this is, for homes where Bonjour sees more than one.
			for (var k in Household.discovered) {
				if (Household.discovered[k].host == host && Household.discovered[k].hhid) {
					localStorage.setItem("onsno.household", Household.discovered[k].hhid);
				}
			}
			inCallback(null, groups);
		};
		var failure = function() {
			Household.lastHost = null;
			Household.connected = false;
			Household.failures = (Household.failures || 0) + 1;
			Household.restartDiscovery();
			inCallback(new Error("Can't reach your Sonos speakers. Still trying…"));
		};
		// The last good speaker alone first (the common case), then all the others at once; first answer wins.
		Household.race(first, function(err, host, groups) {
			if (!err) { return success(host, groups); }
			Household.race(rest, function(err, host, groups) {
				if (err) { return failure(); }
				success(host, groups);
			});
		});
	},
	race: function(hosts, cb) {
		var pending = hosts.length, won = false;
		if (!pending) { return cb(new Error("none")); }
		hosts.forEach(function(h) {
			Sonos.getGroups(h, function(err, groups) {
				pending--;
				if (won) { return; }
				if (!err && groups.length) { won = true; return cb(null, h, groups); }
				if (!pending) { cb(new Error("none")); }
			});
		});
	},

	// Any reachable speaker, for household-wide calls like favorites.
	anyHost: function() { return Household.lastHost || Household.getSeed(); },

	// A string that changes when rooms are regrouped.
	signature: function(groups) {
		return groups.map(function(g) {
			return g.id + ":" + g.members.map(function(m) { return m.uuid; }).join(",");
		}).join("|");
	},

	allPlayers: function(groups) {
		var out = [];
		groups.forEach(function(g) { g.members.forEach(function(m) { out.push(m); }); });
		out.sort(function(a, b) { return a.name < b.name ? -1 : 1; });
		return out;
	},

	// onsno's own saved groups, like the Sonos app's (which live in Sonos's cloud, out of reach): [{name, rooms: [uuid]}]
	savedGroups: function() { return JSON.parse(localStorage.getItem("onsno.groups") || "[]"); },
	setSavedGroups: function(list) { localStorage.setItem("onsno.groups", JSON.stringify(list)); },

	sameRooms: function(a, b) {
		if (a.length != b.length) { return false; }
		for (var i = 0; i < a.length; i++) { if (b.indexOf(a[i]) < 0) { return false; } }
		return true;
	},

	// Chips for RoomPicker: saved groups, then rooms that are grouped on Sonos right now.
	pickerGroups: function(groups, saved) {
		var live = groups.filter(function(g) { return g.members.length > 1; }).map(function(g) {
			return {name: g.members.map(function(m) { return m.name; }).join(" + "), rooms: g.members.map(function(m) { return m.uuid; }), saved: false, sub: "Grouped now"};
		});
		var out = saved.map(function(s, i) {
			var now = live.some(function(l) { return Household.sameRooms(l.rooms, s.rooms); });
			return {name: s.name, rooms: s.rooms, saved: true, index: i, sub: now ? "Grouped now" : s.rooms.length + " rooms"};
		});
		live.forEach(function(l) {
			if (!saved.some(function(s) { return Household.sameRooms(l.rooms, s.rooms); })) { out.push(l); }
		});
		return out;
	}
};
