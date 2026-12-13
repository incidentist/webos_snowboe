/*global IMPORTS */
// The speakers' JSON API (https://<speaker>:1443/api/v1/...) needs TLS 1.2, which the TouchPad's
// WebKit and node (OpenSSL 0.9.8) can't do. webOS CE ships a newer curl (OpenSSL 1.1) as
// /usr/bin/curl, so this service runs it. Same layout as webOS CE's own node services.
var require = IMPORTS.require;
var child_process = require('child_process');

function OnsnoService() {}
OnsnoService.prototype = { setup: function() {} };
