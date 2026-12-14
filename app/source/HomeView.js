// The "Home" tab: presets and Sonos favorites as tiles. Tap to play in the chosen room.
// A preset is snowboe's own: a favorite + a set of rooms to group + an optional volume (saved in localStorage).
enyo.kind({
	name: "HomeView",
	kind: enyo.VFlexBox,
	className: "snowboe home",
	components: [
		{className: "home-target-row", components: [
			{className: "home-label", content: "Play in"},
			{name: "targets", kind: "RoomPicker", onChange: "targetsChanged"}
		]},
		{kind: "Scroller", flex: 1, components: [
			{name: "recentsHeading", className: "snowboe-heading", content: "Recently played"},
			{name: "recents", className: "home-tiles home-row"},
			{className: "snowboe-heading", content: "Presets"},
			{name: "presets", className: "home-tiles"},
			{className: "snowboe-heading", content: "Favorites"},
			{name: "favorites", className: "home-tiles", components: [
				{className: "home-empty", content: "Loading favorites…"}
			]}
		]},
		// Custom icons for favorites: pick an image from the TouchPad's files (USB storage).
		{name: "iconPicker", kind: "FilePicker", fileType: "image", previewLabel: "Icon", onPickFile: "iconPicked"},
		{name: "iconRemover", kind: "ModalDialog", caption: "Custom icon", className: "home-editor", components: [
			{name: "iconRemoverText", className: "home-dialog-text"},
			{kind: enyo.HFlexBox, components: [
				{kind: "Button", caption: "Cancel", flex: 1, onclick: "closeIconRemover"},
				{kind: "Button", caption: "Remove", flex: 1, className: "enyo-button-negative", onclick: "removeIcon"}
			]}
		]},
		{name: "editor", kind: "ModalDialog", caption: "Preset", lazy: false, className: "home-editor", components: [
			{kind: "RowGroup", caption: "Name", components: [
				{name: "presetName", kind: "Input", hint: "Morning radio"}
			]},
			{kind: "RowGroup", caption: "Favorite", components: [
				{name: "presetFavorite", kind: "ListSelector", items: []}
			]},
			{kind: "RowGroup", caption: "Rooms (the first one you pick leads the group)", components: [
				{name: "presetRooms", kind: "RoomPicker", className: "picker picker-dialog"}
			]},
			{kind: "RowGroup", caption: "Volume", components: [
				{kind: enyo.HFlexBox, align: "center", components: [
					{name: "presetSetVolume", kind: "CheckBox", onChange: "presetVolumeToggled"},
					{name: "presetVolume", kind: "Slider", flex: 1, onChanging: "presetVolumeChanging", onChange: "presetVolumeChanging"},
					{name: "presetVolumeValue", className: "snowboe-volume-value"}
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
		this.presets = JSON.parse(localStorage.getItem("snowboe.presets") || "[]");
		// The rooms to play in. Older versions saved a single room as snowboe.homeTarget.
		var old = localStorage.getItem("snowboe.homeTarget");
		this.targetUuids = JSON.parse(localStorage.getItem("snowboe.homeTargets") || (old ? JSON.stringify([old]) : "[]"));
		this.areas = Household.cachedAreas();
		Recents.onChange = enyo.bind(this, "renderRecents");
		this.renderRecents();
	},
	start: function() {
		if (!this.favoritesLoaded) { this.loadFavorites(); }
		this.renderRecents();
	},
	stop: function() {},
	setStatus: function(s) { this.owner.setStatus(s); },
	// A webOS banner notification (the system's toast), for errors worth noticing.
	banner: function(text) {
		try { enyo.windows.addBannerMessage(text, "{}"); } catch (e) { console.log("snowboe: " + text); }
	},

	setGroups: function(groups) {
		this.refreshAreas();
		var signature = Household.signature(groups);
		if (signature == this.groupSignature) { return; }
		this.groupSignature = signature;
		this.groups = groups;
		this.renderTargets();
		// Rooms that went away drop out of the selection; with nothing left, start with the first group.
		if (!this.targetUuids.length && groups.length) {
			this.targetUuids = groups[0].members.map(function(m) { return m.uuid; });
			this.$.targets.setSelected(this.targetUuids);
		}
		this.renderPresets();
		if (!this.favoritesLoaded) { this.loadFavorites(); }
	},

	renderTargets: function() {
		var players = Household.allPlayers(this.groups);
		this.$.targets.setSelected(this.targetUuids);
		this.$.targets.setup(players, Household.pickerGroups(this.groups, this.areas));
		this.targetUuids = this.$.targets.getSelected();
	},
	// The Sonos app's saved groups. setGroups runs on every topology refresh (15 s), so a failed or lost
	// answer is simply asked for again; after a success, re-read at most once a minute.
	refreshAreas: function(force) {
		var now = new Date().getTime(), self = this;
		if (!force && (now - (this.areasAt || 0) < 60000 || now - (this.areasAsked || 0) < 12000)) { return; }
		this.areasAsked = now;
		Household.loadAreas(function(err, areas) {
			self.areasAsked = 0;
			if (err) { console.log("snowboe: Sonos saved groups unavailable: " + err.message); return; }
			self.areasAt = new Date().getTime();
			if (JSON.stringify(areas) == JSON.stringify(self.areas)) { return; }
			self.areas = areas;
			self.renderTargets();
		});
	},
	targetsChanged: function(inSender, uuids) {
		this.targetUuids = uuids;
		localStorage.setItem("snowboe.homeTargets", JSON.stringify(uuids));
	},
	// The players to play in, in the order they were picked.
	targetPlayers: function() {
		return this.targetUuids.map(enyo.bind(this, "playerByUuid")).filter(function(p) { return p; });
	},
	// The Sonos group that is exactly the picked rooms, if there is one (then nothing needs regrouping).
	exactGroup: function(players) {
		var uuids = players.map(function(p) { return p.uuid; });
		for (var i = 0; i < this.groups.length; i++) {
			var g = this.groups[i];
			if (Household.sameRooms(uuids, g.members.map(function(m) { return m.uuid; }))) { return g; }
		}
		return null;
	},
	targetLabel: function(players) {
		var uuids = players.map(function(p) { return p.uuid; }), named = this.areas || [];
		for (var i = 0; i < named.length; i++) {
			if (Household.sameRooms(uuids, named[i].rooms)) { return named[i].name; }
		}
		return players.map(function(p) { return p.name; }).join(" + ");
	},

	// ---- favorites ----
	loadFavorites: function() {
		var self = this;
		if (!Household.anyHost()) { return; }   // setGroups calls this again once a speaker answers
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
			this.$.favorites.createComponent(this.tile(f.title, this.artFor(f), f.isRadio ? "Radio" : "", {favIndex: i, onclick: "favoriteClick", onmousehold: "favoriteHold"}));
			this.checkArt(f);
		}, this);
		if (!this.favorites.length) {
			this.$.favorites.createComponent({className: "home-empty", content: "No favorites in My Sonos yet."});
		}
		this.$.favorites.render();
	},
	// A tile's art as a CSS background: the item's art over a placeholder for its kind, so the placeholder
	// shows when there's no art or the art URL doesn't load.
	artFor: function(item, fallbackArt) {
		var custom = item.uri && HomeView.icons()[item.uri];
		var layers = [custom, item.art || fallbackArt, "images/kinds/" + Sonos.artKind(item) + ".png"].filter(function(u) { return u; });
		return "background-image: " + layers.map(function(u) { return "url('" + String(u).replace(/'/g, "%27").replace(/"/g, "%22") + "')"; }).join(", ") + ";";
	},
	tile: function(title, art, sub, extra) {
		var t = {className: "home-tile", owner: this, components: [
			{className: "home-tile-art", style: art},
			{className: "home-tile-title", content: title},
			{className: "home-tile-sub", content: sub || ""}
		]};
		for (var k in extra) { t[k] = extra[k]; }
		return t;
	},
	favoriteClick: function(inSender) {
		if (this.heldFavorite) { this.heldFavorite = false; return; }
		this.playItem(this.favorites[inSender.favIndex]);
	},
	// Note favorites whose Sonos art doesn't load, so they count as having no art.
	checkArt: function(f) {
		if (!f.art || f.artBroken !== undefined) { return; }
		var img = new Image();
		img.onload = function() { f.artBroken = false; };
		img.onerror = function() { f.artBroken = true; };
		img.src = f.art;
	},
	// Hold a favorite: one with a custom icon offers to remove it; one with no art of its own picks an image.
	favoriteHold: function(inSender) {
		var f = this.favorites[inSender.favIndex];
		this.heldFavorite = true;
		this.iconFavorite = f;
		if (HomeView.icons()[f.uri]) {
			this.$.iconRemover.openAtCenter();
			this.$.iconRemoverText.setContent("Remove the icon you picked for " + f.title + "?");
			this.$.iconRemover.applyBoundsInfo();
		} else if (f.art && f.artBroken !== true) {
			this.setStatus(f.title + " already has art from Sonos");
		} else {
			this.$.iconPicker.pickFile();
		}
	},
	refreshTiles: function() {
		this.renderFavorites();
		this.renderRecents();
		this.renderPresets();
	},
	iconPicked: function(inSender, files) {
		var file = files && files[0], f = this.iconFavorite;
		if (!file || !file.fullPath || !f) { return; }
		// extractfs serves a 300x300 center crop of the image (mode 4), so the icon is square and small.
		HomeView.setIcon(f.uri, "file:///var/luna/data/extractfs" + file.fullPath + ":0:0:300:300:4");
		this.refreshTiles();
	},
	closeIconRemover: function() {
		this.$.iconRemover.close();
	},
	removeIcon: function() {
		this.$.iconRemover.close();
		if (this.iconFavorite) { HomeView.setIcon(this.iconFavorite.uri, null); }
		this.refreshTiles();
	},
	// Play in the picked rooms. If they aren't already one Sonos group, group them first
	// (and drop rooms that aren't picked from that group), like a preset does.
	playItem: function(item) {
		var players = this.targetPlayers(), self = this;
		if (!players.length) { return this.setStatus("Pick a room first"); }
		var where = this.targetLabel(players), g = this.exactGroup(players);
		this.setStatus("Starting " + item.title + " in " + where + "…");
		var done = function(err) {
			self.setStatus(err ? "Couldn't play " + item.title + ": " + err.message : "Playing " + item.title + " in " + where);
			if (err && err.unavailable) { self.banner("Couldn't play " + item.title + ": " + err.message); }
			if (!err) { Recents.add(item); }
			if (!g) { self.owner.refreshTopology(); }
		};
		if (g) { return Sonos.playFavorite(g.coordinator, item, done); }
		Sonos.playPreset(this.leadFirst(players), this.groups, item, null, done);
	},
	// Lead with a room that already coordinates other picked rooms, so less has to move.
	leadFirst: function(players) {
		var uuids = players.map(function(p) { return p.uuid; }), best = null, bestCount = 1;
		this.groups.forEach(function(g) {
			if (uuids.indexOf(g.coordinator.uuid) < 0) { return; }
			var n = g.members.filter(function(m) { return uuids.indexOf(m.uuid) >= 0; }).length;
			if (n > bestCount) { best = g.coordinator.uuid; bestCount = n; }
		});
		if (!best) { return players; }
		return players.filter(function(p) { return p.uuid == best; }).concat(players.filter(function(p) { return p.uuid != best; }));
	},
	// ---- recents ----
	renderRecents: function() {
		// One row of 7 fits across the screen; webOS 3 can't touch-scroll a nested horizontal row.
		this.recents = Recents.list().slice(0, 7);
		this.$.recents.destroyControls();
		this.recents.forEach(function(r, i) {
			// Favorites have better art than what the speaker reports for a stream.
			var fav = this.favoriteByUri(r.uri);
			this.$.recents.createComponent(this.tile(r.title, this.artFor(fav || r, r.art), this.ago(r.at), {recentIndex: i, onclick: "recentClick"}));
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
		this.playItem(this.recents[inSender.recentIndex]);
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
			this.$.presets.createComponent(this.tile(p.name, fav ? this.artFor(fav) : this.artFor({}), rooms, {presetIndex: i, onclick: "presetClick", onmousehold: "presetHold"}));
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
			if (err && err.unavailable) { self.banner("Couldn't play " + p.name + ": " + err.message); }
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
		var p = index >= 0 ? this.presets[index] : {name: "", favoriteUri: this.favorites.length ? this.favorites[0].uri : "",
			rooms: this.targetUuids.slice(0), volume: null};
		this.$.editor.openAtCenter();
		this.$.presetName.setValue(p.name);
		this.$.presetFavorite.setItems(this.favorites.map(function(f) { return {caption: f.title, value: f.uri}; }));
		if (p.favoriteUri) { this.$.presetFavorite.setValue(p.favoriteUri); }
		this.$.presetRooms.setSelected(p.rooms);
		this.renderPresetGroups();
		this.$.presetSetVolume.setChecked(p.volume !== null && p.volume !== undefined);
		this.$.presetVolume.setPosition(p.volume === null || p.volume === undefined ? 25 : p.volume);
		this.presetVolumeToggled();
		this.$.presetDelete.setShowing(index >= 0);
		this.$.editor.applyBoundsInfo();   // center on the filled-in size
	},
	renderPresetGroups: function() {
		this.$.presetRooms.setup(Household.allPlayers(this.groups), Household.pickerGroups(this.groups, this.areas));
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
		// The picker keeps pick order, and the preset's existing rooms come first, so the leader doesn't change.
		var rooms = this.$.presetRooms.getSelected();
		if (!rooms.length) { return this.setStatus("Pick at least one room"); }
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
		localStorage.setItem("snowboe.presets", JSON.stringify(this.presets));
		this.renderPresets();
	}
});

// Custom favorite icons, by favorite URI: {uri: image URL}.
HomeView.icons = function() {
	try { return JSON.parse(localStorage.getItem("snowboe.favIcons") || "{}"); } catch (e) { return {}; }
};
HomeView.setIcon = function(uri, url) {
	var icons = HomeView.icons();
	if (url) { icons[uri] = url; } else { delete icons[uri]; }
	localStorage.setItem("snowboe.favIcons", JSON.stringify(icons));
};
