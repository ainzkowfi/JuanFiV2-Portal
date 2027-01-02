function vendoUrl(path) {
	var v = String(vendorIpAddress == null ? "" : vendorIpAddress).trim().replace(/\/+$/, "");
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) { v = "http://" + v; }
	return v + path;
}

function routerSiteGuard(cb, quiet, retried) {
	var done = false;
	var expected = "";
	function finish(ok) {
		if (done) { return; }
		done = true;
		if (ok) { try { window.__siteGuardOkAt = Date.now(); window.__siteGuardOkVal = expected; } catch (eS) {} try { window.__routerOnline = true; } catch (eRO) {} try { cb(); } catch (e) {} return; }
		if (!quiet) {
			try {
				$.toast({ title: "Not connected", content: "Not connected to the hotspot Wi-Fi. Reconnect to this hotspot and try again.", type: "error", delay: 6000 });
			} catch (e) {}
		}
	}
	try {
		if (typeof siteIdSuffix !== "undefined" && siteIdSuffix && !__siteIdFallback) { expected = String(siteIdSuffix).toUpperCase(); }
	} catch (e) {}
	if (!expected) {
		// The first site-id fetch may have failed. Ask once more before refusing.
		if (!retried && typeof loadSiteId === "function") {
			try {
				window.__siteIdPromise = null;
				loadSiteId().always(function () { routerSiteGuard(cb, quiet, true); });
				return;
			} catch (eR) {}
		}
		finish(false);
		return;
	}
	try {
		if (window.__siteGuardOkVal === expected && window.__siteGuardOkAt && (Date.now() - window.__siteGuardOkAt) < 2000) { finish(true); return; }
	} catch (eReuse) {}
	function check(attempt) {
		try {
			$.ajax({
				type: "GET",
				url: "/data/site-id.txt?date=" + (new Date().getTime()),
				timeout: ROUTER_TIMEOUT,
				cache: false,
				dataType: "text"
			}).done(function (data) {
				var m = String(data == null ? "" : data).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
				if (!/^[A-Z0-9]{4,32}$/.test(m) || m !== expected) {
					// One more try covers a router that is busy with another request.
					if (attempt < 1) { setTimeout(function () { check(attempt + 1); }, 300); return; }
					finish(false);
					return;
				}
				finish(m === expected);
			}).fail(function () {
				if (attempt < 1) { setTimeout(function () { check(attempt + 1); }, 300); return; }
				finish(false);
			});
		} catch (e) {
			if (attempt < 1) { setTimeout(function () { check(attempt + 1); }, 300); return; }
			finish(false);
		}
	}
	check(0);
}

function loadSettings() {
	var d = $.Deferred();
	function tryOne(url, next) {
		try {
			$.ajax({
				type: "GET",
				url: url + "?t=" + new Date().getTime(),
				dataType: "text",
				timeout: ROUTER_TIMEOUT,
				cache: false
			})
			.done(function (text) { __settingsText = text; d.resolve(text); })
			.fail(function () { if (next) { next(); } else { d.resolve(""); } });
		} catch (e) { if (next) { next(); } else { d.resolve(""); } }
	}
	// settings.json only: settings.local.json does not exist in real
	// deployments, so asking for it just bought a 404 on every boot.
	// The relative retry covers pages served from a non-root path.
	tryOne("/settings.json", function () { tryOne("settings.json", null); });
	return d.promise();
}

function applySettings(text) {
	try {
		var __setJson = null;
		try {

			__setJson = JSON.parse(String(text || "{}").replace(/^\uFEFF/, ""));
		} catch (e3) {

			__settingsLoadError = String((e3 && e3.message) || e3);
		}
		if (__setJson) {
		__settingsProblems = validateSettings(__setJson);
		if (typeof __setJson.isMultiVendo === "boolean") { isMultiVendo = __setJson.isMultiVendo; }
		if (typeof __setJson.multiVendoOption === "number") { multiVendoOption = __setJson.multiVendoOption; }
		if (__setJson.multiVendoAddresses instanceof Array) { multiVendoAddresses = __setJson.multiVendoAddresses; }
		if (typeof __setJson.vendorIpAddress === "string" && __setJson.vendorIpAddress) { vendorIpAddress = __setJson.vendorIpAddress; }
		if (typeof __setJson.brandHeaderHtml === "string" && __setJson.brandHeaderHtml) { brandHeaderHtml = __setJson.brandHeaderHtml; }
		if (typeof __setJson.footerSocialUrl === "string" && __setJson.footerSocialUrl) { footerSocialUrl = __setJson.footerSocialUrl; }
		if (typeof __setJson.footerSocialLabel === "string" && __setJson.footerSocialLabel) { footerSocialLabel = __setJson.footerSocialLabel; }
		if (typeof __setJson.footerSocialIcon === "string" && __setJson.footerSocialIcon) { footerSocialIcon = __setJson.footerSocialIcon; }
		if (typeof __setJson.currency === "string" && __setJson.currency) { currencySym = __setJson.currency; }
		if (typeof __setJson.showMemberSection === "boolean") { showMemberSection = __setJson.showMemberSection; }
		if (typeof __setJson.macAsVoucherCode === "boolean") { macAsVoucherCode = __setJson.macAsVoucherCode; }
		}
	} catch (e) {}
}

function reportSettingsError() {
	var broken = !!__settingsLoadError;
	var problems = __settingsProblems || [];
	if (!broken && !problems.length) { return; }
	var msg = broken
		? "settings.json is not valid JSON, all settings fell back to defaults. " + __settingsLoadError
		: "settings.json has " + problems.length + " problem(s): " + problems.join("; ");
	try { if (window.console && console.warn) { console.warn("portal: " + msg); } } catch (e4) {}

	try {
		$.toast({
			title: broken ? "Settings not applied" : "Check settings.json",
			content: broken
				? "settings.json could not be read, so this portal is using built-in defaults."
				: "This portal could not use " + problems.length + " setting(s). First: " + problems[0],
			type: "error",
			delay: broken ? 9000 : 7000
		});
	} catch (e6) {}
}

function probeCodePauseMarker() {
	var d = $.Deferred();
	var codes = pauseCodeCandidates();
	var idx = 0;
	function next() {
		if (idx >= codes.length) { d.resolve(null); return; }
		var code = codes[idx++];
		$.ajax({
			type: "GET",
			url: "/data/paused-" + encodeURIComponent(code) + ".txt?query=" + new Date().getTime(),
			timeout: ROUTER_TIMEOUT,
			dataType: "text"
		}).done(function (data) {
			var m = parsePauseMarker(data);
			if (m) { d.resolve(m); return; }
			next();
		}).fail(function () { next(); });
	}
	next();
	return d.promise();
}

function pauseProbeRetryWanted() {
	try { if (getPauseMarkerPending()) { return true; } } catch (e) {}
	try {
		var v = parseInt(getSessionValue("__logoutPending"), 10);
		if (isFinite(v) && v > 0) {
			var age = Math.floor(Date.now() / 1000) - v;
			if (age >= 0 && age <= 120) { return true; }
		}
	} catch (e2) {}
	return false;
}

function probePauseState() {
	var d = $.Deferred();
	// Retry the MAC file a few times right after a pause or logout, then
	// check the shared code index once. Retrying both on every round made
	// the small router serve too many requests and slowed the portal.
	var retrying = pauseProbeRetryWanted();
	var left = retrying ? 2 : 0;
	var pausedFlag = false;
	try { pausedFlag = (getPausedFlag() == "1"); } catch (ePF) {}
	function checkMac() {
		var p = $.Deferred();
		$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT, dataType: "text" })
			.done(function (data) {
				var raw = String(data == null ? "" : data).trim();
				var marker = parsePauseMarker(raw);
				if (marker) { p.resolve({ marker: marker, record: true }); return; }
				var looksRecord = raw.length > 0 && raw.length <= 300 && raw.indexOf("<") < 0 && raw.indexOf("#") > 0 && raw !== "not found";
				p.resolve({ marker: null, record: looksRecord, unknown: false });
			})
			.fail(function (xhr) {
				var gone = !!(xhr && xhr.status === 404);
				p.resolve({ marker: null, record: !gone, unknown: !gone });
			});
		return p.promise();
	}
	function useIndexThenMac(rem) {
		probeCodePauseMarker().done(function (cm) {
			if (cm) { try { cm.fromIndex = true; } catch (eFI) {} d.resolve({ marker: cm, record: true }); return; }
			checkMac().done(function (r) {
				if (r.marker) { d.resolve({ marker: r.marker, record: true }); return; }
				if (rem > 0) { setTimeout(function () { useIndexThenMac(rem - 1); }, 300); return; }
				if (r.unknown) { d.resolve({ marker: null, record: true, unknown: true }); return; }
				d.resolve({ marker: null, record: !!r.record });
			});
		});
	}
	function once(rem) {
		checkMac().done(function (r) {
			if (r.marker) { d.resolve({ marker: r.marker, record: true }); return; }
			if (rem > 0) { setTimeout(function () { once(rem - 1); }, 300); return; }
			probeCodePauseMarker().done(function (cm) {
				if (cm) { try { cm.fromIndex = true; } catch (eFI) {} d.resolve({ marker: cm, record: true }); return; }
				if (r.unknown) { d.resolve({ marker: null, record: true, unknown: true }); return; }
				d.resolve({ marker: null, record: !!r.record });
			});
		});
	}
	if (retrying || pausedFlag) {
		// The per-code index is authoritative while paused; the MAC file can be
		// a stale cache. Fall back to the MAC probe.
		useIndexThenMac(left);
	} else {
		once(left);
	}
	return d.promise();
}

function liveSyncBlocked() {
	try {
		if (!bootDone || !STATE) { return true; }
		if (window.__internalNav || window.__pauseActionBusy || window.__liveSyncReloading) { return true; }
		if (/[?&]state=/.test(location.search || "")) { return true; }
		if (document.hidden) { return true; }
		if (typeof insertingCoin !== "undefined" && insertingCoin) { return true; }
		if (window.__coinInsertLive) { return true; }
	} catch (e) { return true; }
	return false;
}

function livePortalState(cb) {
	$.ajax({ type: "GET", url: "/status", timeout: ROUTER_TIMEOUT, cache: false, dataType: "text" })
		.done(function (data) {
			var html = String(data == null ? "" : data);
			if (html.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") < 0) { cb("status"); return; }
			var hasErr = false;
			try {
				hasErr = !!(String(typeof loginError !== "undefined" && loginError ? loginError : "").trim()
					|| String(typeof loginErrorOrig !== "undefined" && loginErrorOrig ? loginErrorOrig : "").trim());
			} catch (e) {}
			if (hasErr) { cb("login"); return; }
			probePauseState().done(function (res) {
				var m = res && res.marker;
				if (pauseIndexClockExpired(m)) { m = null; }
				if (m) {
					try { window.__pauseMarker = m; } catch (e) {}
					cb("paused");
					return;
				}
				if (res && res.unknown) { cb(null); return; }
				cb("login");
			});
		})
		.fail(function () { cb(null); });
}

function liveSyncCheck(fromWake) {
	var d = $.Deferred();
	if (liveSyncBlocked() || window.__liveSyncBusy) { d.resolve(); return d.promise(); }
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { d.resolve(); return d.promise(); } } catch (eRB0) {}
	var cur = STATE;
	if (!cur) { d.resolve(); return d.promise(); }

	if (cur === "login" && !fromWake) { d.resolve(); return d.promise(); }
	if (cur === "login") {
		try {
			var ae = document.activeElement;
			if (ae && (ae.id === "voucherInput" || ae.id === "memberUsername" || ae.id === "memberPassword")) {
				d.resolve();
				return d.promise();
			}
		} catch (e) {}
	}
	window.__liveSyncBusy = true;
	var finish = function () { window.__liveSyncBusy = false; d.resolve(); };
	try {
		livePortalState(function (next) {
			try {
				if (next && next !== cur && !liveSyncBlocked() && STATE === cur && !(typeof routerIsBlocked === "function" && routerIsBlocked())) {
					window.__liveSyncReloading = true;
					try { if (window.__pausedTimer) { clearInterval(window.__pausedTimer); window.__pausedTimer = null; } } catch (e) {}
					try { if (window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; } } catch (e) {}
					window.location.reload();
				}
			} catch (e) {}
			finish();
		});
	} catch (e) { finish(); }
	return d.promise();
}

function startLiveSync() {
	if (window.__liveSyncStarted) { return; }
	window.__liveSyncStarted = true;
	var wake = function () { liveSyncCheck(true); };
	try {
		document.addEventListener("visibilitychange", function () { if (!document.hidden) { wake(); } });
		window.addEventListener("focus", wake);
		window.addEventListener("pageshow", function (ev) { if (ev && ev.persisted) { wake(); } });
		window.addEventListener("online", wake);
	} catch (e) {}
}

// Proven offline: the site-id load or the last action check failed.
function routerIsOffline() {
	return window.__routerOnline === false;
}

// Background work (auto-login, live sync) stays quiet when the router is
// known to be unreachable.
function routerIsBlocked() {
	return window.__routerOnline === false;
}
