// Exhibition (Touchstone dock) view: one swipeable screen per group with what's playing and Play/Pause.
enyo.kind({
	name: "GroupScreen",
	kind: "Control",
	className: "ex-screen",
	published: {group: null},
	events: {onTogglePlay: ""},
	components: [
		{className: "ex-layout", components: [
			{name: "art", kind: "Image", className: "ex-art", src: "images/blank.png"},
			{className: "ex-text", components: [
				{name: "room", className: "ex-room"},
				{name: "title", className: "ex-title"},
				{name: "artist", className: "ex-artist"},
				{name: "album", className: "ex-album"},
				{name: "playPause", kind: "Button", className: "ex-play", caption: "Play", onclick: "doTogglePlay"}
			]}
		]}
	],
	create: function() {
		this.inherited(arguments);
		this.groupChanged();
	},
	groupChanged: function() {
		this.$.room.setContent(this.group ? this.group.name : "");
	},
	setPlaying: function(state) {
		this.state = state;
		var playing = state == "PLAYING" || state == "TRANSITIONING";
		this.$.playPause.setCaption(playing ? "Pause" : "Play");
		this.addRemoveClass("ex-paused", !playing);
	},
	setTrack: function(t) {
		var key = [t.title, t.artist, t.album, Sonos.nowPlayingArt(t)].join("|");
		if (key == this.lastKey) { return; }
		this.lastKey = key;
		this.$.title.setContent(t.title || "Nothing playing");
		this.$.artist.setContent(t.artist || "");
		this.$.album.setContent(t.album || "");
		this.$.art.setSrc(Sonos.nowPlayingArt(t) || "images/blank.png");
		this.fit();
	},
	// Shrink the title until it fits in three lines.
	fit: function() {
		var node = this.$.title.hasNode();
		if (!node) { return; }
		var size = 64;
		node.style.fontSize = size + "px";
		while (size > 28 && node.scrollHeight > size * 1.2 * 3) {
			size -= 4;
			node.style.fontSize = size + "px";
		}
	},
	rendered: function() {
		this.inherited(arguments);
		this.fit();
	}
});

enyo.kind({
	name: "ExhibitionView",
	kind: enyo.VFlexBox,
	className: "ex-view",
	components: [
		{kind: "ApplicationEvents", onUnload: "unload", onWindowActivated: "start", onWindowDeactivated: "stop"},
		{name: "carousel", kind: "BasicCarousel", flex: 1, onSnapFinish: "snapped"},
		{name: "empty", className: "ex-empty", content: "Looking for Sonos speakers…"},
		{kind: enyo.HFlexBox, className: "ex-footer", components: [
			{name: "dots", flex: 1, className: "ex-dots", allowHtml: true},
			{name: "clock", className: "ex-clock"}
		]}
	],
	create: function() {
		this.inherited(arguments);
		this.groups = [];
		this.screens = [];
		this.currentId = localStorage.getItem("snowboe.exhibitionGroup");
		Household.onDiscovery(enyo.bind(this, function() { if (!Household.connected) { this.refreshTopology(); } }));
		Household.startDiscovery();
		this.start();
	},
	start: function() {
		this.stop();
		this.refreshTopology();
		this.tick();
		this.topologyTimer = setInterval(enyo.bind(this, "refreshTopology"), 30000);
		this.currentTimer = setInterval(enyo.bind(this, "refreshCurrent"), 3000);
		this.allTimer = setInterval(enyo.bind(this, "refreshAll"), 15000);
		this.clockTimer = setInterval(enyo.bind(this, "tick"), 10000);
	},
	stop: function() {
		clearInterval(this.topologyTimer);
		clearInterval(this.currentTimer);
		clearInterval(this.allTimer);
		clearInterval(this.clockTimer);
	},
	refreshTopology: function() {
		var self = this;
		Household.load(function(err, groups) {
			if (err) {
				if (!self.groups.length) { self.$.empty.setContent(err.message); }
				return;
			}
			var signature = Household.signature(groups);
			if (signature == self.signature) { return; }
			self.signature = signature;
			self.groups = groups;
			self.buildScreens();
		});
	},
	buildScreens: function() {
		var index = 0;
		this.groups.forEach(function(g, i) { if (g.id == this.currentId) { index = i; } }, this);
		this.$.empty.setShowing(!this.groups.length);
		this.$.carousel.setShowing(this.groups.length > 0);
		this.$.carousel.setViews(this.groups.map(function(g, i) {
			return {kind: "GroupScreen", name: "screen" + i, group: g, owner: this, onTogglePlay: "togglePlay"};
		}, this));
		this.$.carousel.render();
		this.$.carousel.resize();
		this.$.carousel.setIndex(index);
		this.index = index;
		this.renderDots();
		this.refreshAll();
	},
	snapped: function(inSender) {
		this.index = inSender.index;
		var g = this.groups[this.index];
		if (g) {
			this.currentId = g.id;
			localStorage.setItem("snowboe.exhibitionGroup", g.id);
		}
		this.renderDots();
		this.refreshCurrent();
	},
	renderDots: function() {
		var html = [];
		for (var i = 0; i < this.groups.length; i++) { html.push("<span class='ex-dot" + (i == this.index ? " ex-dot-on" : "") + "'></span>"); }
		this.$.dots.setContent(html.join(""));
	},
	refreshScreen: function(i) {
		var g = this.groups[i], screen = this.$["screen" + i];
		if (!g || !screen) { return; }
		Sonos.getTransportState(g.coordinator.host, function(err, state) {
			if (!err) { screen.setPlaying(state); Recents.observe(g.coordinator.host, state); }
		});
		Sonos.getNowPlaying(g.coordinator.host, function(err, track) {
			if (!err) { screen.setTrack(track); }
		});
	},
	refreshCurrent: function() { this.refreshScreen(this.index); },
	refreshAll: function() {
		for (var i = 0; i < this.groups.length; i++) { this.refreshScreen(i); }
	},
	togglePlay: function(inSender) {
		var g = inSender.group, self = this, i = this.groups.indexOf(g);
		var playing = inSender.state == "PLAYING" || inSender.state == "TRANSITIONING";
		inSender.setPlaying(playing ? "PAUSED_PLAYBACK" : "PLAYING");
		(playing ? Sonos.pause : Sonos.play)(g.coordinator.host, function() { self.refreshScreen(i); });
	},
	tick: function() {
		var d = new Date(), h = d.getHours(), m = d.getMinutes();
		var ampm = h < 12 ? "AM" : "PM";
		h = h % 12 || 12;
		this.$.clock.setContent(h + ":" + (m < 10 ? "0" : "") + m + " " + ampm);
	},
	resizeHandler: function() {
		this.inherited(arguments);
		this.$.carousel.resize();
		for (var i = 0; i < this.groups.length; i++) {
			if (this.$["screen" + i]) { this.$["screen" + i].fit(); }
		}
	},
	unload: function() {
		Household.stopDiscovery();
		this.stop();
		if (!(enyo.windowParams && enyo.windowParams.preview)) {
			notifyRootClosed("ExhibitionView");
		}
	}
});
