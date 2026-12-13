// A multi-select row of chips: groups first, then rooms.
// A group chip is "on" exactly when all of its rooms are selected, so:
//   tapping a group selects all of its rooms (and the group lights up);
//   unselecting one of its rooms turns the group off but leaves its other rooms selected;
//   tapping a lit group unselects all of its rooms.
// selected is an ordered list of player uuids; the first one leads when rooms get grouped.
enyo.kind({
	name: "RoomPicker",
	kind: enyo.Control,
	className: "picker",
	events: {
		onChange: "",     // (inSender, selectedUuids)
		onGroupHold: "",  // (inSender, group) on a saved group
		onNewGroup: ""    // the "+ Group" chip
	},
	published: {
		showNewGroup: false
	},
	create: function() {
		this.inherited(arguments);
		this.players = [];
		this.groups = [];
		this.selected = [];
	},
	// players: [{uuid, name}]; groups: [{name, rooms: [uuid], saved: bool, sub: string}]
	setup: function(players, groups) {
		this.players = players;
		var known = {};
		players.forEach(function(p) { known[p.uuid] = true; });
		// Only rooms that exist right now count toward a group.
		this.groups = groups.map(function(g) {
			var out = {}, k;
			for (k in g) { out[k] = g[k]; }
			out.rooms = g.rooms.filter(function(u) { return known[u]; });
			return out;
		}).filter(function(g) { return g.rooms.length > 0; });
		this.selected = this.selected.filter(function(u) { return known[u]; });
		this.renderChips();
	},
	getSelected: function() { return this.selected.slice(0); },
	setSelected: function(uuids) {
		this.selected = (uuids || []).slice(0);
		this.renderChips();
	},
	isOn: function(uuid) { return this.selected.indexOf(uuid) >= 0; },
	groupOn: function(g) {
		for (var i = 0; i < g.rooms.length; i++) {
			if (!this.isOn(g.rooms[i])) { return false; }
		}
		return g.rooms.length > 0;
	},
	renderChips: function() {
		this.destroyControls();
		this.groups.forEach(function(g, i) {
			this.createComponent({className: "picker-chip picker-group" + (this.groupOn(g) ? " picker-on" : "") + (g.saved ? "" : " picker-live"),
				groupIndex: i, owner: this, onclick: "chipClick", onmousehold: "chipHold", components: [
					{className: "picker-chip-name", content: g.name, owner: this},
					{className: "picker-chip-sub", content: g.sub || "", owner: this}
				]});
		}, this);
		if (this.showNewGroup) {
			this.createComponent({className: "picker-chip picker-new", owner: this, onclick: "newGroupClick", components: [
				{className: "picker-chip-name", content: "+ Group", owner: this},
				{className: "picker-chip-sub", content: "Save rooms", owner: this}
			]});
		}
		if (this.groups.length || this.showNewGroup) {
			this.createComponent({className: "picker-break", owner: this});
		}
		this.players.forEach(function(p) {
			this.createComponent({className: "picker-chip" + (this.isOn(p.uuid) ? " picker-on" : ""), uuid: p.uuid, owner: this,
				onclick: "chipClick", components: [
					{className: "picker-chip-name", content: p.name, owner: this}
				]});
		}, this);
		this.render();
	},
	chipClick: function(inSender) {
		// A hold also ends in a click; ignore that one.
		if (new Date().getTime() - (this.heldAt || 0) < 1500) { this.heldAt = 0; return; }
		if (inSender.uuid) {
			var at = this.selected.indexOf(inSender.uuid);
			if (at >= 0) { this.selected.splice(at, 1); } else { this.selected.push(inSender.uuid); }
		} else {
			var g = this.groups[inSender.groupIndex];
			if (this.groupOn(g)) {
				this.selected = this.selected.filter(function(u) { return g.rooms.indexOf(u) < 0; });
			} else {
				g.rooms.forEach(function(u) { if (!this.isOn(u)) { this.selected.push(u); } }, this);
			}
		}
		this.renderChips();
		this.doChange(this.getSelected());
	},
	chipHold: function(inSender) {
		var g = this.groups[inSender.groupIndex];
		if (!g || !g.saved) { return; }
		this.heldAt = new Date().getTime();
		this.doGroupHold(g);
	},
	newGroupClick: function() {
		this.doNewGroup();
	}
});
