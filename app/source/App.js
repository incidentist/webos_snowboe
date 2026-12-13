// The card: Home (presets + favorites) and System (all rooms) tabs over one household.
enyo.kind({
	name: "App",
	kind: enyo.VFlexBox,
	className: "onsno",
	components: [
		{kind: "ApplicationEvents", onUnload: "unload", onWindowRotated: "rotated"},
		{name: "pane", kind: "Pane", flex: 1, onSelectView: "viewSelected", components: [
			{name: "home", kind: "HomeView"},
			{name: "system", kind: "SystemView"}
		]},
		{kind: "Toolbar", className: "onsno-toolbar", components: [
			{name: "tabs", kind: "RadioToolButtonGroup", onChange: "tabChange", components: [
				{caption: "Home", value: "home"},
				{caption: "System", value: "system"}
			]},
			{kind: "Control", flex: 1},
			{name: "status", kind: "Control", className: "onsno-status"},
			{kind: "Control", className: "onsno-seed-label", content: "Speaker IP"},
			{name: "seed", kind: "ToolInput", className: "onsno-seed", hint: "192.168.x.x"},
			{caption: "Connect", onclick: "connectClick"}
		]}
	],
	create: function() {
		this.inherited(arguments);
		this.$.seed.setValue(Household.getSeed());
		// Launching with {"room": ...} means "show me that room", which lives on the System tab.
		var tab = (enyo.windowParams || {}).room ? "system" : (localStorage.getItem("onsno.tab") || "home");
		this.$.tabs.setValue(tab);
		this.$.pane.selectViewByName(tab);
		this.refreshTopology();
		this.topologyTimer = setInterval(enyo.bind(this, "refreshTopology"), 15000);
	},
	tabChange: function(inSender) {
		var name = inSender.getValue();
		localStorage.setItem("onsno.tab", name);
		this.$.pane.selectViewByName(name);
	},
	viewSelected: function(inSender, inView, inPrevious) {
		if (inPrevious && inPrevious.stop) { inPrevious.stop(); }
		if (inView && inView.start) { inView.start(); }
	},
	setStatus: function(s) { this.$.status.setContent(s); },
	connectClick: function() {
		Household.setSeed(this.$.seed.getValue().replace(/^\s+|\s+$/g, ""));
		this.refreshTopology();
	},
	// The resize event doesn't always come with a rotation (a turn end for end keeps the size),
	// so check the orientation here and on every topology refresh too.
	rotated: function() { updateOrientationClass(); },
	refreshTopology: function() {
		var self = this;
		updateOrientationClass();
		Household.load(function(err, groups) {
			if (err) { return self.setStatus(err.message); }
			self.$.home.setGroups(groups);
			self.$.system.setGroups(groups);
		});
	},
	unload: function() {
		clearInterval(this.topologyTimer);
		this.$.home.stop();
		this.$.system.stop();
		notifyRootClosed("App");
	}
});
