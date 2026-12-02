// onsno: a Sonos controller for the HP TouchPad. Talks to the speakers directly over the LAN (see Sonos.js).
enyo.kind({
	name: "Onsno",
	kind: enyo.VFlexBox,
	className: "onsno",
	defaultSeed: "192.168.1.20",
	components: [
		{kind: enyo.HFlexBox, flex: 1, components: [
			{kind: enyo.VFlexBox, className: "onsno-rooms", components: [
				{className: "onsno-heading", content: "Rooms"},
				{kind: "Scroller", flex: 1, components: [
					{name: "roomList"}
				]}
			]},
			{kind: enyo.VFlexBox, flex: 1, className: "onsno-player", components: [
				{name: "empty", className: "onsno-empty", content: "Looking for Sonos speakers…"},
				{name: "player", kind: enyo.VFlexBox, flex: 1, showing: false, components: [
					{name: "groupName", className: "onsno-group"},
					{kind: enyo.HFlexBox, components: [
						{name: "art", kind: "Image", className: "onsno-art", src: "images/blank.png"},
						{kind: enyo.VFlexBox, flex: 1, className: "onsno-meta", components: [
							{name: "title", className: "onsno-title"},
							{name: "artist", className: "onsno-artist"},
							{name: "album", className: "onsno-album"},
							{name: "progress", kind: "ProgressBar", className: "onsno-progress"},
							{name: "time", className: "onsno-time"},
							{kind: enyo.HFlexBox, pack: "center", className: "onsno-transport", components: [
								{kind: "Button", caption: "Prev", className: "onsno-btn", onclick: "previousClick"},
								{name: "playPause", kind: "Button", caption: "Play", className: "onsno-btn onsno-play", onclick: "playPauseClick"},
								{kind: "Button", caption: "Next", className: "onsno-btn", onclick: "nextClick"}
							]}
						]}
					]},
					{kind: enyo.HFlexBox, align: "center", className: "onsno-volume-row", components: [
						{name: "groupVolumeLabel", className: "onsno-volume-label", content: "Volume"},
						{name: "groupVolume", kind: "Slider", flex: 1, onChanging: "groupVolumeChanging", onChange: "groupVolumeChange"},
						{name: "groupVolumeValue", className: "onsno-volume-value"}
					]},
					{name: "members"}
				]}
			]}
		]},
		{kind: "Toolbar", className: "onsno-toolbar", components: [
			{kind: "Control", className: "onsno-seed-label", content: "Speaker IP"},
			{name: "seed", kind: "ToolInput", className: "onsno-seed", hint: "192.168.x.x"},
			{caption: "Connect", onclick: "connectClick"},
			{kind: "Control", flex: 1},
			{name: "status", kind: "Control", className: "onsno-status"}
		]}
	],

	create: function() {
		this.inherited(arguments);
		this.groups = [];
		this.roomInfo = {};
		this.volumeHoldUntil = 0;
		this.seedHost = localStorage.getItem("onsno.seed") || this.defaultSeed;
		this.$.seed.setValue(this.seedHost);
		this.refreshTopology();
		this.topologyTimer = setInterval(enyo.bind(this, "refreshTopology"), 15000);
		this.roomsTimer = setInterval(enyo.bind(this, "refreshRooms"), 10000);
		this.playerTimer = setInterval(enyo.bind(this, "refreshPlayer"), 2000);
	},
	destroy: function() {
		clearInterval(this.topologyTimer);
		clearInterval(this.roomsTimer);
		clearInterval(this.playerTimer);
		this.inherited(arguments);
	},
	setStatus: function(s) { this.$.status.setContent(s); },

	// ---- topology / room list ----
	connectClick: function() {
		this.seedHost = this.$.seed.getValue().replace(/^\s+|\s+$/g, "");
		localStorage.setItem("onsno.seed", this.seedHost);
		this.refreshTopology();
	},
	refreshTopology: function() {
		// Ask the seed speaker; if it is gone, try any speaker we knew about before.
		var hosts = [this.seedHost], self = this;
		(JSON.parse(localStorage.getItem("onsno.knownHosts") || "[]")).forEach(function(h) {
			if (hosts.indexOf(h) < 0) { hosts.push(h); }
		});
		var tryNext = function(i) {
			if (i >= hosts.length) {
				self.setStatus("Can't reach a Sonos speaker at " + self.seedHost);
				return;
			}
			Sonos.getGroups(hosts[i], function(err, groups) {
				if (err) { self.log(err.message); return tryNext(i + 1); }
				self.groupsLoaded(groups);
			});
		};
		tryNext(0);
	},
	groupsLoaded: function(groups) {
		var known = [], signature = [];
		groups.forEach(function(g) {
			signature.push(g.id + ":" + g.members.map(function(m) { return m.uuid; }).join(","));
			g.members.forEach(function(m) { known.push(m.host); });
		});
		localStorage.setItem("onsno.knownHosts", JSON.stringify(known));
		this.setStatus(groups.length + " rooms");
		var changed = signature.join("|") != this.groupSignature;
		this.groupSignature = signature.join("|");
		this.groups = groups;
		// Launch with {"room": "Kitchen"} to open on that room.
		var wanted = (enyo.windowParams || {}).room;
		if (wanted && !this.roomParamUsed) {
			this.roomParamUsed = true;
			groups.forEach(function(g) {
				g.members.forEach(function(m) { if (m.name == wanted) { this.selectedId = g.id; changed = true; } }, this);
			}, this);
		}
		if (!this.selectedId || !this.groupById(this.selectedId)) {
			this.selectedId = groups.length ? (localStorage.getItem("onsno.selected") || groups[0].id) : null;
			if (!this.groupById(this.selectedId) && groups.length) { this.selectedId = groups[0].id; }
			changed = true;
		}
		if (changed) {
			this.renderRooms();
			this.renderMembers();
			this.refreshRooms();
			this.refreshPlayer();
		}
	},
	groupById: function(id) {
		for (var i = 0; i < this.groups.length; i++) {
			if (this.groups[i].id == id) { return this.groups[i]; }
		}
		return null;
	},
	renderRooms: function() {
		this.$.roomList.destroyControls();
		this.groups.forEach(function(g, i) {
			this.$.roomList.createComponent({name: "room" + i, groupId: g.id, className: "onsno-room" + (g.id == this.selectedId ? " onsno-room-selected" : ""),
				onclick: "roomClick", owner: this, components: [
					{name: "roomName" + i, className: "onsno-room-name", content: g.name, owner: this},
					{name: "roomInfo" + i, className: "onsno-room-info", content: this.roomInfo[g.id] || "", owner: this}
				]});
		}, this);
		this.$.roomList.render();
	},
	roomClick: function(inSender) {
		this.selectedId = inSender.groupId;
		localStorage.setItem("onsno.selected", this.selectedId);
		this.renderRooms();
		this.renderMembers();
		this.lastTrackKey = null;
		this.refreshPlayer();
	},
	refreshRooms: function() {
		this.groups.forEach(function(g, i) {
			var self = this;
			Sonos.getTransportState(g.coordinator.host, function(err, state) {
				if (err) { return; }
				Sonos.getTrack(g.coordinator.host, function(err, track) {
					if (err) { return; }
					var label = self.stateLabel(state);
					var what = track.title ? track.title + (track.artist ? " – " + track.artist : "") : "";
					self.roomInfo[g.id] = label + (what ? " · " + what : "");
					var row = self.$["roomInfo" + i];
					if (row) { row.setContent(self.roomInfo[g.id]); }
				});
			});
		}, this);
	},
	stateLabel: function(state) {
		return {PLAYING: "Playing", PAUSED_PLAYBACK: "Paused", STOPPED: "Stopped", TRANSITIONING: "Loading"}[state] || state;
	},

	// ---- selected group ----
	renderMembers: function() {
		var g = this.groupById(this.selectedId);
		this.$.members.destroyControls();
		this.$.empty.setShowing(!g);
		this.$.player.setShowing(!!g);
		if (!g) { return; }
		this.$.groupName.setContent(g.name);
		this.$.groupVolumeLabel.setContent(g.members.length > 1 ? "Group" : "Volume");
		if (g.members.length > 1) {
			g.members.forEach(function(m, i) {
				this.$.members.createComponent({kind: enyo.HFlexBox, align: "center", className: "onsno-volume-row onsno-member", owner: this, components: [
					{className: "onsno-volume-label", content: m.name, owner: this},
					{name: "memberVolume" + i, kind: "Slider", flex: 1, host: m.host, onChanging: "memberVolumeChanging", onChange: "memberVolumeChange", owner: this},
					{name: "memberVolumeValue" + i, className: "onsno-volume-value", owner: this}
				]});
			}, this);
		}
		this.$.members.render();
	},
	refreshPlayer: function() {
		var g = this.groupById(this.selectedId);
		if (!g) { return; }
		var host = g.coordinator.host, self = this, id = g.id;
		Sonos.getTransportState(host, function(err, state) {
			if (err || id != self.selectedId) { return; }
			self.playState = state;
			self.$.playPause.setCaption(state == "PLAYING" || state == "TRANSITIONING" ? "Pause" : "Play");
		});
		Sonos.getTrack(host, function(err, track) {
			if (err || id != self.selectedId) { return; }
			self.showTrack(track, host);
		});
		if (new Date().getTime() < this.volumeHoldUntil) { return; }
		var volumeGetter = g.members.length > 1 ? Sonos.getGroupVolume : Sonos.getVolume;
		volumeGetter(host, function(err, v) {
			if (err || id != self.selectedId || new Date().getTime() < self.volumeHoldUntil) { return; }
			self.$.groupVolume.setPosition(v);
			self.$.groupVolumeValue.setContent(v);
		});
		if (g.members.length > 1) {
			g.members.forEach(function(m, i) {
				Sonos.getVolume(m.host, function(err, v) {
					var slider = self.$["memberVolume" + i];
					if (err || !slider || id != self.selectedId || new Date().getTime() < self.volumeHoldUntil) { return; }
					slider.setPosition(v);
					self.$["memberVolumeValue" + i].setContent(v);
				});
			});
		}
	},
	showTrack: function(track, host) {
		var key = track.uri + "|" + track.title;
		if (key != this.lastTrackKey) {
			this.lastTrackKey = key;
			var title = track.title, artist = track.artist, album = track.album, self = this;
			if (track.stream) {
				// Radio: "Artist - Title" in streamContent; station name comes from the media info.
				var parts = track.stream.split(" - ");
				title = parts.length > 1 ? parts.slice(1).join(" - ") : track.stream;
				artist = parts.length > 1 ? parts[0] : "";
				Sonos.getMediaTitle(host, function(err, station) { if (!err && station) { self.$.album.setContent(station); } });
			}
			this.$.title.setContent(title || (track.uri ? "Unknown track" : "Nothing playing"));
			this.$.artist.setContent(artist);
			this.$.album.setContent(album);
			this.$.art.setSrc(track.art || "images/blank.png");
		}
		var pos = this.seconds(track.position), dur = this.seconds(track.duration);
		this.$.progress.setShowing(dur > 0);
		this.$.progress.setPosition(dur > 0 ? Math.min(100, 100 * pos / dur) : 0);
		this.$.time.setContent(dur > 0 ? this.clock(pos) + " / " + this.clock(dur) : "");
	},
	seconds: function(hms) {
		var p = (hms || "").split(":");
		return p.length == 3 ? (parseInt(p[0], 10) * 3600 + parseInt(p[1], 10) * 60 + parseInt(p[2], 10)) || 0 : 0;
	},
	clock: function(s) {
		var m = Math.floor(s / 60), r = s % 60;
		return m + ":" + (r < 10 ? "0" : "") + r;
	},

	// ---- controls ----
	coordinatorHost: function() {
		var g = this.groupById(this.selectedId);
		return g && g.coordinator.host;
	},
	playPauseClick: function() {
		var host = this.coordinatorHost(), self = this;
		if (!host) { return; }
		var playing = this.playState == "PLAYING" || this.playState == "TRANSITIONING";
		this.$.playPause.setCaption(playing ? "Play" : "Pause");
		(playing ? Sonos.pause : Sonos.play)(host, function(err) {
			if (err) { self.setStatus(err.message); }
			self.refreshPlayer();
		});
	},
	nextClick: function() { this.transport(Sonos.next); },
	previousClick: function() { this.transport(Sonos.previous); },
	transport: function(fn) {
		var host = this.coordinatorHost(), self = this;
		if (!host) { return; }
		fn(host, function(err) {
			if (err) { self.setStatus(err.message); }
			self.refreshPlayer();
		});
	},
	// While dragging, send at most one volume change every 300 ms; the final value always goes out.
	throttledVolume: function(key, fn) {
		this.volumeHoldUntil = new Date().getTime() + 3000;
		var now = new Date().getTime();
		this.lastVolumeSend = this.lastVolumeSend || {};
		if (now - (this.lastVolumeSend[key] || 0) < 300) { return; }
		this.lastVolumeSend[key] = now;
		fn();
	},
	groupVolumeChanging: function(inSender, v) {
		this.$.groupVolumeValue.setContent(Math.round(v));
		this.throttledVolume("group", enyo.bind(this, "sendGroupVolume", v));
	},
	groupVolumeChange: function(inSender, v) {
		this.$.groupVolumeValue.setContent(Math.round(v));
		this.volumeHoldUntil = new Date().getTime() + 3000;
		this.sendGroupVolume(v);
	},
	sendGroupVolume: function(v) {
		var g = this.groupById(this.selectedId);
		if (!g) { return; }
		(g.members.length > 1 ? Sonos.setGroupVolume : Sonos.setVolume)(g.coordinator.host, v);
	},
	memberVolumeChanging: function(inSender, v) {
		this.$[inSender.name.replace("memberVolume", "memberVolumeValue")].setContent(Math.round(v));
		this.throttledVolume(inSender.host, function() { Sonos.setVolume(inSender.host, v); });
	},
	memberVolumeChange: function(inSender, v) {
		this.$[inSender.name.replace("memberVolume", "memberVolumeValue")].setContent(Math.round(v));
		this.volumeHoldUntil = new Date().getTime() + 3000;
		Sonos.setVolume(inSender.host, v);
	}
});
