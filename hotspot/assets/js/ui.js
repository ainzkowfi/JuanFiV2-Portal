function paintCoinTotal(v) {
	var target = parseInt(v, 10);
	if (!isFinite(target)) { target = 0; }
	var el = document.getElementById("totalCoin");
	if (!el) { return; }
	var from = parseInt(el.textContent, 10);
	if (!isFinite(from)) { from = 0; }
	if (from >= target) { el.textContent = target; return; }
	var t0 = Date.now();
	function step() {
		var p = Math.min(1, (Date.now() - t0) / 300);
		el.textContent = Math.round(from + (target - from) * p);
		if (p < 1) { requestAnimationFrame(step); }
	}
	if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = target; return; }
	requestAnimationFrame(step);
}

function sfxVibrate(pattern) {
	try {
		if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { return; }
		if (navigator.vibrate) { navigator.vibrate(pattern); }
	} catch (e) { }
}

function sfxUnlock() {
	if (sfxUnlocked) { return; }
	sfxUnlocked = true;
	try {
		var AC = window.AudioContext || window.webkitAudioContext;
		if (AC) {
			var ctx = new AC();

			var buf = ctx.createBuffer(1, 1, 22050);
			var srcNode = ctx.createBufferSource();
			srcNode.buffer = buf;
			srcNode.connect(ctx.destination);
			srcNode.start(0);
			if (ctx.state === "suspended" && ctx.resume) { ctx.resume(); }
		}
	} catch (e) { }

	var SRC = {
		insert: snd("assets/sounds/insertcoinbg.mp3"),
		inserted: snd("assets/sounds/insertedcoin.mp3"),
		success: snd("assets/sounds/success.mp3"),
		error: snd("assets/sounds/error.mp3")
	};

	function primeOne(a) {
		if (!a) { return; }

		a.muted = true;
		a.__priming = true;
		var reset = function () {
			if (!a.__priming) { return; }
			a.__priming = false;
			try { a.pause(); a.currentTime = 0; a.muted = false; } catch (e) { }
		};
		var p = a.play();
		if (p && typeof p.then === "function") { p.then(reset, reset); }
		else { reset(); }
	}
	for (var k in SRC) {
		try {
			if (!Object.prototype.hasOwnProperty.call(SRC, k)) { continue; }
			if (!sfxAudio[k]) { sfxAudio[k] = new Audio(SRC[k]); }
			if (sfxAudio[k].paused) { primeOne(sfxAudio[k]); }
		} catch (e) { }
	}
}

function snd(p) { return p + SOUND_V; }

function sfxPlayFile(name, src, loop, fallback) {
	try {
		var a = sfxAudio[name];
		if (!a) {
			a = new Audio(src);
			a.preload = "auto";
			sfxAudio[name] = a;
		}

		try { a.__priming = false; a.muted = false; } catch (e) {}
		if (loop) {
			a.loop = true;
			var p = a.play();
			if (p && typeof p.catch === "function") {
				p.catch(function () { try { fallback && fallback(); } catch (e) {} });
			}
		} else {

			var c = a;
			c.loop = false;
			try { c.pause(); c.currentTime = 0; } catch (e) {}
			var p = c.play();
			if (p && typeof p.catch === "function") {
				p.catch(function () { try { fallback && fallback(); } catch (e) {} });
			}
		}
	} catch (e) {
		try { fallback && fallback(); } catch (e2) {}
	}
}

function sfxStartLoop() {

	sfxStopLoop();
	sfxPlayFile("insert", snd("assets/sounds/insertcoinbg.mp3"), true, null);
}

function sfxPreload() {
	try {
		if (!sfxAudio["insert"]) { sfxAudio["insert"] = new Audio(snd("assets/sounds/insertcoinbg.mp3")); sfxAudio["insert"].preload = "auto"; }
		if (!sfxAudio["inserted"]) { sfxAudio["inserted"] = new Audio(snd("assets/sounds/insertedcoin.mp3")); sfxAudio["inserted"].preload = "none"; }
		if (!sfxAudio["success"]) { sfxAudio["success"] = new Audio(snd("assets/sounds/success.mp3")); sfxAudio["success"].preload = "none"; }
	} catch (e) {}
}

function coinBlip() {
	sfxPlayFile("inserted", snd("assets/sounds/insertedcoin.mp3"), false, null);
	sfxVibrate(40);
}

function sfxStopLoop() {
	try {
		var a = sfxAudio["insert"];
		if (a) { a.pause(); try { a.currentTime = 0; } catch (e) {} }
	} catch (e) {}
	sfxVibrate(0);
}

function openDiag() {
	try { paintDiag(); } catch (e) {}
	try { document.getElementById('view-diag').style.display = "block"; } catch (e) {}
	window.__diagOpen = true;
	try { document.getElementById('diagBack').focus(); } catch (e) {}
}

function closeDiag() {
	try { document.getElementById('view-diag').style.display = "none"; } catch (e) {}
	window.__diagOpen = false;
}

function diagLines() {
	var L = [];
	function add(k, v) { L.push(k + ': ' + v); }
	add('Build', SOUND_V);
	add('URL', location.href);
	add('State', STATE);
	add('Boot total', __diag.bootTotalMs == null ? '-' : __diag.bootTotalMs + 'ms');
	add('  settings', __diag.settingsMs == null ? '-' : __diag.settingsMs + 'ms');
	add('  detect', __diag.detectMs == null ? '-' : __diag.detectMs + 'ms');
	var r = __diag.rates;
	add('Rates', r ? (r.result + ' ' + r.ms + 'ms host=' + r.host + (r.cached ? ' (cached shown)' : '')) : 'not fetched yet');
	add('Vendo', (typeof __vendoHealthy !== 'undefined' && __vendoHealthy ? 'reachable' : 'unreachable (last rates fetch)'));
	add('Router', window.__routerOnline === true ? 'reachable' : (window.__routerOnline === false ? 'not reachable' : 'checking'));
	add('Site ID', siteIdSuffix ? siteIdSuffix + (__siteIdFallback ? ' (device-local fallback)' : '') : (__siteIdFallback ? 'missing - device-local fallback' : 'not loaded'));
	add('Voucher', voucher || '-');
	add('Member', window.__memberName || '-');
	add('Paused', getPausedFlag() == "1" ? 'yes' : 'no');
	add('Last error', __diag.lastErr || '-');
	try {
		var h = getVoucherHistory();
		add('History', h.length + ' entries');
	} catch (e) { add('History', 'unreadable'); }
	try {
		var n = 0;
		if (typeof localStorage !== 'undefined' && localStorage) { n = localStorage.length; }
		add('Storage', 'localStorage ' + n + ' keys');
	} catch (e2) { add('Storage', 'localStorage unavailable'); }
	add('UA', navigator.userAgent);
	return L;
}

function paintDiag() {
	try { document.getElementById('diagBody').textContent = diagLines().join('\n'); } catch (e) {}
}

function copyDiag() {
	var txt = '';
	try { txt = diagLines().join('\n'); } catch (e) {}
	try {
		if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt); }
		else { var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); }
		$.toast({ title: 'Copied', content: 'Diagnostics copied to clipboard', type: 'success', delay: 2500 });
	} catch (e) {}
}

function paintStateHaze(state) {
	var b = document.body;
	if (!b) { return; }
	b.classList.remove("haze-gold", "haze-red");
	b.classList.add(state == "status" ? "haze-gold" : "haze-red");

	try {
		var meta = document.querySelector('meta[name="theme-color"]');
		if (meta) { meta.setAttribute("content", state == "status" ? "#4cd137" : "#e74c3c"); }
	} catch (e) {}
}

function render(state) {
	setPortalState(state);
	try { paintStateHaze(state); } catch (e) {}

			try {
		if (state == "status" && !window.__memberName) {
			var hv = getActiveVoucher() || voucher;
			if (hv) { pushVoucherHistory(hv); }
		} else if (state == "status" && window.__memberName) {

			var mpw = "";
			try { mpw = memberLoginPw(); } catch (e) {}
			pushMemberHistory(window.__memberName, mpw);
			try { if (typeof cacheMemberForm === "function") { cacheMemberForm(window.__memberName, mpw); } } catch (eMF) {}
			// Keep __jfMemberPw: the member password is needed to resume
			// the account after a pause (prefill of the member form on
			// the login screen), so it must not be scrubbed here.
		}
	} catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}

	try { if (state == "status") { clearAutoLoginTried(); removeSessionValue("__resumePending"); removeSessionValue("__inuseTries"); removeSessionValue("__jfPurchaseLogin"); removeSessionValue("__jfPurchaseRetry"); removeSessionValue("__jfPurchaseCode"); clearSubmittedVoucher(); } } catch (e) {}
	if (state == "login") {
		try { if (typeof prefillCachedMemberForm === "function") { prefillCachedMemberForm(false); } } catch (ePM) {}
		return;
	}
	if (state == "paused") { paintPausedView(); return; }
	if (state == "status") {

		var shownCode = window.__memberName || voucher;
		$("#statusVoucher").text(shownCode);
		try { $("#statusVoucher").attr("title", (!window.__memberName && voucher) ? "Tap to copy " + voucher : ""); } catch (e) {}
		try { if (typeof trialNoExtend !== "undefined" && trialNoExtend && voucher && voucher.indexOf("T-") === 0) { $("#statusVoucher").text("FREE TRIAL"); $("#extendBtn").hide(); } } catch (e) {}
		try {
			if (typeof window.bytesIn !== "undefined" && window.bytesIn) { $("#upUsed").text(window.bytesIn); } else { $("#upUsed").text("-"); }
			if (typeof window.bytesOut !== "undefined" && window.bytesOut) { $("#downUsed").text(window.bytesOut); } else { $("#downUsed").text("-"); }
		} catch (e) {}
		startCountdown();
		previewUrgencyHook();
	}
}

function copyTextFallback(text) {
	var ta = null, done = false;
	try {
		ta = document.createElement("textarea");
		ta.value = text;
		ta.setAttribute("readonly", "");
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		ta.setSelectionRange(0, text.length);
		done = document.execCommand("copy");
	} catch (e) { done = false; }
	try { if (ta) { document.body.removeChild(ta); } } catch (e2) {}
	return done;
}

function paintPausedView() {
	var m = window.__pauseMarker || null;
	if (!m) { try { m = getPauseCache(); } catch (eC) {} }
	var vc = (m && m.code) || "";
	if (!vc) { try { vc = getActiveVoucher() || voucher || ""; } catch (e) {} }
	if (vc) {
		voucher = vc;
		try { window.currentVoucher = vc; } catch (e) {}
		try { if (typeof siteScopeReady === "function" && siteScopeReady()) { setActiveVoucher(vc); } } catch (e) {}
		try { prefillVoucherBox(vc); } catch (e) {}
	}
	try {
		$("#pausedVoucher").text(vc || "-");
		$("#pausedVoucher").attr("title", vc ? "Tap to copy " + vc : "");
		$("#pausedUp").text("-");
		$("#pausedDown").text("-");
	} catch (e) {}

	if (window.__pausedCopyBound !== true) {
		window.__pausedCopyBound = true;
		try {
			var pv = document.getElementById("pausedVoucher");
			var doCopy = function () {
				var code = "";
				try { code = String($("#pausedVoucher").text() || "").trim(); } catch (e) {}
				if (!code || code === "-") { return; }
				var done = function (ok) {
					try { $.toast({ title: ok ? "Copied" : "Copy failed", content: ok ? ("Voucher " + code + " copied") : "Long-press the code above to copy it.", type: ok ? "success" : "error", delay: 2500 }); } catch (e) {}
				};
				try {
					if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(copyTextFallback(code)); }); }
					else { done(copyTextFallback(code)); }
				} catch (e) { done(copyTextFallback(code)); }
			};
			if (pv) {
				pv.addEventListener("click", doCopy);
				pv.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar" || ev.keyCode === 13 || ev.keyCode === 32) { ev.preventDefault(); doCopy(); } });
			}
		} catch (e) {}
	}
	paintPausedTimeLeft();
	try { if (window.__pausedTimer) { clearInterval(window.__pausedTimer); } } catch (e) {}
	var pm = window.__pauseMarker || null;
	if (!pm) { try { pm = getPauseCache(); } catch (eC2) {} }
	// A frozen marker stores the time left at pause; it does not tick. Only a
	// legacy absolute-until marker counts down to its expiry.
	if (!(pm && pm.pausedSecs != null)) {
		window.__pausedTimer = setInterval(paintPausedTimeLeft, 1000);
	}
}

function paintPausedTimeLeft() {
	var m = window.__pauseMarker || null;
	var txt = "-";
	var secs = null;
	try {
		if (m && m.pausedSecs != null) {
			secs = Math.max(0, parseInt(m.pausedSecs, 10) || 0);
			txt = (secs <= 0) ? "expired" : formatExpiryLeft(new Date(new Date().getTime() + secs * 1000));
		} else if (m && m.noExpiry) {
			txt = "No expiry";
		} else if (m && m.validUntil) {
			var diff = m.validUntil.getTime() - new Date().getTime();
			if (diff <= 0) {
				txt = "expired";
				try { $("#pausedExpiry").text(txt); } catch (e0) {}
				try { $("#pausedTime").html(boxesDhms(0)); } catch (e1) {}
				// Do not reload here. Live sync moves the page on when the router
				// clears the paused file. Reloading on the phone clock causes a
				// loop when the two clocks do not match.
				return;
			} else {
				txt = formatExpiryLeft(m.validUntil);
				secs = Math.floor(diff / 1000);
			}
		}
	} catch (e) { txt = "-"; secs = null; }
	try { $("#pausedExpiry").text(txt); } catch (e) {}
	try {
		var box = $("#pausedTime");
		if (box.length) {
			if (secs == null) {
				if (box.text() !== txt) { box.text(txt); }
			} else if (box.children(".tbox").length != 4) {
				box.html(boxesDhms(secs));
			} else {
				paintCountdownBoxes("#pausedTime", secs);
			}
			fitCountdown("#pausedTime");
		}
	} catch (e) {}
}

function tbox(n, one, many) {
	var num = (n < 10 ? "0" : "") + n;
	return '<span class="tbox"><span class="tnum">' + num + '</span><span class="tlab">' + (n == 1 ? one : many) + "</span></span>";
}

function boxesDhms(seconds) {
	var t = Math.max(0, parseInt(seconds || 0, 10));
	var d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600);
	var m = Math.floor(t % 3600 / 60), s = t % 60;
	var sep = '<span class="tsep">:</span>';
	var units = [[d, "Day", "Days"], [h, "Hour", "Hours"], [m, "Min", "Mins"], [s, "Sec", "Secs"]];

	var out = [];
	for (var i = 0; i < units.length; i++) { out.push(tbox(units[i][0], units[i][1], units[i][2])); }
	return out.join(sep);
}

function paintCountdownBoxes(sel, seconds) {
	var el = $(sel);
	if (el.length == 0) { return; }
	var t = Math.max(0, parseInt(seconds || 0, 10));
	var vals = [Math.floor(t / 86400), Math.floor(t % 86400 / 3600), Math.floor(t % 3600 / 60), t % 60];
	var boxes = el.children(".tbox");
	if (boxes.length != 4) { el.html(boxesDhms(t)); return; }
	for (var i = 0; i < 4; i++) {
		var num = boxes.eq(i).children(".tnum");
		var txt = (vals[i] < 10 ? "0" : "") + vals[i];
		if (num.text() != txt) {
			num.text(txt);
			boxes.eq(i).children(".tlab").text(vals[i] == 1 ? ["Day", "Hour", "Min", "Sec"][i] : ["Days", "Hours", "Mins", "Secs"][i]);
			var cls = (i == 3) ? "roll" : "tick";
			num.removeClass("tick roll");
			void num[0].offsetWidth;
			num.addClass(cls);
			if (i < 3) {
				boxes.eq(i).addClass("carry");
				setTimeout(function (b) { return function () { b.removeClass("carry"); }; }(boxes.eq(i)), 300);
			}
		}
	}
}

function fitCountdown(sel) {
	var el = $(sel);
	if (el.length == 0) { return; }
	var node = el.get(0);
	if (__fitCache[sel] === node.textContent) { return; }
	if (!window.__countdownFitBound) {
		window.__countdownFitBound = true;
		$(window).on("resize orientationchange", function () {
			__fitCache = {};
			fitCountdown("#remainTime");
			fitCountdown("#pausedTime");
			fitBrand();
		});
	}
	el.css("font-size", "");
	var size = parseFloat(el.css("font-size")) || 30;
	var guard = 0;
	while (size > 20 && node.scrollWidth > node.clientWidth + 1 && guard < 20) {
		size -= 1;
		el.css("font-size", size + "px");
		guard++;
	}
	__fitCache[sel] = node.textContent;
}

function fitBrand() {
	var el = $("#brandHeader");
	if (el.length == 0) { return; }
	var node = el.get(0);
	el.css("font-size", "");
	var size = parseFloat(el.css("font-size")) || 32;
	var guard = 0;
	while (size > 12 && node.scrollWidth > node.clientWidth + 1 && guard < 32) {
		size -= 1;
		el.css("font-size", size + "px");
		guard++;
	}
}

function paintRemainA11y(time) {
	try {
		var t = Math.max(0, parseInt(time || 0, 10));
		var d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600);
		var m = Math.floor(t % 3600 / 60), s = t % 60;
		var parts = [];
		if (d) { parts.push(d + (d == 1 ? " day" : " days")); }
		if (h) { parts.push(h + (h == 1 ? " hour" : " hours")); }
		if (m) { parts.push(m + (m == 1 ? " minute" : " minutes")); }
		if (s || !parts.length) { parts.push(s + (s == 1 ? " second" : " seconds")); }
		$("#remainTime").attr("aria-label", parts.join(" ") + " left");
	} catch (e) {}
}

function logoutPendingFresh() {
	try {
		var v = parseInt(getSessionValue("__logoutPending"), 10);
		if (isFinite(v) && v > 0) {
			var age = Math.floor(Date.now() / 1000) - v;
			if (age >= 0 && age <= LOGOUT_PENDING_MAX) { return true; }
		}

		removeSessionValue("__logoutPending");
	} catch (e) { }
	return false;
}

function armLogoutNow() {
	try { setSessionValue("__logoutPending", String(Math.floor(Date.now() / 1000))); } catch (e) { }
	try { if (window.__refreshTimer) { clearInterval(window.__refreshTimer); window.__refreshTimer = null; } } catch (e) {}
	try { if (window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; } } catch (e) {}
	try { if (window.__logoutTimer) { clearTimeout(window.__logoutTimer); } } catch (e) {}
	window.__logoutTimer = setTimeout(function () {
		var submitLogout = function () { try { if (document.logout && document.logout.submit) { document.logout.submit(); } } catch (e) {} };
		if (typeof routerSiteGuard === "function") { routerSiteGuard(submitLogout); return; }
		submitLogout();
	}, 6000);
}

function startCountdown() {

	if (logoutPendingFresh()) {
		try { paintCountdownBoxes("#remainTime", 0); } catch (e) { }
		armLogoutNow();
		return;
	}
	if ($("#remainTime").length == 0 || window.sessiontime == null) { return; }

	if (window.__remainDeadline) {
		window.__remainSecs = Math.max(0, Math.ceil((window.__remainDeadline - Date.now()) / 1000)) || null;
	}
	var live = (typeof window.__remainSecs === "number" && isFinite(window.__remainSecs)) ? window.__remainSecs : null;
	var time = (live != null) ? live : window.sessiontime;
	if (time == "0" || time == "") {
		$("#remainTime").html("Unlimited");
		return;
	}
	time = parseInt(time, 10);
	if (!isFinite(time) || time <= 0) {

		window.__remainSecs = null;
		$("#remainTime").html("Unlimited");
		return;
	}
	window.__remainSecs = time;
	window.__remainDeadline = Date.now() + time * 1000;

	var total = (typeof window.__sessionTotal === "number" && isFinite(window.__sessionTotal)) ? window.__sessionTotal : time;
	window.__sessionTotal = total;

	var warned5 = !!window.__warned5, warned1 = !!window.__warned1;
	paintCountdownBoxes("#remainTime", time);
	paintRemainA11y(time);
	paintCountdownUrgency(time);
	fitCountdown("#remainTime");
	if (window.remainingTimer != null) { clearInterval(window.remainingTimer); }
	window.remainingTimer = setInterval(function () {
		time = Math.max(0, Math.ceil((window.__remainDeadline - Date.now()) / 1000));
		window.__remainSecs = time;
		paintCountdownBoxes("#remainTime", time);
		paintRemainA11y(time);
		paintCountdownUrgency(time);
		fitCountdown("#remainTime");
		if (!warned5 && total > 300 && time <= 300 && time > 60) {
			warned5 = true;
			window.__warned5 = true;
			$.toast({ title: 'Running low', content: '5 minutes remaining. Tap EXTEND to add more', type: 'warning', delay: 5000 });
		}
		if (!warned1 && total > 60 && time <= 60) {
			warned1 = true;
			window.__warned1 = true;
			$.toast({ title: 'Almost out', content: '1 minute remaining! Tap EXTEND now or you will be logged out', type: 'warning', delay: 8000 });
			try {
				sfxPlayFile("error", snd("assets/sounds/error.mp3"), false, null);
			} catch (e) { }
		}
		if (time <= 0) {
			$.toast({ title: 'Success', content: 'Time limit exceeded, Thank you for the purchase, will be logout shortly', type: 'success', delay: 5000 });
			clearInterval(window.remainingTimer);
			try { if (window.__logoutTimer) { clearTimeout(window.__logoutTimer); } } catch (e) {}
			armLogoutNow();
		}
	}, 1000);
}

function previewUrgencyHook() {
	try {
		var m = new RegExp("[?&]urgency=(warn|low)").exec(location.search || "");
		if (m) {
			$("#remainTime").removeClass("time-warn time-low")
				.addClass(m[1] == "low" ? "time-low" : "time-warn");
		}
	} catch (e) { }
}

function paintCountdownUrgency(time) {
	var el = $("#remainTime");
	if (el.length == 0) { return; }
	el.removeClass("time-warn time-low");
	if (time <= 60) { el.addClass("time-low"); }
	else if (time <= 300) { el.addClass("time-warn"); }
}

function applyFlags() {
	if (typeof isMultiVendo !== 'undefined' && isMultiVendo && $("#vendoSelected").length > 0) {
		var vendoAutoResolved = true;
		if (multiVendoOption == 1) {
			vendoAutoResolved = false;
			var currentHotspot = hotspotAddress.split(":")[0];
			for (var i = 0; i < multiVendoAddresses.length; i++) {
				if (multiVendoAddresses[i].hotspotAddress == currentHotspot) {
					vendorIpAddress = multiVendoAddresses[i].vendoIp;
					vendoAutoResolved = true;
					break;
				}
			}
			if (!vendoAutoResolved) {
				for (var i2 = 0; i2 < multiVendoAddresses.length; i2++) {
					if (multiVendoAddresses[i2].interfaceName == interfaceName) {
						vendorIpAddress = multiVendoAddresses[i2].vendoIp;
						vendoAutoResolved = true;
						break;
					}
				}
			}
		} else if (multiVendoOption == 2) {
			vendoAutoResolved = false;
			for (var j = 0; j < multiVendoAddresses.length; j++) {
				if (multiVendoAddresses[j].interfaceName == interfaceName) {
					vendorIpAddress = multiVendoAddresses[j].vendoIp;
					vendoAutoResolved = true;
					break;
				}
			}
			if (!vendoAutoResolved) {
				var currentHotspot = hotspotAddress.split(":")[0];
				for (var j2 = 0; j2 < multiVendoAddresses.length; j2++) {
					if (multiVendoAddresses[j2].hotspotAddress == currentHotspot) {
						vendorIpAddress = multiVendoAddresses[j2].vendoIp;
						vendoAutoResolved = true;
						break;
					}
				}
			}
		} else {

			$("#vendoSelected").empty();
			for (var k = 0; k < multiVendoAddresses.length; k++) {
				$("#vendoSelected").append($('<option>', {
					value: multiVendoAddresses[k].vendoIp,
					text: multiVendoAddresses[k].vendoName
				}));
			}

			var selectedVendo = getStorageValue(scopedKey('selectedVendo'));
			if (!selectedVendo) { selectedVendo = getStorageValue('selectedVendo'); }
			if (selectedVendo) {

				var vendoOk = /^[A-Za-z0-9.-]{3,63}$/.test(selectedVendo);
				try {
					if (vendoOk && typeof multiVendoAddresses !== 'undefined' && multiVendoAddresses && multiVendoAddresses.length) {
						vendoOk = false;
						for (var vi = 0; vi < multiVendoAddresses.length; vi++) {
							if (multiVendoAddresses[vi].vendoIp === selectedVendo) { vendoOk = true; break; }
						}
					}
				} catch (e) {}
				if (vendoOk) { vendorIpAddress = selectedVendo; } else { try { removeStorageValue(scopedKey('selectedVendo')); removeStorageValue('selectedVendo'); } catch (e) {} }
			}
			$("#vendoSelected").val(vendorIpAddress);
			$("#vendoSelected").off("change.vendo").on("change.vendo", function () {
				vendorIpAddress = $("#vendoSelected").val();
				setStorageValue(scopedKey('selectedVendo'), vendorIpAddress);
				try { paintBrand(); } catch (e) {}
				try { loadRates(); } catch (e) {}
			});
			$("#vendoSelected").trigger("change");

			$("#vendoSelectDiv").attr("style", "display: block");
		}
		if (multiVendoOption == 1 || multiVendoOption == 2) {
			if (!vendoAutoResolved) {

				$("#vendoSelected").empty();
				for (var k = 0; k < multiVendoAddresses.length; k++) {
					$("#vendoSelected").append($('<option>', {
						value: multiVendoAddresses[k].vendoIp,
						text: multiVendoAddresses[k].vendoName
					}));
				}
				$("#vendoSelected").val(vendorIpAddress || (multiVendoAddresses && multiVendoAddresses[0] ? multiVendoAddresses[0].vendoIp : ""));
				vendorIpAddress = String($("#vendoSelected").val() || vendorIpAddress || "");
				$("#vendoSelected").off("change.vendo").on("change.vendo", function () {
					vendorIpAddress = $("#vendoSelected").val();
					setStorageValue(scopedKey('selectedVendo'), vendorIpAddress);
					try { paintBrand(); } catch (e) {}
					try { loadRates(); } catch (e) {}
				});
				$("#vendoSelectDiv").attr("style", "display: block");
			}
		}
	}

	if (window.__statusCopyBound !== true) {
		window.__statusCopyBound = true;
		try {
			var sv = document.getElementById("statusVoucher");
			if (sv) {
				sv.addEventListener("click", copyVoucherFromStatus);
				sv.addEventListener("keydown", function (ev) {
					if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar" || ev.keyCode === 13 || ev.keyCode === 32) { ev.preventDefault(); copyVoucherFromStatus(); }
				});
			}
		} catch (e) {}
	}

	function copyVoucherFromStatus() {
		var code = "";
		try { code = String($("#statusVoucher").text() || "").trim(); } catch (e) {}

		if (!code || code === "FREE TRIAL" || window.__memberName) { return; }
		var ok = function (good) {
			try {
				$.toast({
					title: good ? "Copied" : "Copy failed",
					content: good ? ("Voucher " + code + " copied") : "Long-press the code above to copy it.",
					type: good ? "success" : "error",
					delay: 2500
				});
			} catch (e) {}
		};
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				navigator.clipboard.writeText(code).then(function () { ok(true); }, function () { ok(false); });
				return;
			}
		} catch (e) {}

		ok(copyTextFallback(code));
	}

	function brandForVendo() {
		try {

			if (isMultiVendo && typeof multiVendoAddresses !== 'undefined' && multiVendoAddresses && multiVendoAddresses.length) {
				for (var bvi = 0; bvi < multiVendoAddresses.length; bvi++) {
					if (multiVendoAddresses[bvi].vendoIp === vendorIpAddress) {
						var vb = multiVendoAddresses[bvi].brandHeaderHtml;
						if (typeof vb === "string" && vb) { return vb; }
					}
				}
			}
		} catch (e) {}
		return (typeof brandHeaderHtml !== 'undefined' && brandHeaderHtml) ? brandHeaderHtml : "";
	}

	function paintBrand() {
		var html = brandForVendo();
		if (!html) { return; }
		$("#brandHeader").html(brandSafe(html));
		try { fitBrand(); } catch (e) {}
		var plain = html.replace(/<[^>]*>/g, "");
		$("#bootBrand").text(plain);
		document.title = plain + " Portal";
	}
	function brandSafe(html) {
		var tmp = document.createElement("div");
		tmp.innerHTML = String(html == null ? "" : html);
		var out = "";
		var nodes = tmp.childNodes;
		for (var bi = 0; bi < nodes.length; bi++) {
			var n = nodes[bi];

			if (n.nodeType === 3) { out += escHtml(n.nodeValue); }
			else if (n.nodeType === 1 && n.tagName === "EM") { out += "<em>" + escHtml(n.textContent) + "</em>"; }
			else if (n.nodeType === 1) { out += escHtml(n.textContent); }
		}
		return out;
	}
	try {
		try { paintBrand(); } catch (e) {}
		try { if (typeof currencySym !== 'undefined' && currencySym) $(".coin-peso").text(currencySym); } catch (e) {}
		try { if (typeof currencySym !== 'undefined' && currencySym) $("#coinCur").text(currencySym); } catch (e) {}
		try { if (typeof showMemberSection !== 'undefined' && !showMemberSection) $("#memberSection").hide(); } catch (e) {}
		try { if (typeof showTrialLogin !== "undefined" && showTrialLogin) { $("#trialWrap").show(); } } catch (e) {}
		try { if (typeof showConvertVoucher !== "undefined" && !showConvertVoucher) { $("#convertWrap").hide(); } } catch (e) {}

		try {			if (typeof macAsVoucherCode !== "undefined" && macAsVoucherCode && !$("#voucherInput").val() && !getActiveVoucher()) {
				voucher = macNoColon();
				prefillVoucherBox(voucher);
				window.__macPrefill = voucher;
				window.__adoptedPre = voucher;
			}
		} catch (e) {}
		try { $("#trialBtn").off("click.trial").on("click.trial", function () { if (window.trialAllowed && window.trialUrl) { try { window.location.href = window.trialUrl; } catch (e) {} } else { try { $.toast({ title: "Trial unavailable", content: "Free trial is not enabled on this router", type: "error", delay: 5000 }); } catch (e) {} } return false; }); } catch (e) {}

		var jfDbg = /[?&]dbg=1/.test(location.search || "");
		try { $("#footYear").text(new Date().getFullYear()); } catch (e) {}
		try { if (jfDbg) { $("#portalVer").text(SOUND_V.replace(/^\?v=/, "v")); } else { $("#portalVer").hide(); } } catch (e) {}
		try { renderSiteTag(); } catch (e) {}
		try { renderIfaceTag(); } catch (e) {}
		try { renderFooterSocial(); } catch (e) {}
	} catch(e) {}
}

function renderSiteTag() {
	try {
		var el = $("#siteTag");
		if (!el || el.length === 0) { return; }
		var s = "";
		try { s = venueScopeSuffix(); } catch (e) {}

		if (!s || s === "ERROR_SITE_ID") { el.text("").hide(); return; }
		el.text(s).show();
	} catch (e) {}
}

function renderIfaceTag() {
	try {
		var el = $("#ifaceTag");
		if (!el || el.length === 0) { return; }
		var s = "";
		try { s = window.interfaceName ? String(window.interfaceName) : ""; } catch (e) {}

		if (!s || s.indexOf("$(") !== -1) { el.text("").hide(); return; }
		el.text(s).show();
	} catch (e) {}
}

function renderFooterSocial() {
	try {
		var el = $("#footerSocial");
		if (!el || el.length === 0) { return; }
		var url = "";
		try { if (typeof footerSocialUrl !== "undefined" && footerSocialUrl) { url = String(footerSocialUrl).replace(/^\s+|\s+$/g, ""); } } catch (e) {}

		if (!/^https?:\/\/[^\s]+$/i.test(url)) { el.removeAttr("href").hide(); return; }
		var label = "Facebook";
		try { if (typeof footerSocialLabel !== "undefined" && footerSocialLabel) { label = String(footerSocialLabel); } } catch (e) {}
		var key = "facebook";
		try { if (typeof footerSocialIcon !== "undefined" && footerSocialIcon) { key = String(footerSocialIcon).toLowerCase(); } } catch (e) {}
		if (!SOCIAL_ICONS[key]) { key = "globe"; }
		try { $("#socialIco").attr("class", "sico sico-" + key).html(SOCIAL_ICONS[key]); } catch (e) {}
		try { $("#socialLabel").text(label); } catch (e) {}
		el.attr("href", url).attr("aria-label", label + " page, opens in a new tab").show();
	} catch (e) {}
}

function toggleBlock(id) {
	var el = document.getElementById(id);
	if (!el) { return; }
	var hidden = el.style.display == "none";
	el.style.display = hidden ? "block" : "none";
	var head = document.getElementById(id + "Head");
	if (head) {
		try { head.setAttribute("aria-expanded", hidden ? "true" : "false"); } catch (e) {}

		if (!(head.querySelector && head.querySelector(".member-chev"))) {
			var h = head.innerHTML;
			if (h.indexOf("&#9656;") >= 0 || h.indexOf("▸") >= 0) {
				head.innerHTML = h.replace("&#9656;", "&#9662;").replace("▸", "▾");
			} else {
				head.innerHTML = h.replace("&#9662;", "&#9656;").replace("▾", "▸");
			}
		}
	}
}

function toggleConvertBlock() {
	try {
		var btn = document.getElementById("convertToggle");
		var body = document.getElementById("convertBody");
		if (!btn || !body) { return false; }
		var open = body.style.display != "none" && body.offsetParent !== null;
		body.style.display = open ? "none" : "";
		btn.setAttribute("aria-expanded", open ? "false" : "true");
		if (open) { try { body.getElementsByTagName("input")[0].value = ""; } catch (e) {} }
		else { try { body.getElementsByTagName("input")[0].focus(); } catch (e) {} }
	} catch (e) {}
	return false;
}

function paintCoinStage() {
	var el = document.getElementById("coinStage");
	if (!el) { return; }
	var txt = "";
	try {
		var panel = document.getElementById("coinPanel");
		var open = false;
		try { open = !!panel && panel.offsetParent !== null; } catch (e) { open = !!panel && panel.style.display != "none"; }
		if (!open) { txt = ""; }

	} catch (e) { txt = ""; }
	try { el.textContent = txt; el.style.display = txt ? "" : "none"; } catch (e) {}
}

function paintCoinLiveNote() { }

function showCoinPanel() {
	clearCoinErr();
	var slot = (STATE == "status") ? "#coinSlot-status" : "#coinSlot-login";
	var panel = document.getElementById("coinPanel");
	var dest = document.querySelector(slot);
	if (panel && dest && panel.parentNode !== dest) { dest.appendChild(panel); }
	if (STATE == "status") {
		$("#extendBtn").attr("style", "display: none");
		$("#statusHero").attr("style", "display: none");
		$("#view-status .btnrow").attr("style", "display: none");
	} else {
		$("#insertBtn").attr("style", "display: none");
	}
	$("#voucherBlock").attr("style", "display: none");
	$("#memberSection").attr("style", "display: none");
	try {
		$("#voucherBlock").attr("aria-hidden", "true");
		$("#memberSection").attr("aria-hidden", "true");
	} catch (e) {}
	document.body.classList.add("coin-focus");
	$("#coinPanel").attr("style", "display: block");
	var el = document.getElementById("coinPanel");
	if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest", behavior: ((window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth") }); } catch (e) { el.scrollIntoView(); } }
	try {
		var t = document.getElementById("coinPanelTitle");
		if (t && t.focus) { t.focus({ preventScroll: true }); }
	} catch (e) {}
	window.__coinOpen = true;
	paintCoinStage();

	document.body.classList.add("coin-live");
}

function restoreCoinChrome() {
	document.body.classList.remove("coin-focus");
	document.body.classList.remove("coin-live");
	window.__coinOpen = false;
	window.__coinInsertLive = false;
	paintCoinLiveNote();
	$("#statusHero").attr("style", "");
	$("#view-status .btnrow").attr("style", "");
	$("#voucherBlock").attr("style", "");
	try { $("#voucherBlock").removeAttr("aria-hidden"); } catch (e) {}
	if (typeof showMemberSection === 'undefined' || showMemberSection) {
		$("#memberSection").attr("style", "");
		try { $("#memberSection").removeAttr("aria-hidden"); } catch (e) {}
	}
	try {
		var back = (typeof STATE !== "undefined" && STATE == "status") ? "#extendBtn" : "#insertBtn";
		var b = document.querySelector(back);
		if (b && b.focus) { b.focus({ preventScroll: true }); }
	} catch (e) {}
}

function setPortalState(s) {
	clearCoinErr();
	STATE = s;
	$("#coinPanel").attr("style", "display: none");
	$("#insertBtn").attr("style", "");
	$("#extendBtn").attr("style", "");
	try { if (typeof trialNoExtend !== "undefined" && trialNoExtend && voucher && voucher.indexOf("T-") === 0) { $("#extendBtn").hide(); } } catch (e) {}
	restoreCoinChrome();
	$("#view-login").attr("style", s == "login" ? "display: block" : "display: none");
	$("#view-status").attr("style", s == "status" ? "display: block" : "display: none");
	$("#view-paused").attr("style", s == "paused" ? "display: block" : "display: none");
	$("#ratesSection").attr("style", "display: block");
	$("#saveVoucherButton").attr('data-save-type', s == "status" ? "extend" : "purchase");
	if (bootDone && s == "status" && window.__validityFor != voucher) {
		window.__validityFor = voucher;
		showValidity();
	}
}

function renderExpiration(html) {

	$("#expirationTime").each(function () {
		var was = this.innerHTML;
		if (was === html) { return; }
		this.innerHTML = html;
		if (was !== "" && was !== "-") { return; }
		this.classList.remove("val-in");
		void this.offsetWidth;
		this.classList.add("val-in");
	});
}

function formatExpiryLeft(t) {
	var diff = t.getTime() - new Date().getTime();
	if (diff <= 0) { return "expired"; }

	if (diff > 366 * 86400000) { return "clock looks wrong"; }
	var mins = Math.floor(diff / 60000);
	if (mins < 1) { return "less than a minute left"; }
	if (mins < 90) { return mins + (mins == 1 ? " min left" : " mins left"); }
	var hours = Math.floor(mins / 60);
	if (hours < 48) { return hours + (hours == 1 ? " hour left" : " hours left"); }
	var days = Math.floor(hours / 24);
	return days + (days == 1 ? " day left" : " days left");
}

function renderValidityFromSession() {
	try {
		if (typeof STATE !== 'undefined' && STATE !== "status") { return false; }
	} catch (e) { return false; }
	var raw = "";
	try { raw = (window.sessiontime == null) ? "" : String(window.sessiontime).trim(); } catch (e) { return false; }
	if (raw === "") { return false; }
	var secs = parseInt(raw, 10);

	if (raw === "0" || secs === 0) {
		try { setVouchValue(voucher, "validity", "none"); } catch (e2) {}
		renderExpiration("No expiry");
		return true;
	}
	if (!isFinite(secs) || secs < 0) { return false; }
	var t = new Date(new Date().getTime() + secs * 1000);
	try { setVouchValue(voucher, "validity", String(t.getTime())); } catch (e3) {}
	renderExpiration(formatExpiryLeft(t));
	return true;
}

function fallbackValidity() {
	var validity = getVouchValue(voucher, "validity");

	if (validity === "none") { renderExpiration("No expiry"); return true; }
	if (validity != null) {
		var t = new Date(parseInt(validity, 10));
		if (!isFinite(t.getTime())) {
			removeVouchValue(voucher, "validity");
			removeVouchValue(voucher, "tempValidity");
			renderExpiration("-");
			return false;
		}
		if (t.getTime() < new Date().getTime()) {
			removeVouchValue(voucher, "validity");
			removeVouchValue(voucher, "tempValidity");
			renderExpiration("-");
			return false;
		}
		renderExpiration(formatExpiryLeft(t));
		return true;
	}
	renderExpiration("-");
	return false;
}

(function () {
	if (window.__kbVisibleBound) { return; }
	window.__kbVisibleBound = true;

	function isTextField(el) {
		if (!el || !el.tagName) { return false; }
		var tag = el.tagName;
		if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") { return false; }
		if (tag === "INPUT") {
			var type = String(el.type || "").toLowerCase();
			if (type === "hidden" || type === "checkbox" || type === "radio" || type === "button" || type === "submit") { return false; }
		}
		return true;
	}

	function keepAboveKeyboard(el, smooth) {
		if (!isTextField(el) || !el.getBoundingClientRect) { return; }
		var r = el.getBoundingClientRect();
		var vv = window.visualViewport;
		var viewTop = vv ? vv.offsetTop : 0;
		var viewHeight = vv ? vv.height : (window.innerHeight || document.documentElement.clientHeight || 0);
		if (!viewHeight) { return; }
		var margin = 16;
		var delta = 0;
		if (r.bottom > viewTop + viewHeight - margin) { delta = r.bottom - (viewTop + viewHeight - margin); }
		else if (r.top < viewTop + margin) { delta = r.top - (viewTop + margin); }
		if (!delta) { return; }
		try { window.scrollBy({ top: delta, left: 0, behavior: smooth ? "smooth" : "auto" }); }
		catch (e) { window.scrollBy(0, delta); }
	}

	document.addEventListener("focusin", function (ev) {
		var el = ev && ev.target;
		if (!isTextField(el)) { return; }
		setTimeout(function () { keepAboveKeyboard(el, false); }, 350);
		setTimeout(function () { keepAboveKeyboard(el, false); }, 700);
	});

	if (window.visualViewport && window.visualViewport.addEventListener) {
		window.visualViewport.addEventListener("resize", function () {
			var el = document.activeElement;
			if (isTextField(el)) { keepAboveKeyboard(el, false); }
		});
	}
})();
