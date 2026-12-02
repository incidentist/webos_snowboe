// The "Home" tab: presets and Sonos favorites as tiles. Tap to play in the chosen room.
// A preset is onsno's own: a favorite + a set of rooms to group + an optional volume (saved in localStorage).
enyo.kind({
	name: "HomeView",
	kind: enyo.VFlexBox,
	className: "onsno home",
	components: [
		{kind: enyo.HFlexBox, align: "center", className: "home-target-row", components: [
			{className: "home-label", content: "Play in"},
			{name: "targets", kind: enyo.HFlexBox, flex: 1}
		]},
		{kind: "Scroller", flex: 1, components: [
			{name: "recentsHeading", className: "onsno-heading", content: "Recently played"},
			{name: "recents", className: "home-tiles home-row"},
			{className: "onsno-heading", content: "Presets"},
			{name: "presets", className: "home-tiles"},
			{className: "onsno-heading", content: "Favorites"},
			{name: "favorites", className: "home-tiles", components: [
				{className: "home-empty", content: "Loading favorites…"}
			]}
		]},
		{name: "editor", kind: "ModalDialog", caption: "Preset", lazy: false, className: "home-editor", components: [
			{kind: "RowGroup", caption: "Name", components: [
				{name: "presetName", kind: "Input", hint: "Morning radio"}
			]},
			{kind: "RowGroup", caption: "Favorite", components: [
				{name: "presetFavorite", kind: "ListSelector", items: []}
			]},
			{kind: "RowGroup", caption: "Rooms (first checked room leads the group)", components: [
				{name: "presetRooms"}
			]},
			{kind: "RowGroup", caption: "Volume", components: [
				{kind: enyo.HFlexBox, align: "center", components: [
					{name: "presetSetVolume", kind: "CheckBox", onChange: "presetVolumeToggled"},
					{name: "presetVolume", kind: "Slider", flex: 1, onChanging: "presetVolumeChanging", onChange: "presetVolumeChanging"},
					{name: "presetVolumeValue", className: "onsno-volume-value"}
				]}
			]},
			{kind: enyo.HFlexBox, components: [
				{name: "presetDelete", kind: "Button", caption: "Delete", className: "enyo-button-negative", onclick: "deletePreset"},
				{kind: "Button", caption: "Cancel", flex: 1, onclick: "closeEditor"},
				{kind: "Button", caption: "Save", flex: 1, className: "enyo-button-affirmative", onclick: "savePreset"}
			]}
		]}
	],

	create: function() {
		this.inherited(arguments);
		this.groups = [];
		this.favorites = [];
		this.presets = JSON.parse(localStorage.getItem("onsno.presets") || "[]");
		this.targetUuid = localStorage.getItem("onsno.homeTarget");
		Recents.onChange = enyo.bind(this, "renderRecents");
		this.renderRecents();
	},
	start: function() {
		if (!this.favoritesLoaded) { this.loadFavorites(); }
		this.renderRecents();
	},
	stop: function() {},
	setStatus: function(s) { this.owner.setStatus(s); },

	setGroups: function(groups) {
		var signature = Household.signature(groups);
		if (signature == this.groupSignature) { return; }
		this.groupSignature = signature;
		this.groups = groups;
		if (!this.targetGroup() && groups.length) { this.targetUuid = groups[0].coordinator.uuid; }
		this.renderTargets();
		this.renderPresets();
		if (!this.favoritesLoaded) { this.loadFavorites(); }
	},

	// The group whose coordinator (or any member) is the saved target room.
	targetGroup: function() {
		for (var i = 0; i < this.groups.length; i++) {
			var g = this.groups[i];
			for (var j = 0; j < g.members.length; j++) {
				if (g.members[j].uuid == this.targetUuid) { return g; }
			}
		}
		return null;
	},
	renderTargets: function() {
		var target = this.targetGroup();
		this.$.targets.destroyControls();
		this.groups.forEach(function(g) {
			this.$.targets.createComponent({kind: "Button", caption: g.name, uuid: g.coordinator.uuid, owner: this,
				className: "home-target" + (g == target ? " enyo-button-blue" : ""), onclick: "targetClick"});
		}, this);
		this.$.targets.render();
	},
	targetClick: function(inSender) {
		this.targetUuid = inSender.uuid;
		localStorage.setItem("onsno.homeTarget", this.targetUuid);
		this.renderTargets();
	},

	// ---- favorites ----
	loadFavorites: function() {
		var self = this;
		Sonos.getFavorites(Household.anyHost(), function(err, favs) {
			if (err) {
				self.$.favorites.destroyControls();
				self.$.favorites.createComponent({className: "home-empty", content: "Couldn't load favorites: " + err.message});
				self.$.favorites.render();
				return;
			}
			self.favoritesLoaded = true;
			self.favorites = favs;
			self.renderFavorites();
			self.renderPresets();
			self.renderRecents();
		});
	},
	renderFavorites: function() {
		this.$.favorites.destroyControls();
		this.favorites.forEach(function(f, i) {
			this.$.favorites.createComponent(this.tile(f.title, f.art, f.isRadio ? "Radio" : "", {favIndex: i, onclick: "favoriteClick"}));
		}, this);
		if (!this.favorites.length) {
			this.$.favorites.createComponent({className: "home-empty", content: "No favorites in My Sonos yet."});
		}
		this.$.favorites.render();
	},
	tile: function(title, art, sub, extra) {
		var t = {className: "home-tile", owner: this, components: [
			{kind: "Image", className: "home-tile-art", src: art || "images/blank.png"},
			{className: "home-tile-title", content: title},
			{className: "home-tile-sub", content: sub || ""}
		]};
		for (var k in extra) { t[k] = extra[k]; }
		return t;
	},
	favoriteClick: function(inSender) {
		var fav = this.favorites[inSender.favIndex], g = this.targetGroup(), self = this;
		if (!g) { return this.setStatus("Pick a room first"); }
		this.setStatus("Starting " + fav.title + " in " + g.name + "…");
		this.playItem(fav, g);
	},
	playItem: function(item, g) {
		var self = this;
		Sonos.playFavorite(g.coordinator, item, function(err) {
			self.setStatus(err ? "Couldn't play " + item.title + ": " + err.message : "Playing " + item.title + " in " + g.name);
			if (!err) { Recents.add(item); }
		});
	},
	// ---- recents ----
	renderRecents: function() {
		// One row of 7 fits across the screen; webOS 3 can't touch-scroll a nested horizontal row.
		this.recents = Recents.list().slice(0, 7);
		this.$.recents.destroyControls();
		this.recents.forEach(function(r, i) {
			// Favorites have better art than what the speaker reports for a stream.
			var fav = this.favoriteByUri(r.uri);
			this.$.recents.createComponent(this.tile(r.title, r.art || (fav && fav.art), this.ago(r.at), {recentIndex: i, onclick: "recentClick"}));
		}, this);
		if (!this.recents.length) {
			this.$.recents.createComponent({className: "home-empty", content: "Things you play show up here."});
		}
		this.$.recents.render();
	},
	ago: function(t) {
		var m = Math.round((new Date().getTime() - t) / 60000);
		if (m < 1) { return "Just now"; }
		if (m < 60) { return m + " min ago"; }
		if (m < 60 * 24) { return Math.round(m / 60) + " hr ago"; }
		return Math.round(m / 1440) + " days ago";
	},
	recentClick: function(inSender) {
		var g = this.targetGroup();
		if (!g) { return this.setStatus("Pick a room first"); }
		this.setStatus("Starting " + this.recents[inSender.recentIndex].title + " in " + g.name + "…");
		this.playItem(this.recents[inSender.recentIndex], g);
	},
	favoriteByUri: function(uri) {
		for (var i = 0; i < this.favorites.length; i++) {
			if (this.favorites[i].uri == uri) { return this.favorites[i]; }
		}
		return null;
	},
	playerByUuid: function(uuid) {
		var all = Household.allPlayers(this.groups);
		for (var i = 0; i < all.length; i++) {
			if (all[i].uuid == uuid) { return all[i]; }
		}
		return null;
	},

	// ---- presets ----
	renderPresets: function() {
		this.$.presets.destroyControls();
		this.presets.forEach(function(p, i) {
			var fav = this.favoriteByUri(p.favoriteUri);
			var rooms = p.rooms.map(function(uuid) { var pl = this.playerByUuid(uuid); return pl ? pl.name : "?"; }, this).join(", ");
			this.$.presets.createComponent(this.tile(p.name, fav && fav.art, rooms, {presetIndex: i, onclick: "presetClick", onmousehold: "presetHold"}));
		}, this);
		this.$.presets.createComponent({className: "home-tile home-tile-new", owner: this, onclick: "newPreset", components: [
			{className: "home-tile-plus", content: "+"},
			{className: "home-tile-title", content: "New preset"},
			{className: "home-tile-sub", content: "Hold a preset to edit it"}
		]});
		this.$.presets.render();
	},
	presetClick: function(inSender) {
		if (this.heldPreset) { this.heldPreset = false; return; }
		var p = this.presets[inSender.presetIndex], self = this;
		var players = p.rooms.map(enyo.bind(this, "playerByUuid")).filter(function(pl) { return pl; });
		if (!players.length) { return this.setStatus("None of " + p.name + "'s rooms were found"); }
		var fav = this.favoriteByUri(p.favoriteUri);
		this.setStatus("Starting " + p.name + "…");
		Sonos.playPreset(players, this.groups, fav, p.volume, function(err) {
			self.setStatus(err ? p.name + ": " + err.message : "Playing " + p.name);
			if (!err && fav) { Recents.add(fav); }
			self.owner.refreshTopology();
		});
	},
	presetHold: function(inSender) {
		this.heldPreset = true;
		this.openEditor(inSender.presetIndex);
	},
	newPreset: function() {
		this.openEditor(-1);
	},
	openEditor: function(index) {
		this.editingIndex = index;
		var target = this.targetGroup();
		var p = index >= 0 ? this.presets[index] : {name: "", favoriteUri: this.favorites.length ? this.favorites[0].uri : "",
			rooms: target ? [target.coordinator.uuid] : [], volume: null};
		this.$.editor.openAtCenter();
		this.$.presetName.setValue(p.name);
		this.$.presetFavorite.setItems(this.favorites.map(function(f) { return {caption: f.title, value: f.uri}; }));
		if (p.favoriteUri) { this.$.presetFavorite.setValue(p.favoriteUri); }
		this.$.presetRooms.destroyControls();
		Household.allPlayers(this.groups).forEach(function(pl) {
			this.$.presetRooms.createComponent({kind: "Item", layoutKind: "HFlexLayout", align: "center", owner: this, components: [
				{kind: "CheckBox", uuid: pl.uuid, checked: p.rooms.indexOf(pl.uuid) >= 0, owner: this, name: "room_" + pl.uuid},
				{content: pl.name, className: "home-room-name", owner: this}
			]});
		}, this);
		this.$.presetRooms.render();
		this.$.presetSetVolume.setChecked(p.volume !== null && p.volume !== undefined);
		this.$.presetVolume.setPosition(p.volume === null || p.volume === undefined ? 25 : p.volume);
		this.presetVolumeToggled();
		this.$.presetDelete.setShowing(index >= 0);
	},
	presetVolumeToggled: function() {
		var on = this.$.presetSetVolume.getChecked();
		this.$.presetVolume.setShowing(on);
		this.$.presetVolumeValue.setContent(on ? Math.round(this.$.presetVolume.getPosition()) : "Leave as is");
	},
	presetVolumeChanging: function(inSender, v) {
		this.$.presetVolumeValue.setContent(Math.round(v));
	},
	closeEditor: function() {
		this.$.editor.close();
	},
	savePreset: function() {
		var rooms = [];
		// Keep the original order for rooms that were already in the preset, so the leader doesn't change.
		var old = this.editingIndex >= 0 ? this.presets[this.editingIndex].rooms : [];
		var checked = Household.allPlayers(this.groups).filter(function(pl) {
			return this.$["room_" + pl.uuid].getChecked();
		}, this).map(function(pl) { return pl.uuid; });
		old.forEach(function(u) { if (checked.indexOf(u) >= 0) { rooms.push(u); } });
		checked.forEach(function(u) { if (rooms.indexOf(u) < 0) { rooms.push(u); } });
		if (!rooms.length) { return this.setStatus("Check at least one room"); }
		var p = {
			name: this.$.presetName.getValue() || "Preset",
			favoriteUri: this.$.presetFavorite.getValue(),
			rooms: rooms,
			volume: this.$.presetSetVolume.getChecked() ? Math.round(this.$.presetVolume.getPosition()) : null
		};
		if (this.editingIndex >= 0) { this.presets[this.editingIndex] = p; } else { this.presets.push(p); }
		this.savePresets();
		this.closeEditor();
	},
	deletePreset: function() {
		this.presets.splice(this.editingIndex, 1);
		this.savePresets();
		this.closeEditor();
	},
	savePresets: function() {
		localStorage.setItem("onsno.presets", JSON.stringify(this.presets));
		this.renderPresets();
	}
});
