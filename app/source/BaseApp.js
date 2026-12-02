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
