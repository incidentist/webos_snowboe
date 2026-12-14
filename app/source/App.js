// The card: Home (presets + favorites) and System (all rooms) tabs over one household.
enyo.kind({
	name: "App",
	kind: enyo.VFlexBox,
	className: "snowboe",
	components: [
		{kind: "ApplicationEvents", onUnload: "unload", onWindowRotated: "rotated", onWindowActivated: "activated"},
		// Wi-Fi coming back (or changing networks) is the moment to look for speakers again.
		{name: "connection", kind: "PalmService", service: "palm://com.palm.connectionmanager/", method: "getstatus",
			subscribe: true, onResponse: "connectionChanged"},
		{name: "pane", kind: "Pane", flex: 1, onSelectView: "viewSelected", components: [
			{name: "home", kind: "HomeView"},
			{name: "system", kind: "SystemView"}
		]},
		{kind: "Toolbar", className: "snowboe-toolbar", components: [
			{name: "tabs", kind: "RadioToolButtonGroup", onChange: "tabChange", components: [
				{caption: "Home", value: "home"},
				{caption: "System", value: "system"}
			]},
			{name: "status", kind: "Control", className: "snowboe-status"}
		]},
		// The app menu (tap the app name in the top-left corner).
		{kind: "AppMenu", components: [
			{caption: "Speakers", onclick: "openSpeakers"}
		]},
		{name: "speakers", kind: "ModalDialog", caption: "Speakers", lazy: false, className: "home-editor", components: [
			{name: "speakersState", className: "speakers-state"},
			{kind: "RowGroup", caption: "Found on this Wi-Fi", components: [
				{name: "speakersList"}
			]},
			{kind: "RowGroup", caption: "Speaker IP (only if none are found)", components: [
				{name: "seed", kind: "Input", hint: "192.168.x.x"}
			]},
			{kind: enyo.HFlexBox, components: [
				{kind: "Button", caption: "Search again", flex: 1, onclick: "searchAgain"},
				{kind: "Button", caption: "Done", flex: 1, className: "enyo-button-affirmative", onclick: "speakersDone"}
			]}
		]}
	],
	create: function() {
		this.inherited(arguments);
		Household.onDiscovery(enyo.bind(this, "discoveryChanged"));
		Household.startDiscovery();
		this.$.connection.call();
		// Launching with {"room": ...} means "show me that room", which lives on the System tab.
		var tab = (enyo.windowParams || {}).room ? "system" : (localStorage.getItem("snowboe.tab") || "home");
		this.$.tabs.setValue(tab);
		this.$.pane.selectViewByName(tab);
		this.refreshTopology();
		this.topologyTimer = setInterval(enyo.bind(this, "refreshTopology"), 15000);
	},
	tabChange: function(inSender) {
		var name = inSender.getValue();
		localStorage.setItem("snowboe.tab", name);
		this.$.pane.selectViewByName(name);
	},
	viewSelected: function(inSender, inView, inPrevious) {
		if (inPrevious && inPrevious.stop) { inPrevious.stop(); }
		if (inView && inView.start) { inView.start(); }
	},
	// Messages fade after 10 s; connection problems are re-reported by the next refresh anyway.
	setStatus: function(s) {
		this.$.status.setContent(s);
		clearTimeout(this.statusTimer);
		if (s) { this.statusTimer = setTimeout(enyo.bind(this, function() { this.$.status.setContent(""); }), 10000); }
	},
	// ---- staying connected ----
	discoveryChanged: function() {
		// A speaker turning up while we're cut off: try it now rather than at the next tick.
		if (!Household.connected) { this.refreshTopology(); }
		if (this.$.speakers.isOpen) { this.renderSpeakers(); }
	},
	activated: function() {
		this.refreshTopology();
	},
	connectionChanged: function(inSender, r) {
		var wifi = (r && r.wifi && r.wifi.state) || "";
		if (wifi == this.wifiState) { return; }
		var was = this.wifiState;
		this.wifiState = wifi;
		if (wifi == "connected" && was) {
			Household.lastHost = null;
			Household.startDiscovery();
			this.refreshTopology();
		} else if (wifi == "disconnected") {
			this.setStatus("Wi-Fi is off");
		}
	},
	openSpeakers: function() {
		this.$.speakers.openAtCenter();
		this.$.seed.setValue(Household.getSeed());
		this.renderSpeakers();
	},
	renderSpeakers: function() {
		var list = [], k;
		for (k in Household.discovered) { list.push(Household.discovered[k]); }
		list.sort(function(a, b) { return a.name < b.name ? -1 : 1; });
		this.$.speakersState.setContent(Household.connected ? "Connected through " + Household.lastHost :
			"Not connected. snowboe keeps looking, and connects as soon as a speaker answers.");
		this.$.speakersList.destroyControls();
		list.forEach(function(d) {
			this.$.speakersList.createComponent({kind: "Item", layoutKind: "HFlexLayout", owner: this, components: [
				{content: d.name, flex: 1, owner: this},
				{content: d.host, className: "speakers-ip", owner: this}
			]});
		}, this);
		if (!list.length) {
			this.$.speakersList.createComponent({kind: "Item", content: "None yet. Speakers show up here as they answer.", className: "speakers-none", owner: this});
		}
		this.$.speakersList.render();
		// The list grows as speakers answer; center the dialog on its new size.
		this.$.speakers.applyBoundsInfo();
	},
	searchAgain: function() {
		Household.discovered = {};
		Household.lastHost = null;
		Household.startDiscovery();
		this.renderSpeakers();
		this.refreshTopology();
	},
	speakersDone: function() {
		var seed = this.$.seed.getValue().replace(/^\s+|\s+$/g, "");
		if (seed != Household.getSeed()) {
			Household.setSeed(seed);
			Household.lastHost = null;
			this.refreshTopology();
		}
		this.$.speakers.close();
	},
	// The resize event doesn't always come with a rotation (a turn end for end keeps the size),
	// so check the orientation here and on every topology refresh too.
	rotated: function() { updateOrientationClass(); },
	refreshTopology: function() {
		var self = this;
		updateOrientationClass();
		Household.load(function(err, groups) {
			if (err) {
				self.hadError = true;
				self.$.system.setEmptyText(err.message);
				return self.setStatus(err.message);
			}
			if (self.hadError) { self.hadError = false; self.setStatus(""); }

			self.$.home.setGroups(groups);
			self.$.system.setGroups(groups);
		});
	},
	unload: function() {
		clearInterval(this.topologyTimer);
		Household.stopDiscovery();
		this.$.home.stop();
		this.$.system.stop();
		notifyRootClosed("App");
	}
});
