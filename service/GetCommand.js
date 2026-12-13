/*global child_process */
// get {host: "192.168.1.20", path: "/api/v1/households/<id>/areas"} -> {returnValue, status, body}
// Only GETs to a LAN speaker's port 1443 API, so the service can't be used to fetch anything else.
var GetCommand = function() {};
GetCommand.prototype = {
	// Sonos's own controllers send this fixed key; the speakers' local API accepts it without a sign-in.
	apiKey: "123e4567-e89b-12d3-a456-426655440000",
	run: function(future) {
		var args = this.controller.args || {};
		var host = String(args.host || ""), path = String(args.path || "");
		if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || !/^\/api\/v1\/[A-Za-z0-9_.:\/\-]*$/.test(path)) {
			future.result = {returnValue: false, errorText: "bad host or path"};
			return;
		}
		var argv = ["--silent", "--insecure", "--max-time", "6", "--write-out", "\n%{http_code}",
			"--header", "X-Sonos-Api-Key: " + this.apiKey, "https://" + host + ":1443" + path];
		child_process.execFile("/usr/bin/curl", argv, {timeout: 10000}, function(err, stdout, stderr) {
			if (err && !stdout) {
				future.result = {returnValue: false, errorText: "curl failed: " + String(err) + " " + (stderr || "")};
				return;
			}
			var cut = stdout.lastIndexOf("\n");
			var status = parseInt(stdout.slice(cut + 1), 10) || 0, body = stdout.slice(0, cut), json = null;
			try { json = JSON.parse(body); } catch (e) {}
			future.result = {returnValue: status == 200, status: status, body: json, errorText: status == 200 ? undefined : "HTTP " + status};
		});
	}
};
