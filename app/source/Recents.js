// Recently played sources. Sonos keeps "Recently Played" in its cloud, not on the speakers, so snowboe
// keeps its own list (localStorage, shared by the card and Exhibition): every favorite started from
// snowboe, plus any replayable source (radio, line-in, a single stream) it sees playing in a room.
// Queue playback started elsewhere isn't recorded, since the queue itself can't be replayed later.
var Recents = {
	max: 20,
	lastCheck: {},

	// The same station can come back with a different URI (Sonos changes its flags= part), so one entry per title.
	key: function(r) { return (r.title || "").toLowerCase(); },
	// A TV or line-in source reports the speaker's id as its title.
	named: function(r) {
		if (/^RINCON_/.test(r.title || "")) { r.title = /^x-sonos-htastream:/.test(r.uri) ? "TV" : "Line-in"; }
		return r;
	},
	list: function() {
		var seen = {};
		return JSON.parse(localStorage.getItem("snowboe.recents") || "[]").map(Recents.named).filter(function(r) {
			var k = Recents.key(r);
			if (seen[k]) { return false; }
			seen[k] = true;
			return true;
		});
	},

	// item: {title, uri, meta, art, isContainer, isRadio}
	add: function(item) {
		if (!item.uri || !item.title) { return; }
		var list = Recents.list().filter(function(r) { return r.uri != item.uri && Recents.key(r) != Recents.key(item); });
		list.unshift({title: item.title, uri: item.uri, meta: item.meta || "", art: item.art || "",
			isContainer: !!item.isContainer, isRadio: !!item.isRadio, at: new Date().getTime()});
		localStorage.setItem("snowboe.recents", JSON.stringify(list.slice(0, Recents.max)));
		if (Recents.onChange) { Recents.onChange(); }
	},

	// Call with a room's transport state while polling; records what it's playing (at most every 30 s per room).
	observe: function(host, state) {
		var now = new Date().getTime();
		if (state != "PLAYING" || now - (Recents.lastCheck[host] || 0) < 30000) { return; }
		Recents.lastCheck[host] = now;
		Sonos.getMedia(host, function(err, media) {
			// x-rincon-queue: is a queue; x-rincon: means this room is following another one.
			if (err || !media.uri || /^x-rincon(-queue)?:/.test(media.uri) || !media.title) { return; }
			var title = Recents.named({title: media.title, uri: media.uri}).title;
			var list = Recents.list();
			if (list.length && (list[0].uri == media.uri || Recents.key(list[0]) == title.toLowerCase())) { return; }
			Recents.add({title: title, uri: media.uri, meta: media.meta, art: media.art, isRadio: media.isBroadcast});
		});
	}
};
