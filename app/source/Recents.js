// Recently played sources. Sonos keeps "Recently Played" in its cloud, not on the speakers, so onsno
// keeps its own list (localStorage, shared by the card and Exhibition): every favorite started from
// onsno, plus any replayable source (radio, line-in, a single stream) it sees playing in a room.
// Queue playback started elsewhere isn't recorded, since the queue itself can't be replayed later.
var Recents = {
	max: 20,
	lastCheck: {},

	list: function() {
		return JSON.parse(localStorage.getItem("onsno.recents") || "[]");
	},

	// item: {title, uri, meta, art, isContainer, isRadio}
	add: function(item) {
		if (!item.uri || !item.title) { return; }
		var list = Recents.list().filter(function(r) { return r.uri != item.uri; });
		list.unshift({title: item.title, uri: item.uri, meta: item.meta || "", art: item.art || "",
			isContainer: !!item.isContainer, isRadio: !!item.isRadio, at: new Date().getTime()});
		localStorage.setItem("onsno.recents", JSON.stringify(list.slice(0, Recents.max)));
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
			var list = Recents.list();
			if (list.length && list[0].uri == media.uri) { return; }
			Recents.add({title: media.title, uri: media.uri, meta: media.meta, art: media.art, isRadio: media.isBroadcast});
		});
	}
};
