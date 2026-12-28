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
		if (ok) { try { window.__siteGuardOkAt = Date.now(); window.__siteGuardOkVal = expected; } catch (eS) {} try { cb(); } catch (e) {} return; }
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
		if (typeof __setJson.showTrialLogin === "boolean") { showTrialLogin = __setJson.showTrialLogin; }
		if (typeof __setJson.trialNoExtend === "boolean") { trialNoExtend = __setJson.trialNoExtend; }
		if (typeof __setJson.macAsVoucherCode === "boolean") { macAsVoucherCode = __setJson.macAsVoucherCode; }
		if (typeof __setJson.showConvertVoucher === "boolean") { showConvertVoucher = __setJson.showConvertVoucher; }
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
	var left = pauseProbeRetryWanted() ? 2 : 0;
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
	once(left);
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
				var nowMs = (new Date()).getTime();
				if (pauseIndexClockExpired(m)) { m = null; }
				if (m) {
					try { window.__pauseMarker = m; } catch (e) {}
					try { savePauseCache(m); } catch (eSC) {}
					cb("paused");
					return;
				}
				if (res && res.unknown) {
					var cached = null;
					try { cached = getPauseCache(); } catch (eGC) {}
					var cachedOk = !!(cached && !(cached.validUntil && cached.validUntil.getTime() + 12 * 3600 * 1000 <= nowMs));
					try { if (cachedOk && typeof routerIsBlocked === "function" && !routerIsBlocked()) {} else { cachedOk = false; } } catch (eRB) { cachedOk = false; }
					if (cachedOk) {
						try { window.__pauseMarker = cached; } catch (eCM) {}
						cb("paused");
						return;
					}
					cb(null);
					return;
				}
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
			if (ae && (ae.id === "voucherInput" || ae.id === "memberUsername" || ae.id === "memberPassword" || ae.id === "convertVoucherCode")) {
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

function scheduleLiveSync(delay) {
	try { if (window.__liveSyncTimer) { clearTimeout(window.__liveSyncTimer); } } catch (e) {}
	window.__liveSyncTimer = setTimeout(function () {
		window.__liveSyncTimer = null;
		liveSyncCheck(false).always(function () {
			if (!window.__liveSyncReloading) { scheduleLiveSync(12000); }
		});
	}, delay);
}

function startLiveSync() {
	if (window.__liveSyncStarted) { return; }
	window.__liveSyncStarted = true;
	var wake = function () {
		liveSyncCheck(true);
		setTimeout(function () { liveSyncCheck(true); }, 2500);
	};
	try {
		document.addEventListener("visibilitychange", function () { if (!document.hidden) { wake(); } });
		window.addEventListener("focus", wake);
		window.addEventListener("pageshow", function (ev) { if (ev && ev.persisted) { wake(); } });
		window.addEventListener("online", wake);
	} catch (e) {}
	try {
		if (window.__portalSlowTimer) { clearInterval(window.__portalSlowTimer); }
		window.__portalSlowTimer = setInterval(function () {
			try {
				if (document.hidden || STATE !== "login") { return; }
				if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return; }
				liveSyncCheck(true);
			} catch (e) {}
		}, 30000);
	} catch (e) {}
	scheduleLiveSync(4000);
}

// Proven offline: the first probe has failed twice and the offline banner is
// showing. While the first probe is still pending (null), user actions should
// try instead of silently doing nothing.
function routerIsOffline() {
	return window.__routerOnline === false;
}

// Conservative check for background work (auto-login, live sync): stay quiet
// until the router has been confirmed reachable.
function routerIsBlocked() {
	return window.__routerOnline !== true;
}

function routerResponseIsPortal(data) {
	try { if (typeof isRouterPortalHtml === "function") { return isRouterPortalHtml(data); } } catch (e) {}
	var s = String(data == null ? "" : data);
	return s.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0
		|| (s.indexOf("Voucher Hotspot - Status") >= 0 && s.indexOf('id="curV"') >= 0);
}

function routerOfflineNotice() {
	var el = document.getElementById("routerOfflineNotice");
	if (el) { return el; }
	el = document.createElement("div");
	el.id = "routerOfflineNotice";
	el.setAttribute("role", "status");
	el.setAttribute("aria-live", "polite");
	var b = document.createElement("b");
	b.textContent = "Not connected to the hotspot Wi-Fi";
	var s = document.createElement("span");
	s.textContent = "Reconnect to the Wi-Fi to use this portal.";
	el.appendChild(b);
	el.appendChild(s);
	try { document.body.insertBefore(el, document.body.firstChild); }
	catch (e) { try { document.body.appendChild(el); } catch (e2) {} }
	return el;
}

function routerMutationPause(fn) {
	var obs = window.__routerControlObserver;
	var app = document.getElementById("app");
	if (obs && app) { try { obs.disconnect(); } catch (e) {} }
	try { fn(); } finally {
		if (obs && app) {
			try {
				obs.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
			} catch (e2) {}
		}
	}
}

function routerLockControlsIn(root) {
	if (!root) { return; }
	var controls = [];
	try { if (root.matches && root.matches(ROUTER_CONTROL_SEL)) { controls.push(root); } } catch (e) {}
	try {
		var list = root.querySelectorAll ? root.querySelectorAll(ROUTER_CONTROL_SEL) : [];
		for (var i = 0; i < list.length; i++) { controls.push(list[i]); }
	} catch (e2) {}
	for (var c = 0; c < controls.length; c++) {
		var el = controls[c];
		if (el.getAttribute("data-router-offline-locked") === "1") {
			if (!el.disabled) { el.disabled = true; }
		} else if (!el.disabled) {
			el.setAttribute("data-router-offline-locked", "1");
			el.disabled = true;
		}
	}
	var links = [];
	try { if (root.matches && root.matches(ROUTER_CLICKABLE_SEL)) { links.push(root); } } catch (e3) {}
	try {
		var ll = root.querySelectorAll ? root.querySelectorAll(ROUTER_CLICKABLE_SEL) : [];
		for (var j = 0; j < ll.length; j++) { links.push(ll[j]); }
	} catch (e4) {}
	for (var l = 0; l < links.length; l++) {
		if (links[l].getAttribute("data-router-offline-aria") !== "1") {
			links[l].setAttribute("data-router-offline-aria", "1");
			links[l].setAttribute("aria-disabled", "true");
		}
	}
}

function routerUnlockControls() {
	var app = document.getElementById("app");
	if (!app) { return; }
	try {
		var locked = app.querySelectorAll("[data-router-offline-locked]");
		for (var i = 0; i < locked.length; i++) {
			locked[i].removeAttribute("data-router-offline-locked");
			if (locked[i].disabled) { locked[i].disabled = false; }
		}
		var aria = app.querySelectorAll("[data-router-offline-aria]");
		for (var j = 0; j < aria.length; j++) {
			aria[j].removeAttribute("data-router-offline-aria");
			aria[j].removeAttribute("aria-disabled");
		}
	} catch (e) {}
}

function applyRouterOfflineUi(offline) {
	offline = !!offline;
	try { document.body.classList.toggle("router-offline", offline); } catch (e) {}
	var app = document.getElementById("app");
	if (app) {
		try {
			if (offline) { app.setAttribute("inert", ""); app.inert = true; }
			else { app.removeAttribute("inert"); app.inert = false; }
		} catch (e2) {}
	}
	try {
		var notice = routerOfflineNotice();
		notice.style.display = offline ? "flex" : "none";
		if (offline) { notice.removeAttribute("aria-hidden"); }
		else { notice.setAttribute("aria-hidden", "true"); }
	} catch (e3) {}
	routerMutationPause(function () {
		if (offline) { routerLockControlsIn(app); }
		else { routerUnlockControls(); }
	});
}

function startRouterControlObserver() {
	if (window.__routerControlObserver || typeof MutationObserver === "undefined") { return; }
	var app = document.getElementById("app");
	if (!app) { return; }
	try {
		window.__routerControlObserver = new MutationObserver(function (muts) {
			if (window.__routerOnline !== false) { return; }
			var relock = false;
			for (var i = 0; i < muts.length; i++) {
				var m = muts[i];
				if (m.type === "attributes") {
					var el = m.target;
					if (!el || !el.matches || !el.matches(ROUTER_CONTROL_SEL)) { continue; }
					if (el.disabled) {

						if (el.getAttribute("data-router-offline-locked") === "1") {
							el.removeAttribute("data-router-offline-locked");
						}
					} else {
						relock = true;
					}
				} else if (m.type === "childList" && m.addedNodes && m.addedNodes.length) {
					relock = true;
				}
			}
			if (relock) {
				routerMutationPause(function () { routerLockControlsIn(app); });
			}
		});
		window.__routerControlObserver.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
	} catch (e) {}
}

function routerBlockInteraction(ev) {
	if (!routerIsOffline()) { return; }
	try {
		if (ev.type === "keydown" || ev.type === "keypress") {
			var k = ev.key, c = ev.keyCode;
			if (!(k === "Enter" || k === " " || k === "Spacebar" || c === 13 || c === 32)) { return; }
		}
		var t = ev.target;
		var app = document.getElementById("app");
		if (!app || !t || !app.contains(t)) { return; }
		ev.preventDefault();
		ev.stopPropagation();
		if (ev.stopImmediatePropagation) { ev.stopImmediatePropagation(); }
	} catch (e) {}
}

function setRouterReachable(ok) {
	ok = !!ok;
	var prev = window.__routerOnline;
	if (prev === ok) {
		if (!ok) { applyRouterOfflineUi(true); }
		return;
	}
	window.__routerOnline = ok;
	applyRouterOfflineUi(!ok);
	if (!ok) {
		try { cancelAutoLogin(); } catch (e) {}
	} else if (prev === false) {

		try { if (bootDone) { liveSyncCheck(true); } } catch (e2) {}
	}
}

function scheduleRouterProbe(delay) {
	try { if (window.__routerProbeTimer) { clearTimeout(window.__routerProbeTimer); } } catch (e) {}
	window.__routerProbeTimer = setTimeout(function () {
		window.__routerProbeTimer = null;
		routerProbeNow();
	}, delay);
}

function routerProbeNow() {
	if (window.__routerProbeBusy) { window.__routerProbeAgain = true; return; }
	try { if (window.__routerProbeTimer) { clearTimeout(window.__routerProbeTimer); window.__routerProbeTimer = null; } } catch (e) {}
	if (document.hidden && window.__routerOnline !== null) {
		scheduleRouterProbe(ROUTER_PROBE_MS);
		return;
	}
	window.__routerProbeBusy = true;
	var settled = false;
	function finish(ok) {
		if (settled) { return; }
		settled = true;
		window.__routerProbeBusy = false;
		try { __diag.router = ok ? "reachable" : "not reachable"; } catch (e) {}
		if (ok) {
			window.__routerProbeFails = 0;
			setRouterReachable(true);
			scheduleRouterProbe(ROUTER_PROBE_MS);
		} else {
			window.__routerProbeFails = (window.__routerProbeFails || 0) + 1;
			if (window.__routerProbeFails >= 2) { setRouterReachable(false); }
			scheduleRouterProbe(window.__routerProbeFails >= 2 ? ROUTER_PROBE_MS : ROUTER_PROBE_RETRY_MS);
		}
		if (window.__routerProbeAgain) {
			window.__routerProbeAgain = false;
			routerProbeNow();
		}
	}

	try {
		// Reachability probe: ping.txt is just the portal marker, so this
		// costs a few bytes instead of the whole portal page every 5s. The
		// ping is only a fast-path success: any other outcome (request
		// failure, or a 200 without the marker — e.g. a missing/empty
		// ping.txt in the html folder) falls back to the full portal page
		// check, so bad ping content alone can never lock users offline.
		var portalFallback = function () {
			try {
				$.ajax({
					type: "GET",
					url: "/portal.html?jf_conn=" + (new Date()).getTime(),
					timeout: ROUTER_TIMEOUT,
					cache: false,
					dataType: "text"
				}).done(function (data) {
					finish(routerResponseIsPortal(data));
				}).fail(function () { finish(false); });
			} catch (e3) { finish(false); }
		};
		$.ajax({
			type: "GET",
			url: "/ping.txt?jf_conn=" + (new Date()).getTime(),
			timeout: ROUTER_TIMEOUT,
			cache: false,
			dataType: "text"
		}).done(function (data) {
			if (routerResponseIsPortal(data)) { finish(true); } else { portalFallback(); }
		}).fail(function () { portalFallback(); });
	} catch (e2) { finish(false); }
}

function startRouterWatch() {
	if (window.__routerWatchStarted) { return; }
	window.__routerWatchStarted = true;
	if (typeof window.__routerOnline === "undefined") { window.__routerOnline = null; }
	startRouterControlObserver();
	try {
		document.addEventListener("click", routerBlockInteraction, true);
		document.addEventListener("submit", routerBlockInteraction, true);
		document.addEventListener("keydown", routerBlockInteraction, true);
		document.addEventListener("keypress", routerBlockInteraction, true);
		document.addEventListener("visibilitychange", function () { if (!document.hidden) { routerProbeNow(); } });
		window.addEventListener("focus", function () { routerProbeNow(); });
		window.addEventListener("pageshow", function (ev) {
			if (ev && ev.persisted) {
				// Just re-probe: forcing the offline UI here flashed "Not
				// connected" on every bfcache restore until the probe
				// answered, even on a healthy connection.
				routerProbeNow();
			}
		});
		window.addEventListener("online", function () { routerProbeNow(); });

		window.addEventListener("offline", function () { routerProbeNow(); });
	} catch (e) {}

	window.__routerProbeFails = 0;
	routerProbeNow();
}
