// onsno: a full-screen web view onto the Sonos web controller.
enyo.kind({
	name: "Onsno",
	kind: enyo.VFlexBox,
	homeUrl: "https://play.sonos.com/",
	components: [
		{kind: "WebView", name: "web", flex: 1,
			onPageTitleChanged: "titleChanged",
			onLoadStarted: "loadStarted",
			onLoadProgress: "loadProgress",
			onLoadStopped: "loadStopped",
			onError: "webError",
			onAlertDialog: "logDialog"},
		{kind: "Toolbar", className: "onsno-toolbar", components: [
			{name: "back", caption: "Back", onclick: "goBack"},
			{kind: "Control", name: "status", flex: 1, className: "onsno-status", content: "Loading Sonos…"},
			{caption: "Home", onclick: "goHome"},
			{caption: "Reload", onclick: "reload"}
		]}
	],
	create: function() {
		this.inherited(arguments);
		this.probeEngine();
		this.$.web.setUrl(this.homeUrl);
	},
	titleChanged: function(inSender, inTitle, inUrl, inCanGoBack) {
		this.log("title", inTitle, inUrl);
		this.$.status.setContent(inTitle || inUrl);
	},
	loadStarted: function() { this.log("load started"); this.$.status.setContent("Loading…"); },
	loadProgress: function(inSender, inProgress) { this.$.status.setContent("Loading… " + inProgress + "%"); },
	loadStopped: function() { this.log("load stopped"); },
	webError: function(inSender, inMsg) { this.error("web error", inMsg); this.$.status.setContent("Error: " + inMsg); },
	logDialog: function(inSender, inMsg) { this.log("page alert", inMsg); },
	// Log which modern JS features this WebKit can parse; play.sonos.com needs all of them.
	probeEngine: function() {
		var tests = {arrow: "(function(){return (()=>1)();})()", let: "(function(){let a=1;return a;})()",
			classes: "(function(){class A{};return 1;})()", template: "`x`", spread: "[...[1]]",
			optionalChaining: "({})?.a", nullish: "null ?? 1", promise: "typeof Promise", fetch: "typeof fetch"};
		var out = [];
		for (var k in tests) {
			try { out.push(k + "=" + eval(tests[k])); } catch (e) { out.push(k + "=FAIL(" + e.name + ")"); }
		}
		this.log("UA", navigator.userAgent);
		this.log("engine probe", out.join(" "));
	},
	goBack: function() { this.$.web.goBack(); },
	goHome: function() { this.$.web.setUrl(this.homeUrl); },
	reload: function() { this.$.web.reloadPage(); }
});
