// The "System" tab: every room, what it's playing, transport and volume.
enyo.kind({
	name: "SystemView",
	kind: enyo.VFlexBox,
	className: "snowboe",
	components: [
		{kind: enyo.HFlexBox, flex: 1, components: [
			{kind: enyo.VFlexBox, className: "snowboe-rooms", components: [
				{className: "snowboe-heading", content: "Rooms"},
				{kind: "Scroller", flex: 1, components: [
					{name: "roomList"}
				]}
			]},
			{kind: enyo.VFlexBox, flex: 1, className: "snowboe-player", components: [
				{name: "empty", className: "snowboe-empty", content: "Looking for Sonos speakers…"},
				{name: "player", kind: enyo.VFlexBox, flex: 1, showing: false, components: [
					{name: "groupName", className: "snowboe-group"},
					{kind: enyo.HFlexBox, className: "snowboe-nowplaying", components: [
						{name: "art", kind: "Image", className: "snowboe-art", src: "images/blank.png"},
						{kind: enyo.VFlexBox, className: "snowboe-meta", components: [
							{name: "title", className: "snowboe-title"},
							{name: "artist", className: "snowboe-artist"},
							{name: "album", className: "snowboe-album"},
							{name: "progress", kind: "ProgressBar", className: "snowboe-progress"},
							{name: "time", className: "snowboe-time"}
						]}
					]},
					// Under the art and song info rather than beside the art, so the buttons always have the pane's full width.
					{kind: enyo.HFlexBox, pack: "center", className: "snowboe-transport", components: [
						{name: "prev", kind: "Button", caption: "Prev", className: "snowboe-btn", onclick: "previousClick"},
						{name: "playPause", kind: "Button", caption: "Play", className: "snowboe-btn snowboe-play", onclick: "playPauseClick"},
						{name: "next", kind: "Button", caption: "Next", className: "snowboe-btn", onclick: "nextClick"}
					]},
					{kind: enyo.HFlexBox, align: "center", className: "snowboe-volume-row", components: [
						{name: "groupVolumeLabel", className: "snowboe-volume-label", content: "Volume"},
						{name: "groupVolume", kind: "Slider", flex: 1, onChanging: "groupVolumeChanging", onChange: "groupVolumeChange"},
						{name: "groupVolumeValue", className: "snowboe-volume-value"}
					]},
					{name: "members"}
				]}
			]}
		]}
	],

	create: function() {
		this.inherited(arguments);
		this.groups = [];
		this.roomInfo = {};
		this.volumeHoldUntil = 0;
	},
	// Poll only while this tab is showing.
	start: function() {
		this.stop();
		this.refreshRooms();
		this.refreshPlayer();
		this.roomsTimer = setInterval(enyo.bind(this, "refreshRooms"), 10000);
		this.playerTimer = setInterval(enyo.bind(this, "refreshPlayer"), 2000);
	},
	stop: function() {
		clearInterval(this.roomsTimer);
		clearInterval(this.playerTimer);
		this.roomsTimer = this.playerTimer = null;
	},
	destroy: function() {
		this.stop();
		this.inherited(arguments);
	},
	setStatus: function(s) { this.owner.setStatus(s); },
	setEmptyText: function(s) { if (!this.groups.length) { this.$.empty.setContent(s); } },

	setGroups: function(groups) {
		var signature = Household.signature(groups);
		var changed = signature != this.groupSignature;
		this.groupSignature = signature;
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
			this.selectedId = groups.length ? (localStorage.getItem("snowboe.selected") || groups[0].id) : null;
			if (!this.groupById(this.selectedId) && groups.length) { this.selectedId = groups[0].id; }
			changed = true;
		}
		if (changed) {
			this.renderRooms();
			this.renderMembers();
			if (this.playerTimer) {
				this.refreshRooms();
				this.refreshPlayer();
			}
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
			this.$.roomList.createComponent({name: "room" + i, groupId: g.id, className: "snowboe-room" + (g.id == this.selectedId ? " snowboe-room-selected" : ""),
				onclick: "roomClick", owner: this, components: [
					{name: "roomName" + i, className: "snowboe-room-name", content: g.name, owner: this},
					{name: "roomInfo" + i, className: "snowboe-room-info", content: this.roomInfo[g.id] || "", owner: this}
				]});
		}, this);
		this.$.roomList.render();
	},
	roomClick: function(inSender) {
		this.selectedId = inSender.groupId;
		localStorage.setItem("snowboe.selected", this.selectedId);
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
				Recents.observe(g.coordinator.host, state);
				Sonos.getNowPlaying(g.coordinator.host, function(err, track) {
					if (err) { return; }
					var label = self.stateLabel(state);
					var what = track.title ? track.title + (track.artist ? " – " + track.artist : "") : "";
					if (track.isRadio && track.station && track.title != track.station) { what = track.station + ": " + what; }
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
				this.$.members.createComponent({kind: enyo.HFlexBox, align: "center", className: "snowboe-volume-row snowboe-member", owner: this, components: [
					{className: "snowboe-volume-label", content: m.name, owner: this},
					{name: "memberVolume" + i, kind: "Slider", flex: 1, host: m.host, onChanging: "memberVolumeChanging", onChange: "memberVolumeChange", owner: this},
					{name: "memberVolumeValue" + i, className: "snowboe-volume-value", owner: this}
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
		Sonos.getNowPlaying(host, function(err, track) {
			if (err || id != self.selectedId) { return; }
			self.showTrack(track);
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
	showTrack: function(track) {
		var key = [track.uri, track.title, track.artist, track.album, Sonos.nowPlayingArt(track)].join("|");
		if (key != this.lastTrackKey) {
			this.lastTrackKey = key;
			this.$.title.setContent(track.title || (track.uri ? "Unknown track" : "Nothing playing"));
			this.$.artist.setContent(track.artist);
			this.$.album.setContent(track.album);
			this.$.art.setSrc(Sonos.nowPlayingArt(track) || "images/blank.png");
		}
		// A station has no previous or next track.
		this.$.prev.setShowing(!track.isRadio);
		this.$.next.setShowing(!track.isRadio);
		var pos = this.seconds(track.position), dur = this.seconds(track.duration);
		this.$.progress.setShowing(dur > 0);
		this.$.progress.setPosition(dur > 0 ? Math.min(100, 100 * pos / dur) : 0);
		// Radio has no duration; show how long the stream has been playing instead.
		this.$.time.setContent(dur > 0 ? this.clock(pos) + " / " + this.clock(dur) : (track.isRadio ? "Live" + (pos ? " · " + this.clock(pos) : "") : ""));
	},
	seconds: function(hms) { return Sonos.seconds(hms); },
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
