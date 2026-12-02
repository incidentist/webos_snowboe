// Finds the household's rooms from a "seed" speaker (a web app can't do SSDP discovery),
// falling back to any speaker seen before. Shared by the card and the Exhibition window.
var Household = {
	defaultSeed: "192.168.1.20",
	getSeed: function() { return localStorage.getItem("onsno.seed") || Household.defaultSeed; },
	setSeed: function(host) { localStorage.setItem("onsno.seed", host); },

	// inCallback(err, groups)
	load: function(inCallback) {
		var seed = Household.getSeed(), hosts = [seed];
		(JSON.parse(localStorage.getItem("onsno.knownHosts") || "[]")).forEach(function(h) {
			if (hosts.indexOf(h) < 0) { hosts.push(h); }
		});
		var tryNext = function(i) {
			if (i >= hosts.length) { return inCallback(new Error("Can't reach a Sonos speaker at " + seed)); }
			Sonos.getGroups(hosts[i], function(err, groups) {
				if (err) { return tryNext(i + 1); }
				var known = [];
				groups.forEach(function(g) { g.members.forEach(function(m) { known.push(m.host); }); });
				localStorage.setItem("onsno.knownHosts", JSON.stringify(known));
				Household.lastHost = hosts[i];
				inCallback(null, groups);
			});
		};
		tryNext(0);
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
	}
};
