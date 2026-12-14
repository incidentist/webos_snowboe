// Headless app (noWindow). Opens the normal card or the Exhibition window depending on how we
// were launched (same pattern as nowplaying, from Palm's ExhibitionMode sample).
enyo.kind({
	name: "BaseApp",
	kind: "Component",
	components: [
		{kind: "ApplicationEvents", onLoad: "launch", onApplicationRelaunch: "launch",
			onWindowParamsChange: "windowParamsChanged"}
	],
	launch: function() {
		var p = enyo.windowParams || {};
		// One-time move of settings from the app's old id (onsno): launch with {"importSettings": {key: value}}.
		// localStorage lives in LunaSysMgr's memory, so writing the database file directly doesn't take.
		if (p.importSettings) {
			for (var k in p.importSettings) {
				if (/^snowboe\./.test(k)) { localStorage.setItem(k, p.importSettings[k]); }
			}
		}
		if (p.preview) {
			// palm-launch -p '{"preview":true}' shows the Exhibition view in a normal card, for testing.
			enyo.windows.openWindow("exhibitionview.html", "ExhibitionPreview", p);
		} else if (p.dockMode || p.windowType == "dockModeWindow") {
			this.dockWindow = this.openOrActivate(this.dockWindow, "exhibitionview.html", "ExhibitionView", p, {window: "dockMode"});
		} else {
			this.appWindow = this.openOrActivate(this.appWindow, "appview.html", "App", p, {});
		}
	},
	openOrActivate: function(win, url, name, params, attrs) {
		if (win && !win.closed) {
			enyo.windows.activateWindow(win, params);
			return win;
		}
		return enyo.windows.openWindow(url, name, params, attrs);
	},
	// The child windows tell us when they close.
	windowParamsChanged: function() {
		var p = enyo.windowParams || {};
		if (p.cmd == "unload") {
			if (p.source == "App") {
				this.appWindow = null;
			} else if (p.source == "ExhibitionView") {
				this.dockWindow = null;
			}
		}
	}
});

// Tell the headless root window that a child window went away.
function notifyRootClosed(name) {
	var root = enyo.windows.getRootWindow();
	if (root) {
		enyo.windows.setWindowParams(root, {source: name, cmd: "unload"});
	}
}

// webOS 3's WebKit doesn't apply "@media (orientation: portrait)", so mark the body instead
// and write portrait rules as ".portrait ...".
function updateOrientationClass() {
	var b = document.body;
	if (!b) { return; }
	var portrait = window.innerHeight > window.innerWidth;
	b.className = b.className.replace(/\s*\b(portrait|landscape)\b/g, "") + (portrait ? " portrait" : " landscape");
}
window.addEventListener("resize", updateOrientationClass, false);
window.addEventListener("load", updateOrientationClass, false);
