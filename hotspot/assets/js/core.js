// Each page sets PAGE ("login"|"status") plus its MikroTik vars
// (mac, uIp, hotspotAddress, interfaceName, loginError) before this loads,

var errorCodeMap = {
	'coins.wait.expired': 'Coin slot expired',
	'coin.not.inserted': 'Coin not inserted',
	'coin.is.reading': 'Verifying coin, please wait…',
	'coinslot.cancelled': 'Coinslot was cancelled',
	'coinslot.busy': 'Another purchase is still finishing. Please wait a moment and tap INSERT COIN again',
	'session.expired': 'Coin session expired, tap INSERT COIN to start over',
	'coin.slot.banned': 'You have been banned from using coin slot, due to multiple request for insert coin, please try again later!',
	'coin.slot.notavailable': 'Coin slot is not available as of the moment, Please try again later',
	'no.internet.detected': 'No internet connection as of the moment, Please try again later',
	'invalid.voucher': 'Invalid voucher code',
	'invalid.request': 'Invalid request, please try again',
	'convertVoucher.empty': 'Enter the voucher code you want to add',
	'convertVoucher.nosession': 'Tap INSERT COIN first, then add the other code',
	'convertVoucher.refused': 'This code cannot be added to your session',
	'convertVoucher.unsupported': 'This coin box cannot add time from another code'
};

// Settings. config.js folded in.
// Single source of truth is settings.json; below are offline fallbacks
// used when the JSON fetch fails. Same key names (currency→currencySym).
// multiVendoOption:
// 0 = ask the customer to pick one manually.
// 1 = auto-pick by $(hotspotAddress) matching a vendo's hotspotAddress.
// 2 = auto-pick by $(interface-name) matching a vendo's interfaceName.
// If 1/2 finds no match, UI falls back to showing the manual picker.
var isMultiVendo = false;
var multiVendoOption = 0;
var multiVendoAddresses = [
	{ vendoName: "Vendo 1", vendoIp: "10.0.0.254", hotspotAddress: "10.0.0.1", interfaceName: "vlan1" }
];
var vendorIpAddress = "10.0.0.254";
// Vendo URLs used to be built as the literal scheme glued to the address and
// the path, which breaks on the two things an operator actually types into
// settings.json: the address the way a browser shows it ("http://10.0.0.254")
// produced "http://http://10.0.0.254/topUp", and a trailing slash produced a
// double slash. Accept a bare address, host:port or a full URL, and keep the
// scheme when one is already there. A LAN vendo answers plain http, so http is
// the default here -- not the portal page's protocol.
function vendoUrl(path) {
	var v = String(vendorIpAddress == null ? "" : vendorIpAddress).trim().replace(/\/+$/, "");
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) { v = "http://" + v; }
	return v + path;
}
var brandHeaderHtml = "Voucher<em>Hotspot</em>";
// Footer link to the operator's page. The URL defaults to empty, which keeps
// the pill hidden until settings.json names one - a router that was never
// configured shows no dead link. Only http(s) is honoured; see
// renderFooterSocial() for why the scheme is checked.
var footerSocialUrl = "";
var footerSocialLabel = "Facebook";
var footerSocialIcon = "facebook";
var currencySym = "₱";
var showMemberSection = true;
var showTrialLogin = false;
var trialNoExtend = true;
// Send the client's own MAC as the voucher code. The coin box only mints
// a random code when the topUp POST carries an empty voucher, so a
// filled-in MAC makes it register that MAC as the hotspot user. The
// namespace becomes 48 bits instead of 8,999 codes. Typeable codes are
// not lost - the input stays editable and doLogin reads it first.
var macAsVoucherCode = false;
// Add time from a second voucher without inserting coins. The coin box
// does the merge itself and only answers on builds that expose
// /convertVoucher, so this is opt-out per site.
var showConvertVoucher = true;
	// Set only when settings.json was served but would not parse. Missing file is
// a supported case (the fallbacks above), malformed JSON is an operator error
// and must not be silent - see the note at the parse below.
var __settingsLoadError = "";
// Shape problems found in an otherwise parseable settings.json. Kept apart
// from __settingsLoadError so the message can say which key is wrong.
var __settingsProblems = [];

// settings.json used to be fetched with a SYNCHRONOUS XHR at module scope,
// which blocked the main thread before anything painted. It is now an
// ordinary async step in the boot chain: loadSettings() fetches,
// applySettings() parses, reportSettingsError() surfaces a bad file. Nothing
// reads these globals before boot() reaches the settings step - the only
// consumer is applyFlags(), which runs straight after it.
var __settingsText = "";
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
	// Absolute path first, so it works whatever the router html-directory
	// is, then relative. settings.local.json (gitignored, from
	// settings.example.json) is per-installation overrides and wins over the
	// committed settings.json when the operator deploys one.
	tryOne("/settings.local.json", function () {
		tryOne("/settings.json", function () {
			tryOne("settings.local.json", function () { tryOne("settings.json", null); });
		});
	});
	return d.promise();
}

// validateSettings() lives in pure.js (loaded before this file).

function applySettings(text) {
	try {
		var __setJson = null;
		try {
			// A settings.json edited on Windows can start with a UTF-8 BOM;
			// JSON.parse rejects it and the portal silently fell back to every
			// default even though the file was there and readable.
			__setJson = JSON.parse(String(text || "{}").replace(/^\uFEFF/, ""));
		} catch (e3) {
			// Served but unparseable - in practice a missing comma or brace from
			// hand-editing. Swallowing this made a broken settings.json look
			// exactly like the portal ignoring it, and the only visible symptom
			// was the fallback brand in the header. Recorded and surfaced above.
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
	// No $(function) wrapper: by the time this runs the whole script has
	// evaluated and boot() is past the settings step, so the DOM is up.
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


var ROUTER_TIMEOUT = 3000;
var VENDO_TIMEOUT = 5000;
// Rates get their own, longer deadline: the vendo is a single-threaded ESP, and
// it can be mid-way through a coin poll when the page asks for the rate list.
var RATES_TIMEOUT = 6000;

var voucher = (function(){ try { var k = scopedKey('activeVoucher'); var v = getStorageValue(k); if (v != null) return v; // migrate bare key once
	var bare = getStorageValue('activeVoucher'); if (bare != null && bare !== "") { setActiveVoucher(bare); removeStorageValue('activeVoucher'); return bare; } return ""; } catch(e){ return ""; } })();
if (voucher == null) { voucher = ""; }
var STATE = (typeof PAGE !== 'undefined') ? PAGE : 'login';
var insertingCoin = false;
// True once the customer types in the voucher box. From that moment their
// code wins over anything the portal pre-fills or auto-resumes. portal.html
// sets it on focus/input, so it must not be reset here.
if (typeof window.__voucherTouched === "undefined") { window.__voucherTouched = false; }
var totalCoinReceived = 0;
// Tiny count-up for the coin total: polls land ~1/s, so animate only
// 300ms and only upward; a restart mid-flight just snaps to target.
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
var timer = null;
var bootDone = false;
// Pending auto-login: queued by resumeSession/reLogin, drained by hideBoot
// The dwell is the customer's chance to type a different voucher. One second
// was not enough: the auto-connect fired while they were still typing and
// logged them back into the old code.
var AUTO_LOGIN_DWELL_MS = 2000;
window.__pendingAutoLogin = null;
window.__autoLoginTimer = null;
function queueAutoLogin(fn) {
	window.__pendingAutoLogin = fn;
	try { if (typeof bootDone !== "undefined" && bootDone) { drainAutoLogin(); } } catch (e) {}
}
function cancelAutoLogin() {
	window.__pendingAutoLogin = null;
	try { if (window.__autoLoginTimer) { clearTimeout(window.__autoLoginTimer); window.__autoLoginTimer = null; } } catch (e) {}
}
// Auto-connect is only safe while the customer has not taken the field and
// no coin insert is running. Either one means they mean to use their own
// code, and the old voucher must not be submitted over it.
function autoLoginAllowed() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return false; } } catch (eR) {}
	try { if (window.__voucherTouched) { return false; } } catch (e) {}
	try { if (typeof insertingCoin !== "undefined" && insertingCoin) { return false; } } catch (e2) {}
	// Typing in the MEMBER form counts as taking the field too. Typing a
	// username + password takes longer than the auto-login dwell, so without
	// this check the voucher auto-connect fired mid-typing and the customer
	// was logged in with the voucher code, never submitting their account.
	try {
		var mu = document.getElementById("memberUsername");
		var mp = document.getElementById("memberPassword");
		if ((mu && (document.activeElement === mu || mu.value)) || (mp && (document.activeElement === mp || mp.value))) { return false; }
	} catch (e3) {}
	return true;
}
function drainAutoLogin() {
	var fn = window.__pendingAutoLogin;
	window.__pendingAutoLogin = null;
	if (!fn) { return; }
	try { if (window.__autoLoginTimer) { clearTimeout(window.__autoLoginTimer); } } catch (e) {}
	window.__autoLoginTimer = setTimeout(function () {
		window.__autoLoginTimer = null;
		// The customer may have taken the field or started a coin insert
		// while this waited. Either means their code wins, not the old one.
		if (!autoLoginAllowed()) { return; }
		try { fn(); } catch (e) {}
	}, AUTO_LOGIN_DWELL_MS);
}
// Per-site scope from the router-published site ID (data/site-id.txt, written
var siteIdSuffix = "";

function sfxVibrate(pattern) {
	try {
		if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { return; }
		if (navigator.vibrate) { navigator.vibrate(pattern); }
	} catch (e) { }
}
// iOS Safari only lets audio through when play() runs inside a real tap.
// Every sound here fires from an XHR callback (topUp success, coin poll,
// countdown tick), which is outside the gesture, so play() rejected with
// NotAllowedError and sfxPlayFile swallowed it: the customer got a completely
// silent portal on iPhone while Android played every blip.
//
// The fix is to spend the gesture on the tap that STARTS the flow, priming
// both an AudioContext (which is what iOS actually gates) and each Audio
// element. A silent one-frame buffer through the context, plus a muted
// play()/pause() on the looping bed, and every later play() is already
// unlocked. Once, on the first gesture, cost is zero after that.
var sfxUnlocked = false;
function sfxUnlock() {
	if (sfxUnlocked) { return; }
	sfxUnlocked = true;
	try {
		var AC = window.AudioContext || window.webkitAudioContext;
		if (AC) {
			var ctx = new AC();
			// One frame of silence: enough to open the audio session without
			// making a sound. resume() is for the case where iOS created the
			// context already suspended.
			var buf = ctx.createBuffer(1, 1, 22050);
			var srcNode = ctx.createBufferSource();
			srcNode.buffer = buf;
			srcNode.connect(ctx.destination);
			srcNode.start(0);
			if (ctx.state === "suspended" && ctx.resume) { ctx.resume(); }
		}
	} catch (e) { }
	// Prime the loop bed itself. It is the element that plays on INSERT COIN,
	// and iOS unlocks per-element, so the one-shots still need their own
	// gesture-time play(). Muted + zero volume keeps this inaudible.
	var SRC = {
		insert: snd("assets/sounds/insertcoinbg.mp3"),
		inserted: snd("assets/sounds/insertedcoin.mp3"),
		success: snd("assets/sounds/success.mp3"),
		error: snd("assets/sounds/error.mp3")
	};
	// One element per call, held as a PARAMETER. It used to be a `var` inside
	// the loop below, which is function-scoped: all four play() callbacks shared
	// one binding, so every reset() un-paused and un-muted the LAST element and
	// left insert/inserted/success pinned at volume 0 for the rest of the
	// session. That is what made the portal silent everywhere, not just iPhone.
	function primeOne(a) {
		if (!a) { return; }
		// volume 0 rather than muted: iOS treats a muted element as not worth
		// unlocking, and `muted` would also have to be unset again later. Volume
		// is restored before anything audible can play.
		a.volume = 0;
		var reset = function () {
			try { a.pause(); a.currentTime = 0; a.volume = 1; } catch (e) { }
		};
		var p = a.play();
		if (p && typeof p.then === "function") { p.then(reset, reset); }
		else { reset(); }
	}
	for (var k in SRC) {
		try {
			if (!Object.prototype.hasOwnProperty.call(SRC, k)) { continue; }
			if (!sfxAudio[k]) { sfxAudio[k] = new Audio(SRC[k]); }
			primeOne(sfxAudio[k]);
		} catch (e) { }
	}
}
// Capture phase, once. Catches taps anywhere (the coin button, CONNECT, the
// member toggle) without touching every onclick handler, and also catches the
// case where the customer's first interaction is a keyboard Enter on desktop.
(function () {
	if (typeof document === "undefined") { return; }
	var armed = true;
	function firstGesture() {
		if (!armed) { return; }
		armed = false;
		try { sfxUnlock(); } catch (e) { }
		try {
			document.removeEventListener("touchend", firstGesture, true);
			document.removeEventListener("click", firstGesture, true);
			document.removeEventListener("keydown", firstGesture, true);
		} catch (e) { }
	}
	try {
		document.addEventListener("touchend", firstGesture, true);
		document.addEventListener("click", firstGesture, true);
		document.addEventListener("keydown", firstGesture, true);
	} catch (e) { }
})();
// Press feedback: mirror :active with a .pressed class from pointerdown, so
// taps visibly register on touch webviews where :active styling can lag or
// need a hover-capable pointer. Delegated, so buttons created later
// (history/bank rows, toast close buttons) are covered too. The coin button
// keeps its bespoke press state and is excluded. Cleared on pointerup/
// cancel/blur, plus a 450ms failsafe so a lost pointerup cannot stick it.
(function () {
	if (typeof document === "undefined" || !document.addEventListener) { return; }
	var SEL = '#app button, #app a.btn, #app .trial-toggle, #app .convertlink, #app .footer-social, #app .metaval-copy, .boot-retry, #voucher-toasts .jclose';
	function pressTarget(e) {
		try {
			var t = e && e.target;
			if (t && t.closest) { return t.closest(SEL); }
		} catch (err) {}
		return null;
	}
	function clearPressed() {
		try {
			var els = document.querySelectorAll('.pressed');
			for (var i = 0; i < els.length; i++) { els[i].classList.remove('pressed'); }
		} catch (e) {}
	}
	try {
		document.addEventListener('pointerdown', function (e) {
			var t = pressTarget(e);
			if (!t || t.disabled || t.id === 'insertBtn') { return; }
			t.classList.add('pressed');
			setTimeout(function () { try { t.classList.remove('pressed'); } catch (err) {} }, 450);
		}, true);
		document.addEventListener('pointerup', clearPressed, true);
		document.addEventListener('pointercancel', clearPressed, true);
		window.addEventListener('blur', clearPressed);
	} catch (e) { }
})();
// ponytail: the version used to be a hand-kept literal here AND in the script
// tags AND in a vNNN string in the footer, so a partial bump stranded the
// sounds and the footer behind the CSS. core.js is loaded from a URL that
// already carries its own ?v=, so read it from there and use it for both the
// sounds and the displayed build. One place to bump: the <script> tags.
var SOUND_V = (function () {
	try {
		var s = (document.currentScript && document.currentScript.src) || "";
		var m = /(\?v=[\w.\-]+)/.exec(s);
		if (m) { return m[1]; }
	} catch (e) { }
	return "?v=26";
})();
function snd(p) { return p + SOUND_V; }
var sfxAudio = {};
function sfxPlayFile(name, src, loop, fallback) {
	try {
		var a = sfxAudio[name];
		if (!a) {
			a = new Audio(src);
			a.preload = "auto";
			sfxAudio[name] = a;
		}
		// sfxUnlock primes these elements at volume 0 and restores it when the
		// play() promise settles. If that restore is ever lost (an aborted
		// decode, a rejected play that never fires its callback), the sound
		// stays silent forever. Re-assert full volume on the way out so a stuck
		// element cannot mute the portal.
		try { a.volume = 1; } catch (e) {}
		if (loop) {
			a.loop = true;
			var p = a.play();
			if (p && typeof p.catch === "function") {
				p.catch(function () { try { fallback && fallback(); } catch (e) {} });
			}
		} else {
			// Reuse the cached element instead of cloning a fresh Audio per
			// blip (one per coin, countdown warning and error toast).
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
	// No reduced-motion gate here. That preference is about movement, not
	// sound: it was silencing the coin slot for the wrong users while
	// everyone else got an audio loop they never asked for.
	sfxStopLoop();
	sfxPlayFile("insert", snd("assets/sounds/insertcoinbg.mp3"), true, null);
}
// ponytail: this is a metered captive portal, so boot-time bytes are the
// expensive kind. "insert" is the looping bed that plays the moment the
// customer taps INSERT COIN, so it stays eager (2.7 KB). "inserted" and
// "success" are one-shots that only fire after a coin lands, success.mp3
// alone is 26 KB, so they load on first play instead. sfxPlayFile already
// creates-and-caches, so nothing is fetched twice. Saves ~30 KB and two
// parallel requests off the critical path.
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

(function ($) {
	if (!$ || $.toast) { return; }
	var COLORS = { success: "#067647", error: "#d92d20", info: "#175cd3", warning: "#b7791f" };
	$.toast = function (o) {
		o = o || {};
		// Error toasts speak. Here rather than per call site so a new error
		// path cannot forget, and only here so notifyCoinSlotError does not
		// need its own copy.
		if (o.type === "error") {
			try { sfxPlayFile("error", snd("assets/sounds/error.mp3"), false, null); } catch (e) {}
			try { sfxVibrate([70, 40, 70]); } catch (e) {}
		}
		var box = document.getElementById("voucher-toasts");
		if (!box) {
			box = document.createElement("div");
			box.id = "voucher-toasts";
			box.setAttribute("role", "status");
			box.setAttribute("aria-live", "polite");
			document.body.appendChild(box);
		}
		var el = document.createElement("div");
		el.className = "jtoast";
		if (o.type === "error") { el.setAttribute("role", "alert"); }
		el.style.borderLeftColor = COLORS[o.type] || COLORS.info;
		var b = document.createElement("b");
		b.textContent = o.title || "";
		var s = document.createElement("span");
		s.textContent = o.content || "";
		var x = document.createElement("button");
		x.className = "jclose";
		x.setAttribute("type", "button");
		x.setAttribute("aria-label", "Dismiss");
		x.textContent = "×";
		x.onclick = function () { try { if (el.parentNode) { el.parentNode.removeChild(el); } } catch (e) {} };
		el.appendChild(b);
		el.appendChild(s);
		el.appendChild(x);
		box.appendChild(el);
		setTimeout(function () { el.classList.add("show"); }, 10);
		setTimeout(function () {
			el.classList.remove("show");
			setTimeout(function () { if (el.parentNode) { el.parentNode.removeChild(el); } }, 300);
		}, o.delay || 3000);
	};
})(window.jQuery);

// Storage.

function setStorageValue(key, value) {
	try {
		if (typeof localStorage !== 'undefined' && localStorage != null) {
			localStorage.setItem(key, value);
			return;
		}
	} catch (e) { }
	setCookie(key, value, 364);
}

function getStorageValue(key) {
	try {
		if (typeof localStorage !== 'undefined' && localStorage != null) {
			var value = localStorage.getItem(key);
			if (value != null) { return value; }
		}
	} catch (e) { }
	return getCookie(key);
}

function removeStorageValue(key) {
	try {
		if (typeof localStorage !== 'undefined' && localStorage != null) { localStorage.removeItem(key); }
	} catch (e) { }
	eraseCookie(key);
}

function setCookie(name, value, days) {
	var expires = "";
	if (days) {
		var date = new Date();
		date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
		expires = "; expires=" + date.toUTCString();
	}
	// Values encoded: raw vouchers/member names can contain ";" or "=",
	document.cookie = name + "=" + encodeURIComponent(value || "") + expires + "; path=/; SameSite=Lax";
}

function getCookie(name) {
	var nameEQ = name + "=";
	var ca = document.cookie.split(';');
	for (var i = 0; i < ca.length; i++) {
		var c = ca[i];
		while (c.charAt(0) == ' ') c = c.substring(1, c.length);
		if (c.indexOf(nameEQ) == 0) {
			try { return decodeURIComponent(c.substring(nameEQ.length, c.length)); }
			catch (e) { return c.substring(nameEQ.length, c.length); }
		}
	}
	return null;
}

function eraseCookie(name) {
	// Same path setCookie writes, otherwise the delete targets a cookie
	// scoped to the current document and silently leaves the key behind.
	document.cookie = name + '=; Max-Age=-99999999; path=/';
}

// Venue-scoped voucher storage. A browser on two neighbouring vendos, or a
// router with no site id file, would otherwise share one bucket, so every key
// is suffixed with the router's own site id (see venueScopeSuffix below).
//
// Appending a per-venue segment on top of the site id was implemented here and
// then removed -- see the note above venueScopeSuffix for why, and for where
// the raw values still live if a deployment ever needs it back.

function venueScopeSuffix() {
	var v = "";
	try {
		if (typeof siteIdSuffix !== 'undefined' && siteIdSuffix) v = siteIdSuffix;
		else v = "ERROR SITE ID";
	} catch (e) { }
	return String(v).replace(/[^A-Za-z0-9]/g, "_");
}
function scopedKey(base) {
	var s = venueScopeSuffix();
	return s ? base + "_" + s : base;
}
function getActiveVoucher() {
	var v = getStorageValue(scopedKey('activeVoucher'));
	try {
		var ts = getStorageValue(scopedKey('activeVoucher_ts'));
		var age = Date.now() - parseInt(ts, 10);
		if (v && !ts) {
			// A code saved before the timestamp existed (or written while
			// the ts write was failing) would otherwise never age out.
			// Stamp it now so the 7-day cap starts from here.
			setStorageValue(scopedKey('activeVoucher_ts'), String(Date.now()));
		} else if (v && isFinite(age) && age > 7*24*60*60*1000) {
			removeActiveVoucher();
			return "";
		} else if (v && ts && !isFinite(age)) {
			// Corrupt _ts must not wipe a live voucher, restamp instead.
			setStorageValue(scopedKey('activeVoucher_ts'), String(Date.now()));
		}
	} catch(e){}
	return v;
}
function setActiveVoucher(v) {
	try {
		var k = scopedKey('activeVoucher');
		var prev = getStorageValue(k);
		var ts = getStorageValue(scopedKey('activeVoucher_ts'));
		// Value or stale timestamp changed? Avoid a localStorage write on
		// every 1 s poll tick with the same values.
		if (prev !== v || !ts || (Date.now() - parseInt(ts, 10)) > 60000) {
			setStorageValue(scopedKey('activeVoucher_ts'), String(Date.now()));
			setStorageValue(k, v);
		}
	} catch(e){}
	return v;
}
function removeActiveVoucher() { try { removeStorageValue(scopedKey('activeVoucher_ts')); } catch(e){} return removeStorageValue(scopedKey('activeVoucher')); }
// Adopt the venue-scoped voucher and prefill the box, safe to run twice.
// boot() runs before loadSiteId() resolves, so its first pass reads the
// "ERROR SITE ID" bucket and loadSiteId() has to correct it afterwards. Only
// ever overwrites values WE wrote (__prefillVoucher / __adoptedPre) so a live
// voucher from detectState() and anything the customer is typing survive.
function adoptScopedVoucher(fill) {
	try {
		// What to show in the box, best first:
		//   1. the code this phone is already credited with (known good),
		//   2. the most recent code from history (that venue's own list only),
		//   3. the MAC, which with macAsVoucherCode IS the voucher.
		// The MAC used to win outright and displace a real stored code, because
		// it was written into the box before the venue scope resolved and
		// nothing marked it as replaceable.
		var sv = getActiveVoucher();
		if (!sv) {
			try {
				var hist = getVoucherHistory();
				// Newest first, and any voucher entry is a code this phone has
				// already used successfully, so it beats a MAC nobody typed.
				// Member entries are skipped: an account name is not a voucher
				// code and must never land in the voucher box.
				if (hist) {
					for (var hi = 0; hi < hist.length; hi++) {
						if (hist[hi] && hist[hi].v && !hist[hi].member) { sv = String(hist[hi].v); break; }
					}
				}
			} catch (e2) { }
		}
		if (!sv) { try { sv = window.__macPrefill || ""; } catch (e3) { } }
		// A code the customer just submitted outranks the stored one: they
		// asked for that code, and adopting the previous one here is what put
		// the old voucher back in the box after a failed login.
		try {
			var sub = submittedVoucherForPage();
			if (sub) { sv = sub; }
		} catch (e4) { }
		var mine = (voucher === "" || voucher === window.__adoptedPre);
		if (mine) { voucher = sv; window.__adoptedPre = sv; }
		if (fill && $("#voucherInput").length > 0) {
			var cur = String($("#voucherInput").val() || "");
			if (cur === "" || cur === window.__prefillVoucher) {
				prefillVoucherBox(sv);
			}
		}
		return sv;
	} catch (e) { return ""; }
}
// Login history: venue-scoped, max 30, newest first, a new entry pushes
// the oldest out. Voucher entries are {v,t,m}; member logins are recorded
// as tagged entries {v,t,m,member:1,pw} (username always, password when the
// successful login supplied one -- stored on this device only, under the
// same 90-day prune as the codes). The tag is load-bearing: adopt/resume
// paths must never treat a member name as a voucher code, and the history
// tap must fill the member form, not the voucher box.
var VOUCH_HISTORY_MAX = 30;
// Codes older than these are dropped on the first read after the site scope
// resolves. History is "codes I used", so 90 days is plenty; a banked code can
// sit unused for longer, hence the wider window. Without this the lists (and
// their quota use) only ever grew on a phone that never cleared storage.
var VOUCH_HISTORY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
var VOUCH_BANK_TTL_MS = 180 * 24 * 60 * 60 * 1000;
var __vouchPruned = false;
var __pendingHistPush = [];
function siteScopeReady() { try { return typeof siteIdSuffix !== 'undefined' && !!siteIdSuffix; } catch (e) { return false; } }
// Site ID missing => the scope would be the shared "ERROR SITE ID" bucket, so
// codes leak between neighbouring vendos. Save nothing and show nothing until
// the file is published; the queue drains if it arrives (Scripts-F).
//
// The venue segment is deliberately NOT required here. It refines the key on
// the routers that can supply one, but an absent segment must never cost the
// customer their history: a router that leaves every venue variable
// unexpanded would otherwise show "Voucher history is unavailable on this
// network" forever, with a perfectly good site id in hand. Scope then falls
// back to the site-id-only bucket, which is no worse than before this
// segmentation existed.
var __histBlocked = false;
// Set only when the site-id fetch definitively failed/unreadable: history
// then fails soft into the shared "ERROR SITE ID" bucket (scopedKey's
// no-suffix fallback) instead of being blocked until the operator publishes
// the file. While the fetch is merely in flight, histBlocked stays true and
// entries queue (see recordHistoryEntry).
var __siteIdFallback = false;
function histBlocked() { if (__siteIdFallback) { return false; } return !!__histBlocked || !siteScopeReady(); }
function flushPendingHistory() {
	var q = __pendingHistPush; __pendingHistPush = [];
	for (var i = 0; i < q.length; i++) {
		try {
			var it = q[i];
			if (it && typeof it === "object" && it.member) { pushMemberHistory(it.v, it.pw); }
			else if (it && typeof it === "object") { pushVoucherHistory(it.v); }
			else { pushVoucherHistory(it); }
		} catch (e) {}
	}
}
function pruneVoucherList(base, max, ttlMs) {
	var raw = getStorageValue(scopedKey(base));
	if (raw == null || raw === "") { return; }
	var list;
	try { list = JSON.parse(raw); } catch (e) { return; }
	if (!(list instanceof Array) || !list.length) { return; }
	var now = Date.now();
	var out = [];
	for (var i = 0; i < list.length && out.length < max; i++) {
		var e = list[i];
		if (!e || typeof e.v !== "string" || !e.v) { continue; }
		// Entries without a usable timestamp cannot be aged out, so they are
		// dropped too; every writer in this file stamps t.
		var t = parseInt(e.t, 10);
		if (!isFinite(t) || t <= 0 || now - t > ttlMs) { continue; }
		out.push(e);
	}
	var before = "";
	var after = "";
	try { before = JSON.stringify(list); after = JSON.stringify(out); } catch (e2) { return; }
	if (before !== after) { try { setStorageValue(scopedKey(base), after); } catch (e3) {} }
}
// One pass per page load, and only once the real site scope is known: the
// "ERROR SITE ID" bucket is shared, so pruning it could delete another
// venue's codes. Called from the two getters so every reader sees the result.
function pruneVoucherStore() {
	if (__vouchPruned || histBlocked()) { return; }
	__vouchPruned = true;
	try { pruneVoucherList('voucherHistory', VOUCH_HISTORY_MAX, VOUCH_HISTORY_TTL_MS); } catch (e) {}
	try { pruneVoucherList('voucherBank', VOUCH_BANK_MAX, VOUCH_BANK_TTL_MS); } catch (e) {}
}
function getVoucherHistory() { if (histBlocked()) { return []; } pruneVoucherStore(); try { var h = JSON.parse(getStorageValue(scopedKey('voucherHistory')) || "[]"); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
function queueHistoryEntry(entry) {
	try {
		for (var i = 0; i < __pendingHistPush.length; i++) {
			var q = __pendingHistPush[i];
			var qv = (q && typeof q === "object") ? q.v : q;
			var qm = (q && typeof q === "object" && q.member) ? 1 : 0;
			if (String(qv || "") === String(entry.v || "") && qm === (entry.member ? 1 : 0)) { return; }
		}
		if (__pendingHistPush.length < 30) {
			__pendingHistPush.push(entry);
			try { setStorageValue('pendingHistQueue', JSON.stringify(__pendingHistPush)); } catch (e) {}
		}
	} catch (e) {}
}
function recordHistoryEntry(entry) {
	if (!entry || !entry.v) { return; }
	if (histBlocked()) { queueHistoryEntry(entry); return; }
	// Same kind + same value replaces (and re-dates) the old entry; a voucher
	// code and a member account that happen to share a string stay separate.
	var h = getVoucherHistory().filter(function (e) { return !(e && String(e.v || "") === String(entry.v || "") && !!e.member === !!entry.member); });
	h.unshift(entry);
	try { setStorageValue(scopedKey('voucherHistory'), JSON.stringify(h.slice(0, VOUCH_HISTORY_MAX))); } catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}
}
function pushVoucherHistory(vc) {
	vc = String(vc || "").trim();
	if (!vc) { return; }
	var m = "";
	try { m = String(window.mac || "").toUpperCase(); } catch (e2) {}
	recordHistoryEntry({ v: vc, t: Date.now(), m: m });
}
// Member passwords are saved only when the customer opts in (history view
// toggle, default off): entries then hold the username only. Turning the
// opt-in off scrubs passwords already saved. Stored values live in this
// device's venue-scoped history under the same 90-day prune as codes.
function rememberMemberPw() {
	try { return getStorageValue('rememberMemberPw') === '1'; } catch (e) { return false; }
}
function scrubMemberPasswords() {
	if (histBlocked()) { return; }
	try {
		var h = getVoucherHistory();
		var changed = false;
		for (var i = 0; i < h.length; i++) {
			if (h[i] && h[i].member && h[i].pw) { h[i].pw = ""; changed = true; }
		}
		if (changed) { setStorageValue(scopedKey('voucherHistory'), JSON.stringify(h)); }
	} catch (e) {}
}
function setRememberMemberPw(on) {
	try { setStorageValue('rememberMemberPw', on ? '1' : '0'); } catch (e) {}
	if (!on) { scrubMemberPasswords(); }
}
// Member logins are recorded only from a successful status render (see
// render()), with the password parked at submit time in portal.html. When
// this session supplied no password (e.g. a fresh tab recognized the member
// from history), the previously saved one is kept instead of blanking it.
function pushMemberHistory(name, pw) {
	name = String(name || "").trim();
	if (!name) { return; }
	pw = (pw == null) ? "" : String(pw);
	if (!rememberMemberPw()) { pw = ""; }
	if (!pw && rememberMemberPw()) {
		try {
			var h = getVoucherHistory();
			for (var i = 0; i < h.length; i++) {
				if (h[i] && h[i].member && String(h[i].v || "").trim().toLowerCase() === name.toLowerCase() && h[i].pw) { pw = String(h[i].pw); break; }
			}
		} catch (e) {}
	}
	var m = "";
	try { m = String(window.mac || "").toUpperCase(); } catch (e2) {}
	recordHistoryEntry({ v: name, t: Date.now(), m: m, member: 1, pw: pw });
}
function useHistoryVoucher(vc) {
	vc = String(vc || "");
	if (!vc) { return; }
	// Picking a code from history is the customer choosing a voucher. The
	// pending auto-connect must not submit the old code over it.
	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	// Fill the field like the bank rows do. A returning customer taps the
	// code they used last and expects it ready to connect - the clipboard
	// alone costs a long-press and a paste on a phone.
	try { $("#voucherInput").val(vc); } catch (e) {}
	try { closeHistoryView(); } catch (e) {}
	try {
		if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(vc); }
		else { var ta = document.createElement('textarea'); ta.value = vc; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} document.body.removeChild(ta); }
	} catch (e) {}
	try { $.toast({ title: 'Copied', content: "Voucher copied to clipboard", type: 'success', delay: 2500 }); } catch (e) {}
}
// Picking a member entry fills the MEMBER form (never the voucher box) and
// opens that section; nothing is submitted -- the customer taps Login.
function useHistoryMember(entry) {
	var name = String((entry && entry.v) || "").trim();
	if (!name) { return; }
	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	try { closeHistoryView(); } catch (e) {}
	// On the status view there is no member form on screen (a logout reloads
	// the page anyway), so mirror the voucher row there: copy the username.
	// The password is never put on the clipboard.
	var onLoginView = (typeof STATE === "undefined" || STATE === "login");
	if (!onLoginView) {
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(name); }
			else { var ta = document.createElement('textarea'); ta.value = name; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} document.body.removeChild(ta); }
		} catch (e) {}
		try { $.toast({ title: 'Copied', content: "Member username copied to clipboard", type: 'success', delay: 2500 }); } catch (e) {}
		return;
	}
	var pw = (entry && entry.pw) ? String(entry.pw) : "";
	try {
		var body = document.getElementById('memberSectionBody');
		if (body) { body.style.display = "block"; }
		var head = document.getElementById('memberSectionBodyHead');
		if (head) { head.setAttribute("aria-expanded", "true"); }
		var mu = document.getElementById('memberUsername');
		if (mu) { mu.value = name; }
		var mp = document.getElementById('memberPassword');
		if (mp) { mp.value = pw; }
	} catch (e) {}
	try { $.toast({ title: 'Member login', content: pw ? "Account filled — tap Login to continue" : "Username filled — enter your password", type: 'success', delay: 3000 }); } catch (e) {}
	try {
		var pwEl = document.getElementById('memberPassword');
		var btn = document.querySelector('.memlogin');
		if (!pw && pwEl && pwEl.focus) { pwEl.focus(); }
		else if (btn && btn.focus) { btn.focus(); }
	} catch (e) {}
}
function paintVoucherHistory() {
	var box = document.getElementById('vhistFull');
	if (!box) { return; }
	if (histBlocked()) { box.textContent = "Login history is unavailable on this network."; return; }
	var h = getVoucherHistory();
	var bank = [];
	try { bank = getVoucherBank(); } catch (e) {}
	box.innerHTML = "";
	if (!h.length && !bank.length) { box.textContent = "No saved logins yet."; return; }
	// Saved (banked) codes first: these are pinned beyond the history prune.
	if (bank.length) {
		var bh = document.createElement('div');
		bh.className = 'vhist-sect';
		bh.textContent = 'Saved codes';
		box.appendChild(bh);
		bank.forEach(function (e) {
			box.appendChild(bankCodeRow(e, function () { useBankVoucher(e.v); }));
		});
		var rh = document.createElement('div');
		rh.className = 'vhist-sect';
		rh.textContent = 'Recent';
		box.appendChild(rh);
	}
	h.forEach(function (e) {
		var r = document.createElement('button');
		r.type = 'button';
		r.className = 'vhist-row';
		var left = document.createElement('span');
		left.className = 'vhist-left';
		var c = document.createElement('span');
		c.className = 'vhist-code';
		c.textContent = e.v;
		left.appendChild(c);
		if (e.member) {
			var badge = document.createElement('span');
			badge.className = 'vhist-badge';
			badge.textContent = 'MEMBER';
			left.appendChild(badge);
		}
		var sub = "";
		try { sub = new Date(e.t).toLocaleDateString(); } catch (err) {}
		if (e.m) { sub += (sub ? " · " : "") + e.m; }
		if (e.member) { sub += ((sub ? " · " : "") + (e.pw ? "Member login · password saved" : "Member login")); }
		if (sub) {
			var s = document.createElement('span');
			s.className = 'vhist-sub';
			s.textContent = sub;
			left.appendChild(s);
		}
		r.appendChild(left);
		var cp = document.createElement('span');
		cp.className = 'vhist-copy';
		cp.setAttribute('aria-hidden', 'true');
		cp.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
		r.appendChild(cp);
		r.addEventListener('click', function () {
			if (e.member) { useHistoryMember(e); }
			else { useHistoryVoucher(e.v); }
		});
		var wrap = document.createElement('div');
		wrap.className = 'vhist-wrap';
		wrap.appendChild(r);
		// Voucher rows can be pinned into Saved (the bank). Member rows have
		// no pin: the bank holds voucher codes only.
		if (!e.member) {
			var saved = false;
			try { saved = bankHas(e.v); } catch (err) {}
			var sv = document.createElement('button');
			sv.type = 'button';
			sv.className = 'vhist-save';
			sv.textContent = saved ? 'Saved' : 'Save';
			sv.setAttribute('aria-label', (saved ? 'Remove ' : 'Save ') + e.v + (saved ? ' from' : ' to') + ' saved codes');
			sv.addEventListener('click', function (ev) {
				try { ev.stopPropagation(); } catch (ex) {}
				try {
					if (bankHas(e.v)) { removeFromVoucherBank(e.v); }
					else { addToVoucherBank(e.v); }
				} catch (ex) {}
				try { paintVoucherHistory(); } catch (ex) {}
			});
			wrap.appendChild(sv);
		}
		box.appendChild(wrap);
	});
}
function showHistoryView() {
	try { window.__histOpener = document.activeElement; } catch (e) {}
	try {
		var rp = document.getElementById('rememberPwToggle');
		if (rp) { rp.checked = rememberMemberPw(); }
	} catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}
	try { document.getElementById('view-history').style.display = "block"; } catch (e) {}
	window.__histOpen = true;
	try { document.getElementById('histBack').focus(); } catch (e) {}
}
function closeHistoryView() {
	try { document.getElementById('view-history').style.display = "none"; } catch (e) {}
	window.__histOpen = false;
	try { if (window.__histOpener && document.contains(window.__histOpener)) { window.__histOpener.focus(); } window.__histOpener = null; } catch (e) {}
}
// Support diagnostics: reachable by tapping the footer copyright/version 3x
// within 2.5s (no query param needed on a customer's phone). Everything shown
// is already in memory or storage -- nothing new is fetched.
var __diag = { t0: Date.now(), settingsMs: null, detectMs: null, bootTotalMs: null, rates: null, siteId: null, lastErr: null };
var __diagTaps = [];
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
		add('History', h.length + ' entries, ' + getVoucherBank().length + ' saved');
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
(function () {
	// Triple-tap on the footer meta (version/copyright/site tag) opens the sheet.
	function bump() {
		var now = Date.now();
		__diagTaps.push(now);
		__diagTaps = __diagTaps.filter(function (t) { return now - t < 2500; });
		if (__diagTaps.length >= 3) { __diagTaps = []; try { openDiag(); } catch (e) {} }
	}
	function bind(id) {
		try {
			var el = document.getElementById(id);
			if (el) { el.addEventListener('click', bump); }
		} catch (e) {}
	}
	bind('portalVer'); bind('footCopy'); bind('siteTag');
	try {
		document.addEventListener('keydown', function (ev) {
			if ((ev.key === 'Escape' || ev.keyCode === 27) && window.__diagOpen) { try { closeDiag(); } catch (e) {} }
		});
	} catch (e) {}
})();
// Voucher bank: saved codes clients want quick recall for. No router verify;
// adding a code must never log the device in or touch the current session.
var VOUCH_BANK_MAX = 50;
function getVoucherBank() { if (histBlocked()) { return []; } pruneVoucherStore(); try { var b = JSON.parse(getStorageValue(scopedKey('voucherBank')) || "[]"); return Array.isArray(b) ? b : []; } catch (e) { return []; } }
function bankHas(vc) { var b = getVoucherBank(); for (var i = 0; i < b.length; i++) { if (b[i] && b[i].v === vc) { return true; } } return false; }
function addToVoucherBank(vc) {
	vc = String(vc || "").trim();
	if (!vc) { return false; }
	if (histBlocked()) {
		try { $.toast({ title: "Site ID missing", content: "Failed saving voucher bank. Site ID file is missing.", type: "error", delay: 6000 }); } catch (e) {}
		return false;
	}
	if (bankHas(vc)) { try { $.toast({ title: 'Saved', content: "Voucher already in the bank", type: 'info', delay: 2500 }); } catch (e) {} return true; }
	var b = getVoucherBank();
	b.unshift({ v: vc, t: Date.now(), m: String(window.mac || "").toUpperCase() });
	try { setStorageValue(scopedKey('voucherBank'), JSON.stringify(b.slice(0, VOUCH_BANK_MAX))); } catch (e) {}
	try { paintVoucherBank(); } catch (e) {}
	try { paintConvertBank(); } catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}
	try { $.toast({ title: 'Saved', content: "Voucher added to bank", type: 'success', delay: 2500 }); } catch (e) {}
	return true;
}
function removeFromVoucherBank(vc) {
	vc = String(vc || "").trim();
	if (!vc) { return false; }
	var b = getVoucherBank();
	var out = [];
	for (var i = 0; i < b.length; i++) { if (b[i] && b[i].v !== vc) { out.push(b[i]); } }
	try { setStorageValue(scopedKey('voucherBank'), JSON.stringify(out)); } catch (e) {}
	try { paintVoucherBank(); } catch (e) {}
	try { paintConvertBank(); } catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}
	return out.length !== b.length;
}
function saveVoucherToBank() {
	var vc = "";
	try { vc = String(document.getElementById('bankVoucherInput').value || "").trim(); } catch (e) {}
	if (!vc) { try { vc = String($("#voucherInput").val() || "").trim(); } catch (e) {} }
	if (!vc && typeof getActiveVoucher === 'function') { try { vc = getActiveVoucher(); } catch (e) {} }
	if (vc && addToVoucherBank(vc)) {
		try { document.getElementById('bankVoucherInput').value = ""; } catch (e) {}
	}
}
function useBankVoucher(vc) {
	vc = String(vc || "");
	if (!vc) { return; }
	// Same as history: an explicit pick outranks any pending auto-connect.
	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	try { $("#voucherInput").val(vc); } catch (e) {}
	try { closeBankView(); } catch (e) {}
	try { closeHistoryView(); } catch (e) {}
	try { if (typeof STATE !== 'undefined' && STATE === 'status') { $.toast({ title: 'Loaded', content: 'Voucher copied to the login field', type: 'info', delay: 2500 }); return; } } catch (e) {}
	try { if (typeof setPortalState === 'function') { setPortalState('login'); } } catch (e) {}
}
function bankCodeRow(e, onPick) {
	var wrap = document.createElement('div');
	wrap.className = 'bank-row';
	var r = document.createElement('button');
	r.type = 'button';
	r.className = 'vhist-row';
	var left = document.createElement('span');
	left.className = 'vhist-left';
	var c = document.createElement('span');
	c.className = 'vhist-code';
	c.textContent = e.v;
	left.appendChild(c);
	var sub = "";
	try { sub = new Date(e.t).toLocaleDateString(); } catch (err) {}
	if (e.m) { sub += (sub ? " · " : "") + e.m; }
	if (sub) { var s = document.createElement('span'); s.className = 'vhist-sub'; s.textContent = sub; left.appendChild(s); }
	r.appendChild(left);
	r.setAttribute('data-vc', e.v);
	r.addEventListener('click', onPick);
	wrap.appendChild(r);
	var del = document.createElement('button');
	del.type = 'button';
	del.className = 'bank-del';
	del.setAttribute('aria-label', 'Remove voucher ' + e.v);
	del.textContent = '×';
	del.addEventListener('click', function (ev) {
		try { ev.stopPropagation(); } catch (ex) {}
		removeFromVoucherBank(e.v);
	});
	wrap.appendChild(del);
	return wrap;
}
function paintVoucherBank() {
	var box = document.getElementById('vbankFull');
	if (!box) { return; }
	if (histBlocked()) { box.textContent = "Voucher bank is unavailable on this network."; return; }
	var b = getVoucherBank();
	if (!b.length) { box.textContent = "No saved vouchers yet. Type a voucher code above and press ADD."; return; }
	box.innerHTML = "";
	b.forEach(function (e) {
		box.appendChild(bankCodeRow(e, function () { useBankVoucher(e.v); }));
	});
	try { paintConvertBank(); } catch (e) {}
}
function showBankView() {
	// Bank merged into the unified login-history view (saved section on
	// top); kept as an entry point for any existing caller.
	try { showHistoryView(); } catch (e) {}
}
function closeBankView() {
	try { document.getElementById('view-bank').style.display = "none"; } catch (e) {}
	window.__bankOpen = false;
	try { if (window.__bankOpener && document.contains(window.__bankOpener)) { window.__bankOpener.focus(); } window.__bankOpener = null; } catch (e) {}
}
// Keep Tab inside the history overlay while open (it lives inside #app,
// so inert on #app would trap the overlay itself).
if (!window.__histTrapBound) { window.__histTrapBound = true; try {
document.getElementById('view-history').addEventListener('keydown', function (ev) {
	if (ev.key !== 'Tab' || !window.__histOpen) { return; }
	var f = Array.prototype.filter.call(this.querySelectorAll('button,[href],[tabindex]:not([tabindex="-1"])'), function (el) { return !el.disabled && el.getAttribute("aria-disabled") !== "true" && el.offsetParent !== null; });
	if (!f.length) { return; }
	var first = f[0], last = f[f.length - 1];
	if (ev.shiftKey && document.activeElement === first) { last.focus(); ev.preventDefault(); }
	else if (!ev.shiftKey && document.activeElement === last) { first.focus(); ev.preventDefault(); }
});
} catch (e) {} }
// Same Tab cage for the bank overlay.
if (!window.__bankTrapBound) { window.__bankTrapBound = true; try {
document.getElementById('view-bank').addEventListener('keydown', function (ev) {
	if (ev.key !== 'Tab' || !window.__bankOpen) { return; }
	var f = Array.prototype.filter.call(this.querySelectorAll('button,[href],[tabindex]:not([tabindex="-1"])'), function (el) { return !el.disabled && el.getAttribute("aria-disabled") !== "true" && el.offsetParent !== null; });
	if (!f.length) { return; }
	var first = f[0], last = f[f.length - 1];
	if (ev.shiftKey && document.activeElement === first) { last.focus(); ev.preventDefault(); }
	else if (!ev.shiftKey && document.activeElement === last) { first.focus(); ev.preventDefault(); }
});
} catch (e) {} }
// Modal keyboard behavior is registered at load so history and voucher bank
// support Escape even when the coin panel has never been opened.
if (!window.__coinEscBound) { window.__coinEscBound = true; try {
	document.addEventListener("keydown", function (ev) {
		if ((ev.key === "Escape" || ev.keyCode === 27) && window.__bankOpen) {
			try { closeBankView(); } catch (e) {}
			return;
		}
		if ((ev.key === "Escape" || ev.keyCode === 27) && window.__histOpen) {
			try { closeHistoryView(); } catch (e) {}
			return;
		}
		if ((ev.key === "Escape" || ev.keyCode === 27) && window.__coinOpen) {
			// A purchase POST is in flight. Cancelling here aborts the request
			// while the firmware may already have credited the voucher, so the
			// portal would claim the money was forfeited for time the customer
			// owns. DONE is disabled for the same reason - Escape must not be
			// a way around it.
			if (window.__useVoucherBusy) { return; }
			try { cancelCoin(); } catch (e) {}
		}
	});
} catch (e) {} }
if (!window.__coinTrapBound) { window.__coinTrapBound = true; try {
	document.getElementById("coinPanel").addEventListener("keydown", function (ev) {
		if (ev.key !== "Tab" || !window.__coinOpen) { return; }
		var f = Array.prototype.filter.call(this.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'), function (el) {
			return !el.disabled && el.getAttribute("aria-disabled") !== "true" && el.offsetParent !== null;
		});
		if (!f.length) { ev.preventDefault(); return; }
		var first = f[0], last = f[f.length - 1];
		var title = document.getElementById("coinPanelTitle");
		if (ev.shiftKey && (document.activeElement === first || document.activeElement === title)) {
			last.focus(); ev.preventDefault();
		} else if (!ev.shiftKey && document.activeElement === last) {
			first.focus(); ev.preventDefault();
		}
	});
} catch (e) {} }
// Warn before back/refresh/CNA reclaim forfeits inserted coins.
window.addEventListener("beforeunload", function (e) {
	// Any unload while a coin insert is in flight asks first: the ESP slot may
	// already hold money even before /checkCoin reports it, and reloading
	// drops the slot on the floor. The old totalCoinReceived > 0 condition
	// left the whole wait window unguarded.
	// Keyed on __coinInsertLive, NOT on insertingCoin: pause() sets that one
	// too (to hold off the router's session refresh) and reading the persisted
	// isPaused flag here leaked across pages -- resume() keeps it set until
	// the router rules, so the guard could go dead on a later page.
	// __internalNav is the escape hatch for reloads the portal wants itself.
	try {
		if (window.__internalNav) { return; }
		if (window.__coinInsertLive) { e.preventDefault(); e.returnValue = ""; }
	} catch (err) {}
});
// Abandoned insert = orphaned coin slot. The box keeps the code it minted
// and rejects the NEXT customer with coinslot.busy until its own wait
// window expires, so release the slot when the page goes away.
function releaseCoinSlotOnExit() {
	try {
		if (typeof insertingCoin === "undefined" || !insertingCoin) { return; }
		var vc = window.__cancelVoucher || "";
		if (!vc) { return; }
		if (typeof navigator === "undefined" || !navigator.sendBeacon) { return; }
		var body = "voucher=" + encodeURIComponent(vc) + "&mac=" + encodeURIComponent(String(typeof mac === "undefined" ? "" : mac));
		var blob = new Blob([body], { type: "application/x-www-form-urlencoded" });
		navigator.sendBeacon(vendoUrl("/cancelTopUp"), blob);
	} catch (e) { }
}
// pagehide only, NOT visibilitychange: switching apps to read the code
// hides the tab too, and releasing then would throw away their coins.
window.addEventListener("pagehide", releaseCoinSlotOnExit);
// Same POST but readable, so the caller can carry on. With no pinned code
// we still ask: an empty code just makes the box answer busy and nothing
// else, which costs nothing and occasionally is all a stale slot needs.
function releaseCoinSlot(done) {
	var finish = function () { try { done(); } catch (e) { } };
	try {
		var vc = window.__cancelVoucher || voucher || "";
		$.ajax({
			url: vendoUrl("/cancelTopUp"),
			type: "POST",
			data: "voucher=" + encodeURIComponent(vc) + "&mac=" + encodeURIComponent(String(typeof mac === "undefined" ? "" : mac)),
			dataType: "text",
			timeout: VENDO_TIMEOUT
		}).always(function () { finish(); });
	} catch (e) { finish(); }
}
// Per-voucher keys (remain/tempValidity/validity) are venue-scoped like
// activeVoucher itself, or the same VCxxxxxx code collides across
function vKey(vc, suffix) { return (vc ? scopedKey(vc + suffix) : null); }
function getVouchValue(vc, suffix) { var k = vKey(vc, suffix); return k ? getStorageValue(k) : null; }
function setVouchValue(vc, suffix, val) { var k = vKey(vc, suffix); if (k) { setStorageValue(k, val); } }
function removeVouchValue(vc, suffix) { var k = vKey(vc, suffix); if (k) { removeStorageValue(k); } }
// "A pause is pending". The paused screen itself is driven by the router
// marker in data/<mac>.txt ("<code>#paused#<valid-until>"), so it survives a
// new browser or a phone reboot. These local flags cover the first visit
// after the validity scheduler deleted that marker: the flag is the only
// witness that the absent marker means "expired", not "never paused".
//
// The flag itself is venue-scoped, which is why PAUSE also parks UNSCOPED
// companions: the login page can run before /data/site-id.txt answers, and a
// scoped read then lands in the "ERROR SITE ID" bucket and finds nothing.
// jfPausedPending is the unscoped persistent copy read before the site id is
// known; __jfPauseCode/__jfPauseHold are the one-tab fallbacks.
function getPausedFlag() { return getStorageValue(scopedKey('isPaused')); }
function setPausedFlag() {
	try { setStorageValue('jfPausedPending', "1"); } catch (e) {}
	return setStorageValue(scopedKey('isPaused'), "1");
}
function removePausedFlag() {
	// The companions go with the flag: a hold left behind would keep the login
	// page from ever auto-connecting again.
	try { removeStorageValue('jfPausedPending'); } catch (e) {}
	try { removeSessionValue("__jfPauseToast"); removeSessionValue("__jfPauseCode"); removeSessionValue("__jfPauseHold"); } catch (e) {}
	return removeStorageValue(scopedKey('isPaused'));
}
function getPauseMarkerPending() {
	try { if (getStorageValue('jfPausedPending') == "1") { return true; } } catch (e) {}
	try { if (getPausedFlag() == "1") { return true; } } catch (e) {}
	try { if (getSessionValue("__jfPauseHold") == "1") { return true; } } catch (e) {}
	return false;
}
// Parse the router pause marker. Format: "<code>#paused#<valid-until>" where
// valid-until is the scheduler next-run, or "none" for a no-expiry code.
function parsePauseMarker(str) {
	var s = String(str == null ? "" : str).trim();
	if (!s || s.length > 300 || s.indexOf("<") >= 0 || s === "not found") { return null; }
	var code = "", raw = "";
	var i = s.lastIndexOf("#paused#");
	if (i > 0) {
		code = s.slice(0, i);
		raw = s.slice(i + 8);
	} else {
		i = s.lastIndexOf("#paused");
		if (i > 0 && i + 7 === s.length) { code = s.slice(0, i); raw = "none"; }
		else { return null; }
	}
	code = String(code || "").trim();
	if (!code || isMemberUser(code)) { return null; }
	raw = String(raw || "").trim();
	var noExpiry = (!raw || raw === "none");
	var validUntil = noExpiry ? null : parseValidity(raw);
	return { code: code, noExpiry: noExpiry, validUntil: validUntil, raw: s };
}
// Read this phone's data record. Returns { marker, record }: marker is a
// parsed pause marker, record says the file held a normal session record
// instead. Always retried briefly: the logout response can land before
// OnLogout finishes rewriting the record, and a fresh browser has no local
// pause flag to trigger the retry. A normal record may turn into a marker.
function probePauseState() {
	var d = $.Deferred();
	var left = 4;
	function once(rem) {
		$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT, dataType: "text" })
			.done(function (data) {
				var raw = String(data == null ? "" : data).trim();
				var marker = parsePauseMarker(raw);
				if (marker) { d.resolve({ marker: marker, record: true }); return; }
				var looksRecord = raw.length > 0 && raw.length <= 300 && raw.indexOf("<") < 0 && raw.indexOf("#") > 0 && raw !== "not found";
				// No marker yet: retry a few times in case OnLogout is still writing.
				if (rem > 0) { setTimeout(function () { once(rem - 1); }, 300); return; }
				d.resolve({ marker: null, record: looksRecord });
			})
			.fail(function () {
				if (rem > 0) { setTimeout(function () { once(rem - 1); }, 300); return; }
				d.resolve({ marker: null, record: true, unknown: true });
			});
	}
	once(left);
	return d.promise();
}
// Deliberately UNSCOPED (like autoLoginTried): set before logout and read
// after reload, potentially under a different site scope. Scoped reads used
function getReLoginFlag() { return getStorageValue('reLogin'); }
function setReLoginFlag() { return setStorageValue('reLogin', "1"); }
function removeReLoginFlag() { return removeStorageValue('reLogin'); }

// A member login is not a voucher. portal.html parks the account name (and
// password, for the history entry) it sent before submitting, so a page that
// later sees the same name coming back from the router can tell the two
// apart: the voucher box and the stored active voucher are only ever for
// codes the vendo generated. History does record member logins, but as
// tagged member entries (see pushMemberHistory), never as voucher codes.
function memberLoginName() {
	try { return String(sessionStorage.getItem("__jfMemberLogin") || "").trim(); } catch (e) { return ""; }
}
function memberLoginPw() {
	try { return String(sessionStorage.getItem("__jfMemberPw") || ""); } catch (e) { return ""; }
}
function isMemberUser(name) {
	if (!name) { return false; }
	var n = String(name).trim().toLowerCase();
	if (!n) { return false; }
	var m = memberLoginName();
	if (m && n === m.toLowerCase()) { return true; }
	// A member recorded in history by an earlier successful login on this
	// phone is still a member in a fresh tab, where the session park above
	// is gone -- without this the account name got adopted as a voucher.
	try {
		var h = getVoucherHistory();
		for (var i = 0; i < h.length; i++) {
			if (h[i] && h[i].member && String(h[i].v || "").trim().toLowerCase() === n) { return true; }
		}
	} catch (e) {}
	return false;
}

// Write a value the portal chose into the voucher box. If the customer is
// already in the field, the value is selected so their next keystroke
// REPLACES it. Without this the box ends up holding the old code plus the
// new one, the login is refused, and the old voucher is what gets connected
// afterwards.
function prefillVoucherBox(v) {
	try {
		var vi = document.getElementById("voucherInput");
		if (!vi) { return; }
		vi.value = v;
		window.__prefillVoucher = v;
		if (document.activeElement === vi && vi.select) { vi.select(); }
	} catch (e) { }
}
// The code the customer last submitted. The router answers a failed login by
// re-serving the login page, which has no memory of what was typed, so the
// submit handler parks the code here for the next load to read.
function getSubmittedVoucher() {
	try { return String(sessionStorage.getItem("__jfSubmitted") || ""); } catch (e) { return ""; }
}
function clearSubmittedVoucher() {
	try { sessionStorage.removeItem("__jfSubmitted"); } catch (e) {}
}
// Only trust the parked code on a page that is actually showing a login
// error. Without the error check a stale code from an earlier attempt in the
// same tab would hijack the next fresh login.
function submittedVoucherForPage() {
	var sub = getSubmittedVoucher();
	if (!sub) { return ""; }
	var err = "";
	try { err = String(typeof loginError !== "undefined" && loginError ? loginError : ""); } catch (e) {}
	try {
		var eo = String(typeof loginErrorOrig !== "undefined" && loginErrorOrig ? loginErrorOrig : "");
		if (eo) { err = err ? err : eo; }
	} catch (e2) {}
	return err ? sub : "";
}
// Put the submitted code back into the box. Without this the failed-login
// page came back prefilled with the PREVIOUS voucher, so the customer pressed
// CONNECT again and got logged into the old code.
function restoreSubmittedVoucher() {
	try {
		var sub = submittedVoucherForPage();
		if (!sub) { return ""; }
		// The box on a fresh load holds our own prefill (the stored voucher or
		// the MAC), never the customer's code, so replacing it is safe.
		voucher = sub;
		window.__adoptedPre = sub;
		window.__voucherTouched = true;
		try { if ($("#voucherInput").length > 0) { prefillVoucherBox(sub); } } catch (e) {}
		return sub;
	} catch (e) { return ""; }
}
// Session-scoped auto-login guard. One shot per tab.
// sessionStorage survives reloads in the same tab but dies with the tab,
var __memSession = {};
// Fallback chain: sessionStorage → persistent storage (localStorage/cookie
function setSessionValue(key, value) {
	try {
		if (typeof sessionStorage !== 'undefined' && sessionStorage != null) {
			sessionStorage.setItem(key, value);
			return;
		}
	} catch (e) {}
	try { setStorageValue(key, value); return; } catch (e) {}
	try { __memSession[key] = String(value); } catch (e) {}
}
function getSessionValue(key) {
	try {
		if (typeof sessionStorage !== 'undefined' && sessionStorage != null) {
			var v = sessionStorage.getItem(key);
			if (v != null) { return v; }
		}
	} catch (e) {}
	try { var s = getStorageValue(key); if (s != null) { return s; } } catch (e) {}
	try { if (key in __memSession) { return __memSession[key]; } } catch (e) {}
	return null;
}
function removeSessionValue(key) {
	try {
		if (typeof sessionStorage !== 'undefined' && sessionStorage != null) {
			sessionStorage.removeItem(key);
		}
	} catch (e) {}
	try { removeStorageValue(key); } catch (e) {}
	try { delete __memSession[key]; } catch (e) {}
}
// Deliberately UNSCOPED: one-shot per tab, no venue aspect. Scoping by
// siteIdSuffix used to mark under one key and check under another when the
// async site-id arrived mid-boot, bypassing the guard.
function autoLoginTried() { return getSessionValue('autoLoginTried') === '1'; }
function markAutoLoginTried() { setSessionValue('autoLoginTried', '1'); }
function clearAutoLoginTried() {
	try { removeSessionValue('autoLoginTried'); } catch (e) {}
	try {
		if (typeof sessionStorage !== 'undefined' && sessionStorage != null) {
			var kill = [];
			for (var i = 0; i < sessionStorage.length; i++) {
				var k = sessionStorage.key(i);
				if (k != null && k.indexOf('autoLoginTried') === 0) { kill.push(k); }
			}
			for (var j = 0; j < kill.length; j++) { sessionStorage.removeItem(kill[j]); }
		}
	} catch (e) {}
	try {
		for (var m in __memSession) {
			if (m.indexOf('autoLoginTried') === 0) { delete __memSession[m]; }
		}
	} catch (e) {}
}

function wipePortalStorage() {
	var fixed = ["activeVoucher", "activeVoucher_ts", "isPaused", "jfPausedPending", "forceLogout",
		"redirectLogin", "ignoreSaveCode", "insertCoinRefreshed",
		"totalCoinReceived", "reLogin", "selectedVendo", "voucherHistory",
		"voucherBank", "pendingHistQueue", "lastUp", "lastDown"];
	var scopedBases = ["activeVoucher", "activeVoucher_ts", "isPaused", "reLogin", "selectedVendo", "voucherHistory", "voucherBank", "lastUp", "lastDown", "wifiRates"];
	// Per-voucher keys are <voucher>remain / tempValidity / validity with an
	// optional _<scope> tail. The old regex was tail-anchored with no scope
	// allowed, so it only ever matched unscoped ones and every code the
	// customer ever used leaked three permanent entries.
	// ponytail: anchored at the start too, unanchored, this matched ANY key on
	// the router origin ending in "validity" and deleted it.
	var perVoucher = /^[A-Za-z0-9][A-Za-z0-9-]{2,31}(remain|tempValidity|validity)(_[^_]+)?$/;
	function isOurs(k) {
		if (fixed.indexOf(k) >= 0) { return true; }
		for (var b = 0; b < scopedBases.length; b++) {
			if (k === scopedBases[b] || k.indexOf(scopedBases[b] + "_") === 0) { return true; }
		}
		return perVoucher.test(k);
	}
	// localStorage path: scan the real key list.
	try {
		if (typeof localStorage !== 'undefined' && localStorage != null) {
			var kill = [];
			for (var i = 0; i < localStorage.length; i++) {
				var k = localStorage.key(i);
				if (k != null && isOurs(k)) { kill.push(k); }
			}
			for (var j = 0; j < kill.length; j++) { try { localStorage.removeItem(kill[j]); } catch (e) {} }
		}
	} catch (e) {}
	// Cookie path (no localStorage): the only way to see the keys is the
	// cookie string itself. Skipping this left every deletion a no-op,
	// which is exactly the case the fallback exists for.
	try {
		if (typeof document !== 'undefined' && document.cookie) {
			var names = [];
			var parts = document.cookie.split(';');
			for (var p = 0; p < parts.length; p++) {
				var c = parts[p];
				while (c.charAt(0) == ' ') { c = c.substring(1); }
				var eq = c.indexOf('=');
				var nm = (eq >= 0) ? c.substring(0, eq) : c;
				if (nm && isOurs(nm)) { names.push(nm); }
			}
			for (var n = 0; n < names.length; n++) { try { removeStorageValue(names[n]); } catch (e) {} }
		}
	} catch (e) {}
}

function macNoColon() {
	return String(mac).split(":").join("");
}

// Fetch the router-published site ID (publish-site-id scheduler writes
function loadSiteId() {
	// Cached: boot starts this alongside settings/session detection, and the
	// reLogin fast path asks again -- one fetch per page load, same promise.
	if (window.__siteIdPromise) { return window.__siteIdPromise; }
	var __siteP = $.ajax({ type: "GET", url: "/data/site-id.txt?date=" + (new Date().getTime()), timeout: ROUTER_TIMEOUT })
		.done(function (data) {
			var m = String(data == null ? "" : data).replace(/[^A-Za-z0-9]/g, "");
			if (/^[A-Za-z0-9]{4,32}$/.test(m)) {
				try { siteIdSuffix = m.toUpperCase(); } catch (e) {}
			// Scope is real now, correct whatever boot() adopted from the
			// "ERROR SITE ID" bucket before this fetch resolved.
			__histBlocked = false;
			__siteIdFallback = false;
			try { __diag.siteId = "ok"; } catch (e) {}
			adoptScopedVoucher(true);
			try {
				// Venue-scoped with the bare key as the pre-scope fallback,
				// then the bare key is dropped so there is one source.
				var sel = getStorageValue(scopedKey('selectedVendo'));
				if (!sel) { sel = getStorageValue('selectedVendo'); }
				if (sel) {
					setStorageValue(scopedKey('selectedVendo'), sel);
					removeStorageValue('selectedVendo');
					if (typeof multiVendoOption !== 'undefined' && multiVendoOption === 0) {
						vendorIpAddress = sel;
						$("#vendoSelected").val(sel);
					}
				}
			} catch (e) {}
try { renderSiteTag(); } catch (e) {}
		try { removeStorageValue('voucherHistory'); } catch (e) {}
		try {
			var stashedQ = getStorageValue('pendingHistQueue');
			if (stashedQ) {
				var sq = JSON.parse(stashedQ);
				if (Array.isArray(sq)) { for (var qi = 0; qi < sq.length; qi++) { try { if (__pendingHistPush.indexOf(sq[qi]) === -1) { __pendingHistPush.push(sq[qi]); } } catch (e) {} } }
				removeStorageValue('pendingHistQueue');
			}
		} catch (e) {}
		try { flushPendingHistory(); } catch (e) {}
		try { paintVoucherHistory(); } catch (e) {}
			} else {
				// Published but unreadable/placeholder: fail soft to the shared
				// device-local bucket (see __siteIdFallback) instead of losing
				// history entirely to one router misconfig; queued entries drain.
				__histBlocked = false;
				__siteIdFallback = true;
				try { __diag.siteId = "unreadable (fallback)"; } catch (e) {}
				try { flushPendingHistory(); } catch (e) {}
				try { paintVoucherHistory(); } catch (e) {}
				try {
					if (!getSessionValue("__siteIdWarned")) {
						try { setSessionValue("__siteIdWarned", "1"); } catch (e) {}
						$.toast({ title: "Site ID missing", content: "Site ID file is missing — history will be saved on this device only until it is published.", type: "error", delay: 6000 });
					}
				} catch (e) { }
			}
		})
		.fail(function (xhr, status, err) {
			// No site id: fail soft to the shared "ERROR SITE ID" bucket
			// (device-local, see __siteIdFallback) rather than losing history
			// until the operator publishes the file. Queued entries drain.
			__histBlocked = false;
			__siteIdFallback = true;
			try { __diag.siteId = "fetch failed (fallback)"; } catch (e) {}
			try { if (__pendingHistPush.length) { setStorageValue('pendingHistQueue', JSON.stringify(__pendingHistPush)); } } catch (e) {}
			try { flushPendingHistory(); } catch (e) {}
			try { paintVoucherHistory(); } catch (e) {}
			try {
				if (!getSessionValue("__siteIdWarned")) {
					try { setSessionValue("__siteIdWarned", "1"); } catch (e) {}
					$.toast({ title: "Site ID missing", content: "Site ID file is missing — history will be saved on this device only until it is published.", type: "error", delay: 6000 });
				}
			} catch (e) { }
		});
	window.__siteIdPromise = __siteP;
	return __siteP;
}

// Boot loader.

function setBootText(t) {
	$("#bootText").text(t);
}

function hideBoot() {
	if (bootDone) { return; }
	bootDone = true;
	try { __diag.bootTotalMs = Date.now() - __diag.t0; } catch (e) {}
	$("#app").attr("style", "display: block");
	try { $("#bootLoader").addClass("boot-fade"); } catch (e) {}
	// Arm the one-shot halo fade-in now that the view is actually on screen.
	// Running it from render() would burn the animation while #app was
	// still display:none.
	try { document.body.classList.add("haze-in"); } catch (e) {}
	try { $("#readyNote").text("Portal ready"); } catch (e) {}
	try { drainAutoLogin(); } catch (e) {}
	setTimeout(function () {
		$("#bootLoader").attr("style", "display: none");
		try {
			__fitCache = {};
			fitCountdown("#remainTime");
		} catch (e) { }
	}, 450);
}

// The boot loader's "Loading… x/y" step counter was removed (it only ever
// counted internal steps; the loader screen, its spinner and reveal timing
// are unchanged, as are boot.js's failure text and the 9s "still trying"
// failsafe, which still write to #bootText when there is something to say).
// timedStep stays as a pass-through so its call sites keep their shape; it
// never gated the callers' callbacks, which attach to the promise directly.
function timedStep(label, promise, soft) {
	return promise;
}

function boot() {
	try { startRouterWatch(); } catch (eWatch) {}
	try { bootDone = false; } catch (e) {}
	try { __diag.t0 = Date.now(); } catch (e) {}
	try {
		if (getStorageValue("portalBuild") !== "r5") {
			var wipeKeys = ["activeVoucher", "isPaused", "forceLogout",
				"redirectLogin", "ignoreSaveCode", "insertCoinRefreshed",
				"totalCoinReceived", "reLogin", "selectedVendo"];
			for (var w = 0; w < wipeKeys.length; w++) { eraseCookie(wipeKeys[w]); }
			wipePortalStorage();
			setStorageValue("portalBuild", "r5");
			voucher = "";
		}
	} catch (e) { }
	// settings.json is fetched async now. bootRest reads it, but the site-id
	// fetch and the /status session probe need no settings values, so both
	// start here in parallel with the settings fetch instead of queued
	// behind it -- on a slow ESP that was two serial router round-trips
	// before anything could paint. bootRest still runs once settings land.
	//
	// ponytail: no failsafe here. loadSettings() resolves on both failure paths
	// and $.ajax has a timeout, so it cannot hang; the 9s failsafe further down
	// covers a frozen script either way.
	var __earlyDetectP = null;
	try { loadSiteId(); } catch (e) {}
	try { __earlyDetectP = detectState(); } catch (e) {}
	try {
		timedStep("Loading settings", loadSettings(), true).always(function () {
			try { __diag.settingsMs = Date.now() - __diag.t0; } catch (e) {}
			try { applySettings(__settingsText); } catch (e) {}
			try { reportSettingsError(); } catch (e) {}
			try { bootRest(__earlyDetectP); } catch (e2) { try { hideBoot(); } catch (e3) {} }
		});
	} catch (e) { try { hideBoot(); } catch (e2) {} }
}
function bootRest(earlyDetectP) {
	$("#footYear").text(new Date().getFullYear());
	applyFlags();
	try { sfxPreload(); } catch (e) {}
	// Records the value in __adoptedPre so loadSiteId can correct it later.
	try { adoptScopedVoucher(false); } catch (e) {}
	// A failed login re-serves this page, and the box comes back holding the
	// PREVIOUS voucher. Put the code the customer actually submitted back
	// before anything can submit it for them.
	try { restoreSubmittedVoucher(); } catch (e) {}
	// A pause outranks a stale reLogin. reLogin is unscoped, never expires, and
	// is written by the coin-extend path right before document.logout.submit();
	// interrupt that hand-off and it survives, so every later boot takes the
	// fast path below and doLogin()s straight back in. Skipping the fast path
	// lets the login page show the pause instead of logging them back in.
	// The hold is the unscoped half of the pause marker: it is readable before
	// /data/site-id.txt answers, so a pause in effect is never overridden by a
	// reLogin flag left behind by an interrupted extend.
	if (getReLoginFlag() == '1' && !getPauseMarkerPending()) {
		removeReLoginFlag();
		// NO prefill here: the venue scope is still unknown, so a read now
		// lands in the "ERROR SITE ID" bucket and loadSiteId's correction
		// would skip a box that is no longer empty. goReLogin reads after.
		try { markAutoLoginTried(); } catch (e) {}
		try { setBootText("Renewing session…"); } catch (e) {}
		var reLoginFired = false;
		var goReLogin = function () {
			if (reLoginFired) { return; }
			reLoginFired = true;
			setTimeout(function () {
				adoptScopedVoucher(true);
				var code = $("#voucherInput").val() || voucher || getActiveVoucher();
				if (!code) { hideBoot(); return; }
				try { doLogin(); } catch (e) { newLogin(); }
			}, 500);
		};
		// ponytail: this path returns at the end of the block, so it never reaches
		// the 9s failsafe further down. loadSiteId() normally settles and calls
		// goReLogin itself, but a promise that never settles would strand the
		// customer behind the loader with no in-page backstop. The guard makes the
		// timer and the promise idempotent, so whichever fires first wins.
		setTimeout(goReLogin, 9000);
		try {
			var siteP = loadSiteId();
			if (siteP && siteP.always) { siteP.always(function () { try { window.__siteIdLoaded = true; } catch (e) {} goReLogin(); }); } else { window.__siteIdLoaded = true; goReLogin(); }
		} catch (e) { goReLogin(); }
		// Not awaited: this path must submit fast or the extend looks stuck.
		// Fire-and-forget so a FAILED renew still shows rates + net banner.
		try { loadRates(); } catch (e) {}
		return;
	}
	// Dropped the fast path above because a pause is in effect. Forget the
	// flag here or the next boot takes it again and lands on the status view.
	try { if (getReLoginFlag() == '1') { removeReLoginFlag(); } } catch (e) {}
	try { if (!window.__siteIdLoaded) { loadSiteId(); } } catch (e) {}
	try { adoptScopedVoucher(false); } catch (e) {}
	// Failsafe: never trap the customer behind the loader (dead vendo,
	var bootStateKnown = false;
	setTimeout(function () {
		if (bootStateKnown) { hideBoot(); return; }
		// boot.js already reported a hard failure or its own deadline?
		// Do not paper over it with a generic "still trying".
		try {
			var bt = document.getElementById("bootText");
			if (bt && /fail|too long|retry|error/i.test(bt.textContent || "")) { return; }
		} catch (e) {}
		setBootText("Loading… still trying, check your connection.");
		setTimeout(hideBoot, 11000);
	}, 9000);

	var bootT0 = (new Date()).getTime();
	timedStep("Detecting session", earlyDetectP || detectState(), true).done(function (state) {
		bootStateKnown = true;
		try { __diag.detectMs = Date.now() - __diag.t0; } catch (e) {}
		render(state);
		// The paused screen is gone: a logged-out client lands on the login page
		// and a logged-in one on the status page. PAUSE and a refresh both come
		// through the same login path, where resumeSession() shows the CONNECT
		// toast.
		try { startLiveSync(); } catch (eLS) {}
		var ratesPromise = timedStep("Loading Wi-Fi rates", loadRates(), true);
		var jobs = [ratesPromise];
		if (state == "login") {
			jobs.push(timedStep("Checking session", resumeSession(), true));
		} else if (state != "paused") {
			jobs.push(timedStep("Loading session", showValidity(), true));
			jobs.push(timedStep("Checking voucher", validateStatusVoucher(), true));
		}
		// Reveal when the rates have actually painted, not at render+120ms:
		// the loader used to fade out over a "Loading Wi-Fi rates…" placeholder
		// and the table then popped in underneath it. loadRates' promise
		// resolves after its terminal paint (table or error). The 3s grace
		// keeps a dead/slow ESP from holding the loader hostage -- without it
		// a hanging /getRates (6s timeout + retry) stranded the customer
		// behind the loader until the 9s failsafe.
		var revealed = false;
		function revealBoot() { if (revealed) { return; } revealed = true; hideBoot(); }
		try { if (ratesPromise && ratesPromise.always) { ratesPromise.always(revealBoot); } } catch (e) {}
		setTimeout(revealBoot, 3000);
		$.when.apply($, jobs).always(function () {
		});
	});
}

// Read live session facts out of the status page. Prefers data-* attributes
function parseStatusFacts(html) {
	var facts = { voucher: "", sessiontime: "" };
	try {
		var doc = new DOMParser().parseFromString(String(html), "text/html");
		// Shells carry the voucher as span text (never inline JS/attrs,
		try {
			var cvEl = doc.getElementById("curV");
			// .trim() on every source: an untrimmed voucher is persisted by
			// detectState and re-submitted by doLogin, so one stray space
			// round-trips forever and the router rejects it every time.
			if (cvEl && cvEl.textContent) { facts.voucher = String(cvEl.textContent).trim(); }
		} catch (e2) {}
		var root = doc.getElementById("loginBody") || doc.body;
		if (root) {
			if (!facts.voucher) {
				var cv = root.getAttribute("data-current-voucher");
				if (cv) { facts.voucher = String(cv).trim(); }
			}
			var st = root.getAttribute("data-session-time");
			if (st) { facts.sessiontime = st; }
			if (facts.voucher || facts.sessiontime) { return facts; }
		}
	} catch (e) {}
	try {
		var m = String(html).match(/<span id="curV"[^>]*>([^<]*)<\/span>/);
		if (m) { facts.voucher = String(m[1]).trim(); }
		var t = String(html).match(/(?:var|window\.)sessiontime\s*=\s*"([^"]*)"/);
		if (t) { facts.sessiontime = t[1]; }
	} catch (e) {}
	return facts;
}

function detectState() {
	var d = $.Deferred();
	try {
		var force = new URLSearchParams(location.search).get("state");
		var stateOverrideOk = false;
		try { stateOverrideOk = (getSessionValue("__allowStateOverride") == "1") || /[?&]dbg=1/.test(location.search || ""); } catch (e) {}
		if (stateOverrideOk && (force == "login" || force == "status" || force == "paused")) {
			d.resolve(force);
			return d.promise();
		}
	} catch (e) { }
	// Single retry: a slow router (>3s) used to misclassify logged-in
	probeStatus(0);
	function probeStatus(attempt) {
	$.ajax({ type: "GET", url: "/status", timeout: ROUTER_TIMEOUT }).done(function (data) {
		var html = String(data);
		if (html.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) {
			// Router says logged out. Read this phone's record: a pause marker
			// restores the paused screen for any browser. If the marker is gone
			// but a pause was pending, the validity scheduler ran out while
			// paused; the first visit gets the Expired toast once.
			probePauseState().done(function (res) {
				var m = res && res.marker;
				var nowMs = (new Date()).getTime();
				var mExpired = !!(m && m.validUntil && m.validUntil.getTime() <= nowMs);
				var pending = getPauseMarkerPending();
				// A login error means the router just refused RESUME. Show the
				// login view so resumeSession() can report the error; otherwise
				// the paused view returns silently and the button looks dead.
				var hasLoginErr = false;
				try {
					hasLoginErr = !!(String(typeof loginError !== "undefined" && loginError ? loginError : "").trim()
						|| String(typeof loginErrorOrig !== "undefined" && loginErrorOrig ? loginErrorOrig : "").trim());
				} catch (eLE) {}
				if (m && !mExpired && !hasLoginErr) {
					try { window.__pauseMarker = m; } catch (e) {}
					d.resolve("paused");
					return;
				}
				try { window.__pauseMarker = null; } catch (e) {}
				if (pending && (mExpired || (res && !res.record))) {
					try { window.__pauseExpired = true; } catch (e) {}
				}
				d.resolve("login");
			});
			return;
		} else {
			// Logged in, so a pause cannot be in effect (pausing ends the
			// router session). Clear the flag here or the next login page keeps
			// the CONNECT toast and skips its auto-login.
			try { removePausedFlag(); } catch (e) {}
			try {
				var facts = parseStatusFacts(html);
				if (facts.voucher && isMemberUser(facts.voucher)) {
					// A member session is not a voucher. The router reports the account
					// name where a code would be, and storing it as the active voucher
					// is what put a member username in the voucher box after logout.
					window.__memberName = String(facts.voucher);
					window.currentVoucher = "";
					voucher = "";
				} else if (facts.voucher) {
					window.__memberName = "";
					window.currentVoucher = facts.voucher;
					voucher = facts.voucher;
					setActiveVoucher( facts.voucher);
				}
				if (facts.sessiontime) { window.sessiontime = facts.sessiontime; }
			} catch (e) {}
			d.resolve("status");
		}
	}).fail(function () {
		if (attempt < 1) {
			probeStatus(attempt + 1);
			return;
		}
		d.resolve("login");
	});
	}
	return d.promise();
}

// Live awareness: while the portal is open, re-read the router state and
// reload when it changed. This keeps an old paused tab (or an old status tab)
// from staying stale after the same code is resumed, paused or logged out in
// another tab, browser or access point. Only the router and this phone's data
// file are read, so no code list is exposed.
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
				var mExpired = !!(m && m.validUntil && m.validUntil.getTime() <= nowMs);
				if (m && !mExpired) {
					try { window.__pauseMarker = m; } catch (e) {}
					cb("paused");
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
	var cur = STATE;
	if (!cur) { d.resolve(); return d.promise(); }
	// A login page is checked on wake/focus only, not on the timer.
	if (cur === "login" && !fromWake) { d.resolve(); return d.promise(); }
	if (cur === "login") {
		try {
			var ae = document.activeElement;
			if (ae && (ae.id === "voucherInput" || ae.id === "memberUsername" || ae.id === "memberPassword" || ae.id === "bankVoucherInput" || ae.id === "convertVoucherCode")) {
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
				if (next && next !== cur && !liveSyncBlocked() && STATE === cur) {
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
			if (!window.__liveSyncReloading) { scheduleLiveSync(4000); }
		});
	}, delay);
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
	scheduleLiveSync(4000);
}

// Router connectivity watch. Keep the portal locked until the router answers
// like this portal, so a cached page cannot act while the phone is on another
// Wi-Fi. Controls are disabled, made inert, and click/submit events are blocked
// in the capture phase for browsers that do not support inert.
var ROUTER_PROBE_MS = 5000;
var ROUTER_PROBE_RETRY_MS = 1200;
var ROUTER_CONTROL_SEL = "button, input, select, textarea";
var ROUTER_CLICKABLE_SEL = "a, [role=\"button\"]";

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
// Pause the observer around our own disabled changes so they are not mistaken
// for the portal re-enabling a button while offline.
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
			if (window.__routerOnline === true) { return; }
			var relock = false;
			for (var i = 0; i < muts.length; i++) {
				var m = muts[i];
				if (m.type === "attributes") {
					var el = m.target;
					if (!el || !el.matches || !el.matches(ROUTER_CONTROL_SEL)) { continue; }
					if (el.disabled) {
						// The portal disabled this one itself while offline.
						// Leave it disabled after reconnect.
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
	if (!routerIsBlocked()) { return; }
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
		// Reconnected: let live sync load the real state (or reload if needed).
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
		$.ajax({
			type: "GET",
			url: "/status?jf_conn=" + (new Date()).getTime(),
			timeout: ROUTER_TIMEOUT,
			cache: false,
			dataType: "text"
		}).done(function (data) {
			finish(routerResponseIsPortal(data));
		}).fail(function () { finish(false); });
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
				// Back/forward cache can restore an old screen without a request.
				window.__routerProbeFails = 2;
				setRouterReachable(false);
				routerProbeNow();
			}
		});
		window.addEventListener("online", function () { routerProbeNow(); });
		window.addEventListener("offline", function () {
			window.__routerProbeFails = 2;
			setRouterReachable(false);
		});
	} catch (e) {}
	// Locked until the first probe answers as the portal. The boot loader
	// covers this normally; this also covers a page restored from cache.
	setRouterReachable(false);
	window.__routerProbeFails = 0;
	routerProbeNow();
}

// The hero haze doubles as a state tell: gold on the live status view, red on
// the login view. The fade-in itself is armed once by hideBoot().
function paintStateHaze(state) {
	var b = document.body;
	if (!b) { return; }
	b.classList.remove("haze-gold", "haze-red");
	b.classList.add(state == "status" ? "haze-gold" : "haze-red");
	// Address-bar color follows the same state tell as the haze.
	try {
		var meta = document.querySelector('meta[name="theme-color"]');
		if (meta) { meta.setAttribute("content", state == "status" ? "#4cd137" : "#e74c3c"); }
	} catch (e) {}
}

function render(state) {
	setPortalState(state);
	try { paintStateHaze(state); } catch (e) {}
	// Record the code actually in use, not whatever the global happens to hold:
	// with macAsVoucherCode the global can still be the boot-time MAC prefill
	// even though the session is running on a stored voucher, and recording the
	// MAC would push a code the customer never used into their history.
			try {
		if (state == "status" && !window.__memberName) {
			var hv = getActiveVoucher() || voucher;
			if (hv) { pushVoucherHistory(hv); }
		} else if (state == "status" && window.__memberName) {
			// Successful member login: record it as a tagged member history
			// entry (never as a voucher code -- that is what used to put the
			// account name in the voucher box after logout). The password
			// parked at submit is consumed here and cleared; a re-render in
			// the same session keeps the already-saved one.
			var mpw = "";
			try { mpw = memberLoginPw(); } catch (e) {}
			pushMemberHistory(window.__memberName, mpw);
			try { sessionStorage.removeItem("__jfMemberPw"); } catch (e) {}
		}
	} catch (e) {}
	try { paintVoucherHistory(); } catch (e) {}
	// Login succeeded (status view): arm the next auto-login.
	// __resumePending is resume bookkeeping. A SUCCESSFUL resume lands on
	// the status branch and never reaches the resumeSession() cleanup, so
	// without this it survived the whole tab - and a stale __resumePending
	// is the precondition detectState() uses to decide "the router just
	// refused a resume".
	try { if (state == "status") { clearAutoLoginTried(); removeSessionValue("__resumePending"); removeSessionValue("__inuseTries"); clearSubmittedVoucher(); } } catch (e) {}
	if (state == "login") {
		return;
	}
	if (state == "paused") { paintPausedView(); return; }
	if (state == "status") {
		// A member session shows the account name; there is no code to copy.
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

// Paused view. Driven by the router marker, so it restores after days and in
// a fresh browser. Only the validity time is known before login; the router
// keeps the remaining usage time on the hotspot user until RESUME.
function paintPausedView() {
	var m = window.__pauseMarker || null;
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
	// Paused view mirrors the status card: the big boxes count the validity
	// time left until expiry. Up/Down and used time arrive after RESUME.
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
					if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); }); }
					else { done(false); }
				} catch (e) { done(false); }
			};
			if (pv) {
				pv.addEventListener("click", doCopy);
				pv.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar") { ev.preventDefault(); doCopy(); } });
			}
		} catch (e) {}
	}
	paintPausedTimeLeft();
	try { if (window.__pausedTimer) { clearInterval(window.__pausedTimer); } } catch (e) {}
	window.__pausedTimer = setInterval(paintPausedTimeLeft, 1000);
}
function paintPausedTimeLeft() {
	var m = window.__pauseMarker || null;
	var txt = "-";
	var secs = null;
	try {
		if (m && m.noExpiry) {
			txt = "No expiry";
		} else if (m && m.validUntil) {
			var diff = m.validUntil.getTime() - new Date().getTime();
			if (diff <= 0) {
				txt = "expired";
				try { $("#pausedExpiry").text(txt); } catch (e0) {}
				try { $("#pausedTime").html(boxesDhms(0)); } catch (e1) {}
				setTimeout(function () { try { window.location.reload(); } catch (e) {} }, 200);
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
	// All four boxes, always. Dropping the leading zero units was a fix for a
	// narrow-screen overflow that the .tbox sizing below now handles on its
	// own, and it cost more than it bought: the row jumped from 4 boxes to 2
	// the moment a session dropped under an hour, so the numbers the customer
	// was reading moved sideways mid-countdown.
	var out = [];
	for (var i = 0; i < units.length; i++) { out.push(tbox(units[i][0], units[i][1], units[i][2])); }
	return out.join(sep);
}

// Segmented update: rewriting all four boxes every tick killed every CSS
// transition and snapped. Update only changed numbers and nudge them.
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

var __fitCache = {};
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

// Logout-pending stamp survives reload and expires on its own; a plain "1" would strand the next login.
var LOGOUT_PENDING_MAX = 120;
function logoutPendingFresh() {
	try {
		var v = parseInt(getSessionValue("__logoutPending"), 10);
		if (isFinite(v) && v > 0) {
			var age = Math.floor(Date.now() / 1000) - v;
			if (age >= 0 && age <= LOGOUT_PENDING_MAX) { return true; }
		}
		// Anything older, unreadable, or stamped in the future (clock moved
		// back) is not a live expiry: drop it so it cannot strand a later
		// login on this phone.
		removeSessionValue("__logoutPending");
	} catch (e) { }
	return false;
}
function armLogoutNow() {
	try { setSessionValue("__logoutPending", String(Math.floor(Date.now() / 1000))); } catch (e) { }
	try { if (window.__refreshTimer) { clearInterval(window.__refreshTimer); window.__refreshTimer = null; } } catch (e) {}
	try { if (window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; } } catch (e) {}
	try { if (window.__logoutTimer) { clearTimeout(window.__logoutTimer); } } catch (e) {}
	window.__logoutTimer = setTimeout(function () { try { if (document.logout && document.logout.submit) { document.logout.submit(); } } catch (e) {} }, 6000);
}

function startCountdown() {
	// Reached after a reload that landed inside the post-expiry window: the
	// router may well report 0 or "unlimited" now, and both of those mean
	// "no countdown to run". The pending flag is the only thing that still
	// knows the time is up, so check it before anything is painted.
	if (logoutPendingFresh()) {
		try { paintCountdownBoxes("#remainTime", 0); } catch (e) { }
		armLogoutNow();
		return;
	}
	if ($("#remainTime").length == 0 || window.sessiontime == null) { return; }
	// A re-render (coin cancel, slot close, failed pause) re-enters here.
	// window.sessiontime is written once per page load, so restarting from it
	// rewound the clock to the FULL session and re-armed both warnings. Once
	// a countdown is live, window.__remainSecs is the truth.
	var live = (typeof window.__remainSecs === "number" && isFinite(window.__remainSecs)) ? window.__remainSecs : null;
	var time = (live != null) ? live : window.sessiontime;
	if (time == "0" || time == "") {
		$("#remainTime").html("Unlimited");
		return;
	}
	time = parseInt(time, 10);
	if (!isFinite(time) || time <= 0) {
		// sessiontime of 0 on this firmware means unlimited, never "expired".
		// A real expiry ticks the clock down to 0 and the interval below fires.
		window.__remainSecs = null;
		$("#remainTime").html("Unlimited");
		return;
	}
	window.__remainSecs = time;
	// The original session length, kept across re-renders so the 5m/1m
	// warnings still arm at the right thresholds after a mid-session restart.
	var total = (typeof window.__sessionTotal === "number" && isFinite(window.__sessionTotal)) ? window.__sessionTotal : time;
	window.__sessionTotal = total;
	// Warnings are sticky for the page: once shown they must not re-fire
	// because the view was re-rendered.
	var warned5 = !!window.__warned5, warned1 = !!window.__warned1;
	paintCountdownBoxes("#remainTime", time);
	paintRemainA11y(time);
	paintCountdownUrgency(time);
	fitCountdown("#remainTime");
	if (window.remainingTimer != null) { clearInterval(window.remainingTimer); }
	window.remainingTimer = setInterval(function () {
		time--;
		window.__remainSecs = time;
		paintCountdownBoxes("#remainTime", time);
		paintRemainA11y(time);
		paintCountdownUrgency(time);
		fitCountdown("#remainTime");
		if (!warned5 && total > 300 && time <= 300) {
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

// In-place session refresh (status.html refresh timer). Re-reads /status and
// corrects the local countdown without a page reload. Reloads only when the
// router reports logged out: the login view cannot be painted from here.
window.__softSessionRefresh = function () {
	$.ajax({ type: "GET", url: "/status", timeout: ROUTER_TIMEOUT, cache: false, dataType: "text" })
		.done(function (data) {
			var html = String(data == null ? "" : data);
			if (html.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) {
				// Session over, land on the login view. login.html has no
				// refresh timer, so this cannot loop.
				location.reload();
				return;
			}
			try {
				var facts = parseStatusFacts(html);
				if (facts.sessiontime != null && String(facts.sessiontime) !== "") {
					window.sessiontime = String(facts.sessiontime);
					var secs = parseInt(window.sessiontime, 10);
					if (isFinite(secs)) {
						// Router sessiontime 0 = unlimited, same rule as
						// startCountdown, never paint it as exhausted.
						window.__remainSecs = (secs === 0) ? null : secs;
						if (secs === 0) {
							$("#remainTime").html("Unlimited");
						} else if (typeof STATE !== 'undefined' && STATE === "status" && $("#remainTime").length) {
							paintCountdownBoxes("#remainTime", secs);
							paintRemainA11y(secs);
							paintCountdownUrgency(secs);
							fitCountdown("#remainTime");
						}
						// Keep the expiry label on the same authoritative clock
						// instead of the value computed at page load.
						try { if (typeof STATE !== 'undefined' && STATE === "status") { showValidity(); } } catch (e) {}
					}
				}
			} catch (e) {}
		})
		.fail(function () { /* stay; next tick retries */ });
};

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
			// ponytail: this was the one unguarded .on() in the file, no .off(), no
			// namespace, and the append loop above had no clear, so a second
			// applyFlags() would duplicate every <option> and run this handler
			// twice per change. Clear first, namespace the binding.
			$("#vendoSelected").empty();
			for (var k = 0; k < multiVendoAddresses.length; k++) {
				$("#vendoSelected").append($('<option>', {
					value: multiVendoAddresses[k].vendoIp,
					text: multiVendoAddresses[k].vendoName
				}));
			}
			// Venue-scoped, like every other saved value, with the old bare
			// key as the pre-scope fallback. A truthy test, not "!= null":
			// a cookie written with an empty value reads back as "" and
			// would blank vendorIpAddress into http:///topUp.
			var selectedVendo = getStorageValue(scopedKey('selectedVendo'));
			if (!selectedVendo) { selectedVendo = getStorageValue('selectedVendo'); }
			if (selectedVendo) {
				// A localStorage write must never redirect portal traffic to an
				// arbitrary host, only honor a plausible address, and only one
				// the admin actually configured when the list is known.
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
			// Manual multi-vendo: isMultiVendo is the single switch,
			// picker always shows here (auto modes resolve silently).
			$("#vendoSelectDiv").attr("style", "display: block");
		}
		if (multiVendoOption == 1 || multiVendoOption == 2) {
			if (!vendoAutoResolved) {
				// Auto-match failed: fall back to the dropdown so the
				// customer can still pick the right vendo instead of
				// silently hitting the wrong box and getting no rates.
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

	// Brand HTML is sanitized to <em> only; the status voucher code itself is the copy target.
	if (window.__statusCopyBound !== true) {
		window.__statusCopyBound = true;
		try {
			var sv = document.getElementById("statusVoucher");
			if (sv) {
				sv.addEventListener("click", copyVoucherFromStatus);
				sv.addEventListener("keydown", function (ev) {
					if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar") { ev.preventDefault(); copyVoucherFromStatus(); }
				});
			}
		} catch (e) {}
	}

	function copyVoucherFromStatus() {
		var code = "";
		try { code = String($("#statusVoucher").text() || "").trim(); } catch (e) {}
		// FREE TRIAL is a label, not a code, and a member session shows an
		// account name where the code would be -- neither is copyable.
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
		// Captive portals can land on http, where the async clipboard API is
		// unavailable. execCommand is the only thing left and it still works.
		try {
			var ta = document.createElement("textarea");
			ta.value = code;
			ta.setAttribute("readonly", "");
			ta.style.position = "fixed";
			ta.style.opacity = "0";
			document.body.appendChild(ta);
			ta.select();
			ta.setSelectionRange(0, code.length);
			ok(document.execCommand("copy"));
			document.body.removeChild(ta);
		} catch (e) { ok(false); }
	}

	function brandForVendo() {
		try {
			// isMultiVendo is the single switch, same as for the vendo picker.
			// With it off, multiVendoAddresses is a leftover list and a stale
			// brandHeaderHtml on one of its entries must not win over the global.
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
			// ponytail: the whitelist only limits TAGS. textContent hands back
			// the entity-DECODED text, so re-emitting it raw turned
			// "&lt;img src=x onerror=...&gt;" back into live markup inside
			// .html() - script running at the router origin, where the voucher
			// codes live. Escape every piece of text on the way out; the <em>
			// wrapper is the only markup that survives.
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
		// Pre-fill the MAC as the voucher. Skipped when the box already
		// holds something, so a returning customer keeps the code that
		// actually has time on it.
		//
		// This runs before the site id (and therefore the venue bucket) is
		// known, so the prefill MUST be declared as ours -- __macPrefill,
		// __adoptedPre and __prefillVoucher together -- or adoptScopedVoucher()
		// treats the MAC as something the customer typed and refuses to replace
		// it with the stored voucher once the scope arrives. That bug made
		// auto-login submit the MAC on every reload.
		//
		// Real typing is tracked separately: a code the customer typed is
		// theirs, and neither the prefill nor auto-login may replace it.
		// The listener is bound in portal.html (before boot waits on
		// settings.json), so this only covers a re-render of the box.
		try {			if (typeof macAsVoucherCode !== "undefined" && macAsVoucherCode && !$("#voucherInput").val() && !getActiveVoucher()) {
				voucher = macNoColon();
				prefillVoucherBox(voucher);
				window.__macPrefill = voucher;
				window.__adoptedPre = voucher;
			}
		} catch (e) {}
		try { $("#trialBtn").off("click.trial").on("click.trial", function () { if (window.trialAllowed && window.trialUrl) { try { window.location.href = window.trialUrl; } catch (e) {} } else { try { $.toast({ title: "Trial unavailable", content: "Free trial is not enabled on this router", type: "error", delay: 5000 }); } catch (e) {} } return false; }); } catch (e) {}
		// Footer. The year was a literal in the HTML that went stale every
		// January. portalVer is a build number - meaningless to a customer, so
		// it needs ?dbg=1, the flag detectState() honours for ?state=. siteTag
		// deliberately stays visible: a blank site id IS the broken-build
		// symptom, and it has to be readable at a glance with no query param.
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
		// venueScopeSuffix() answers "ERROR SITE ID" when the router never
		// published /data/site-id.txt. Printing that in the footer of every
		// page tells the customer nothing and reads as a broken build; an
		// operator who does publish a site id still sees it.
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
		// An unexpanded router variable is not an interface name.
		if (!s || s.indexOf("$(") !== -1) { el.text("").hide(); return; }
		el.text(s).show();
	} catch (e) {}
}

// Glyphs for the footer link, keyed by the footerSocialIcon setting so the
// same pill can point at a Facebook page or any other site without touching
// portal.html. Unknown keys fall back to the globe: a wrong-but-plausible
// brand icon reads worse than a neutral one.
var SOCIAL_ICONS = {
	facebook: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M22.675 0h-21.35C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.293H9.692v-3.62h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24h-1.918c-1.5 0-1.793.713-1.793 1.763v2.313h3.584l-.467 3.62h-3.117V24h6.112c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z"/></svg>',
	globe: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
};

// The portal's one outbound link. Hidden until settings.json supplies a URL,
// so the markup ships without a hardcoded destination and an unconfigured
// router renders nothing rather than a link that goes nowhere.
function renderFooterSocial() {
	try {
		var el = $("#footerSocial");
		if (!el || el.length === 0) { return; }
		var url = "";
		try { if (typeof footerSocialUrl !== "undefined" && footerSocialUrl) { url = String(footerSocialUrl).replace(/^\s+|\s+$/g, ""); } } catch (e) {}
		// http(s) only, and no whitespace. settings.json is operator-editable
		// and a typo there would otherwise let a javascript: URL through into
		// an anchor customers tap.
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

// Focused blocks. One action on screen at a time, no modals.

function toggleBlock(id) {
	var el = document.getElementById(id);
	if (!el) { return; }
	var hidden = el.style.display == "none";
	el.style.display = hidden ? "block" : "none";
	var head = document.getElementById(id + "Head");
	if (head) {
		try { head.setAttribute("aria-expanded", hidden ? "true" : "false"); } catch (e) {}
		// The member chevron turns with CSS off aria-expanded (core.css), so
		// leave its nodes alone; other heads keep the old glyph swap.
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

// Coin-loss warning stays on the page: browser unload dialogs cannot carry our wording.
function paintConvertBank() {
	var box = document.getElementById('convertBank');
	if (!box) { return; }
	if (histBlocked()) { box.textContent = "Voucher bank is unavailable on this network."; return; }
	var b = getVoucherBank();
	if (!b.length) { box.textContent = "No banked codes."; return; }
	box.innerHTML = "";
	b.forEach(function (e) {
		box.appendChild(bankCodeRow(e, function () {
			try { $("#convertVoucherCode").val(e.v); } catch (err) {}
			window.__convertBankVc = e.v;
			try { convertVoucherAction(); } catch (err) {}
		}));
	});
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
		else { try { paintConvertBank(); } catch (e) {} try { body.getElementsByTagName("input")[0].focus(); } catch (e) {} }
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
		else if (window.__useVoucherBusy) { txt = "Confirming your purchase\u2026"; }
		// No idle/coins text on purpose: the customer already sees the amount
		// on the progress bar and the DONE button lights up when it is live.
	} catch (e) { txt = ""; }
	try { el.textContent = txt; el.style.display = txt ? "" : "none"; } catch (e) {}
}

// The boxed "₱N inserted. Leaving this page now loses it." hint
// (#coinLiveNote) was removed from the coin modal. The unload guard still
// protects a live insert; this stays as a no-op so the existing callers do
// not need churn.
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
	// Pull-to-refresh is a browser gesture: beforeunload cannot be relied on
	// to stop it, so the coin window suppresses it outright. Everywhere else
	// swipe-down refresh stays available.
	document.body.classList.add("coin-live");
}

// One label for both flows: the button finishes the insert, it does not
// "claim" anything. The coin panel already shows time + code amounts.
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

function cancelCoin() {
	// Coins in the slot? Show the inline forfeit bar, window.confirm is
	// suppressed in CNA sheets, which used to strand paid credit (a stray
	if (totalCoinReceived > 0) {
		try {
			$("#forfeitText").text(currencySym + totalCoinReceived + " inserted. Cancelling forfeits it.");
			$("#forfeitBar").show();
			try { $("#forfeitYes").focus(); } catch (e) {}
			$("#forfeitYes").off("click").on("click", function () { try { $("#forfeitBar").hide(); } catch (e) {} cancelCoinForfeit(); });
			$("#forfeitNo").off("click").on("click", function () {
				try { $("#forfeitBar").hide(); } catch (e) {}
			});
		} catch (e) { cancelCoinForfeit(); }
		return;
	}
	cancelCoinForfeit();
}
function cancelCoinForfeit() {
	var forfeited = totalCoinReceived;
	checkCoinFailStreak = 0;
	topUpGen++;
	clearInterval(timer);
	timer = null;
	insertingCoin = false;
	window.__coinInsertLive = false;
	paintCoinLiveNote();
	window.__useVoucherBusy = false;
	coinToastKey = null;
	sfxStopLoop();
	if (currentTopUpXhr) { try { currentTopUpXhr.abort(); } catch(e){} currentTopUpXhr = null; }
	if (currentCheckCoinXhr) { try { currentCheckCoinXhr.abort(); } catch(e){} currentCheckCoinXhr = null; }
	if (currentUseVoucherXhr) { try { currentUseVoucherXhr.abort(); } catch(e){} currentUseVoucherXhr = null; }
	$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
	if (forfeited > 0) {
		$.toast({ title: 'Cancelled', content: 'Coin insertion cancelled. ' + currencySym + forfeited + ' forfeited', type: 'info', delay: 3000 });
	} else {
		$.toast({ title: 'Cancelled', content: 'Coin insertion cancelled', type: 'info', delay: 3000 });
	}
	try { sfxPlayFile("error", snd("assets/sounds/error.mp3"), false, null); } catch (e) { }
	// Always release the ESP slot, including after a forfeit, so the next
	var cancelVc = voucher;
	try { if (window.__cancelVoucher) { cancelVc = window.__cancelVoucher; } } catch (e) {}
	// Re-enable anything the insert paths left disabled, then skip the
	// router call entirely when there is no code to cancel.
	try { $("#saveVoucherButton").attr('disabled', false); } catch (e) {}
	// ponytail: do NOT set the label here. .html() replaces every child,
	// so touching it wiped the <svg class="bico"> and left bare "Cancel".
	// The label is static markup and never changes; only the state does.
	try { $("#cncl").attr('disabled', false); } catch (e) {}
	if (!cancelVc) {
		totalCoinReceived = 0;
		try {
			if (window.__stashedVoucher) {
				if (!voucher) { voucher = window.__stashedVoucher; }
				window.__stashedVoucher = null;
				if (!$("#voucherInput").val()) { $("#voucherInput").val(voucher); }
			}
		} catch (e) {}
		try { restoreCoinChrome(); } catch (e) {}
		render(STATE);
		return;
	}
	$.ajax({
		type: "POST",
		url: vendoUrl("/cancelTopUp"),
		timeout: VENDO_TIMEOUT,
		data: { voucher: cancelVc, mac: mac },
		success: function () { $("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){} },
		error: function () { $("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){} }
	});
	totalCoinReceived = 0;
	// Put the stashed code back. topUp blanked it for a fresh purchase and
	// only restored it on success or retry-exhausted, so cancelling left
	// the box empty and the status view showing a blank voucher until the
	// next reload.
	try {
		if (window.__stashedVoucher) {
			voucher = window.__stashedVoucher;
			window.__stashedVoucher = null;
			if (!$("#voucherInput").val()) { $("#voucherInput").val(voucher); }
		}
	} catch (e) {}
	render(STATE);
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

// Rates (table, cache, load) live in rates.js (loaded before this file).

// escHtml()/rateDisplay() live in pure.js.

// Session resume. Login page.

function resumeSession() {
	var d = $.Deferred();
	if (typeof STATE !== 'undefined' && STATE != "login") { d.resolve(); return d.promise(); }
	// Search $(error) and $(error-orig) together: errors.txt may be translated, $(error-orig) is locale-stable.
	var eh = String(loginError == null ? "" : loginError).toLowerCase();
	try {
		var eo = String(typeof loginErrorOrig !== "undefined" && loginErrorOrig != null ? loginErrorOrig : "").toLowerCase();
		if (eo && eo !== eh) { eh = eh ? (eh + " || " + eo) : eo; }
	} catch (e3) { }
	// Match against a second copy with "+" turned back into spaces. The router
	// hands this text over form-encoded, so a real message arrives as
	// "no+more+sessions+are+allowed+for+user+762df90eb213" and every phrase
	// below misses it. login.html fixes this at the source too, but the matcher
	// must not depend on which shell delivered the text. Display keeps the raw
	// form on purpose: "the Wi-Fi said: ..." is a diagnostic, and seeing the
	// exact bytes the router sent is more useful than a prettified string.
	var em = eh.replace(/\+/g, " ");
	// Guard on the combined text, not on $(error) alone: a router that leaves
	// $(error) empty but fills $(error-orig) would otherwise skip this whole
	// block and fail silently with no toast at all.
	if (eh != "") {
		// A failed CONNECT arrives here with the flag still set. Keep it, or a
		// customer who is merely online on another device comes back to an
		// auto-login on the next refresh instead of the CONNECT toast.
		var resumePending = false;
		try { resumePending = (getSessionValue("__resumePending") == "1"); } catch (e) {}
		if (!resumePending) { removePausedFlag(); }
		try { removeSessionValue("__resumePending"); } catch (e) {}
		try { markAutoLoginTried(); } catch (e) {}
		// Keys and phrasings taken from RouterOS's errors.txt: user-session-limit,
		// auth-in-progress, license-session-limit, shared-users. Match the wording
		// rather than trusting one phrase, since operators edit this file freely.
		//
		// Also matched on bare tokens, not just whole phrases. With User Manager in
		// front of the hotspot the reply comes from radius-reply, whose text is
		// whatever the operator typed into their admin panel -- so the real string
		// in the field is things like "already in use" or "currently active", which
		// no exact phrase above covers. That is what let a live code fall through to
		// the invalid-voucher branch. These tokens are deliberately specific enough
		// that no genuine invalid-credential or spent-code message contains them.
		var inUse = (em.indexOf("no more sessions") !== -1
			|| em.indexOf("user-session-limit") !== -1
			|| em.indexOf("session limit") !== -1
			|| em.indexOf("shared users") !== -1
			|| em.indexOf("shared-users") !== -1
			|| em.indexOf("simultaneous") !== -1
			|| em.indexOf("already authorizing") !== -1
			|| em.indexOf("auth-in-progress") !== -1
			|| em.indexOf("already active") !== -1
			|| em.indexOf("already logged in") !== -1
			|| em.indexOf("already online") !== -1
			|| em.indexOf("already logged") !== -1
			|| em.indexOf("already") !== -1
			|| em.indexOf("in use") !== -1
			|| em.indexOf("in-use") !== -1
			|| em.indexOf("currently active") !== -1
			|| em.indexOf("is active") !== -1
			|| em.indexOf("on another device") !== -1
			|| em.indexOf("user limit") !== -1
			|| em.indexOf("login limit") !== -1
			|| em.indexOf("device limit") !== -1);
		if (inUse) {
			// Code valid but online elsewhere (shared-users=1), keep it.
			// Instead of leaving the customer to watch and tap CONNECT again,
			// retry quietly a few times: each attempt is a login submit, and
			// the attempt that lands after the other device pauses/drops
			// succeeds. Bounded (5 retries, 10s apart, per tab session) and
			// stopped the moment the customer takes a field or starts a coin
			// insert (autoLoginAllowed). Member sessions never auto-retry
			// here -- doLogin() would submit the voucher box, not the account.
			try { $('#voucherInput').val(voucher); } catch (e) {}
			var inuseTries = 0;
			var inuseMember = false;
			try { inuseTries = parseInt(getSessionValue("__inuseTries") || "0", 10); } catch (e) {}
			if (!isFinite(inuseTries) || inuseTries < 0) { inuseTries = 0; }
			try { inuseMember = !!memberLoginName(); } catch (e) {}
			var willRetry = !inuseMember && !!voucher && inuseTries < 5;
			try { setSessionValue("__inuseTries", String(inuseTries + 1)); } catch (e) {}
			$.toast({ title: 'In use', content: willRetry ? "This code is online on another device. We'll keep trying automatically for a minute — or tap CONNECT to try now" : "This code is online on another device. Pause it there or wait a moment, then tap CONNECT to retry", type: 'warning', delay: 8000 });
			if (willRetry) {
				setTimeout(function () {
					try {
						if (typeof autoLoginAllowed === "function" && !autoLoginAllowed()) { return; }
						try { clearAutoLoginTried(); } catch (e) {}
						doLogin();
					} catch (e) {}
				}, 10000);
			}
		} else if (em.indexOf("uptime limit") !== -1 || em.indexOf("uptime-limit") !== -1 || em.indexOf("traffic limit") !== -1 || em.indexOf("traffic-limit") !== -1 || em.indexOf("time has all been used") !== -1 || em.indexOf("traffic has all been used") !== -1) {
			// UpTime and Traffic are the same verdict for the customer: the code is
			// spent, retrying will never help. Traffic was unmapped before and fell
			// to the invalid-voucher branch, which is a lie and wiped the voucher.
			var spentVoucher = voucher;
			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}
			// The box keeps the code that was just submitted. The page is about
			// to reload anyway, and an empty field makes the customer retype a
			// code they still have in their hand.
			$.toast({ title: 'Expired', content: (spentVoucher ? ("Your " + spentVoucher + " time has all been used") : "This code has used up all its time"), type: 'error', delay: 5000 });
		} else if (em.indexOf("invalid username or password") !== -1 || em.indexOf("invalid-username") !== -1 || em.indexOf("wrong password") !== -1) {
			// A failed MEMBER login lands here too, with the account name parked
			// by doLoginMember(). That is not a bad voucher: do not wipe the
			// stored code, do not blame a code, and put the account name back
			// in the (re-opened) member form so it can be retried.
			var memberAttempt = "";
			try { memberAttempt = memberLoginName(); } catch (eMA) {}
			if (memberAttempt) {
				$.toast({ title: 'Login failed', content: "Invalid username or password. Please check your account details and try again", type: 'error', delay: 6000 });
				try {
					var mb = document.getElementById("memberSectionBody");
					if (mb) { mb.style.display = "block"; }
					var mhead = document.getElementById("memberSectionBodyHead");
					if (mhead) { mhead.setAttribute("aria-expanded", "true"); }
					var mu = document.getElementById("memberUsername");
					if (mu) { mu.value = memberAttempt; }
					var mpw = document.getElementById("memberPassword");
					if (mpw && mpw.focus) { mpw.focus(); }
				} catch (eMR) {}
				// Failed login: nothing is recorded in history, and the parked
				// password must not linger in the tab (a retry re-parks it).
				try { sessionStorage.removeItem("__jfMemberPw"); } catch (eMR2) {}
				d.resolve();
				return d.promise();
			}
			// No automatic retry/resubmit here: a wrong code gets exactly one
			// page reload (the router's error response) and then the invalid
			// toast below. The old minted-code retry showed a "Checking your
			// code" toast and submitted a second time, so every wrong code
			// visibly reloaded twice. (Freshly bought codes are covered by
			// the purchase flow's own delay before auto-login, not a retry.)
			// invalid-username is RouterOS's own "this username/password pair is
			// wrong", so this is the one branch that may call the code invalid and
			// drop it. Everywhere else an unrecognised string is treated as "we do
			// not know", never as proof the customer wasted their money.
			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}
			// Left in the box on purpose: the customer can fix a typo instead of
			// retyping the whole code from the voucher.
			$.toast({ title: 'Invalid voucher', content: "That code is not valid, please check it and try again", type: 'error', delay: 6000 });
		} else if (em.indexOf("this mac address is not yours") !== -1 || em.indexOf("not allowed to log in from this mac") !== -1) {
			// wrong-mac-username / invalid-mac. The code itself is fine but is
			// pinned to another device, so it can never work here: clearing it and
			// saying so beats leaving a code in the box that always fails.
			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}
			// Kept in the box like the other rejections: the customer sees which
			// code was refused.
			$.toast({ title: 'Wrong device', content: "This code is tied to another device and cannot be used here", type: 'error', delay: 6000 });
		} else if ((function () {
			// Router-side or infrastructure failure. NOT proof the code is bad, so
			// keep the voucher and let the next tap succeed. Matched on the display
			// text, never on the errors.txt key: the key does not appear in the
			// message (config-error reads "configuration error", auth-in-progress
			// reads "already authorizing, retry later"), which is exactly why half
			// of these used to fall through and wipe a perfectly good code.
			var S = ["internal error", "configuration error", "not logged in",
				"no more free addresses", "shutting down", "challenge response",
				"radius", "did not respond", "not allowed", "invalid parameters"];
			for (var i = 0; i < S.length; i++) { if (em.indexOf(S[i]) !== -1) { return true; } }
			return false;
		})()) {
			$.toast({ title: 'Cannot connect', content: "The Wi-Fi could not check your code just now. Please tap CONNECT again in a moment", type: 'warning', delay: 6000 });
		} else {
			// Nothing matched. The router said something this portal has never seen,
			// so the honest verdict is "unknown", not "your code is fake". The old
			// branch claimed invalid and deleted the customer's voucher, which is how
			// a live code ended up being called wrong in the field. Keep the code,
			// let them retry, and echo the raw text so the operator can see exactly
			// what the router said instead of guessing at it again. Safe to show:
			// it embeds $(username), which is the code the customer just typed.
			try {
				var raw = eh.split(" || ")[0];
				if (raw.length > 90) { raw = raw.substring(0, 90) + "..."; }
			} catch (e) { var raw = ""; }
			$.toast({ title: 'Cannot connect', content: "The Wi-Fi said: " + (raw || "unknown error") + ". Please tap CONNECT again", type: 'warning', delay: 9000 });
		}
		d.resolve();
		return d.promise();
	}
	// First visit after a pause ran out at the original valid-until time. The
	// scheduler deleted the router record and with it the pause marker; the
	// local pause flag is the only witness. Show the Expired toast once and
	// clear the flag, so later reloads are a plain login page.
	try {
		if (window.__pauseExpired) {
			window.__pauseExpired = false;
			var dead = "";
			try { dead = String(getSessionValue("__jfPauseCode") || ""); } catch (e) {}
			if (!dead) { try { dead = getActiveVoucher() || voucher || ""; } catch (e) {} }
			removePausedFlag();
			try { removeActiveVoucher(); } catch (e) {}
			voucher = "";
			if (dead) { try { prefillVoucherBox(dead); } catch (e) {} }
			try { $.toast({ title: 'Expired', content: (dead ? ("Your " + dead + " time has all been used") : "This code has used up all its time"), type: 'error', delay: 5000 }); } catch (e) {}
			d.resolve();
			return d.promise();
		}
	} catch (e) {}
	// One-shot per tab: a reload after a failed submit lands back here
	try {
		if (autoLoginTried()) {
			d.resolve();
			return d.promise();
		}
	} catch (e) {}
	// Fallback when a pause marker could not be written but the normal session
	// record is still there: keep the page from auto-connecting the session the
	// customer deliberately stopped, and put the code back in the box.
	var pauseHeld = false;
	try { pauseHeld = (getSessionValue("__jfPauseHold") == "1"); } catch (e) {}
	if (getPausedFlag() == "1" || pauseHeld) {
		var pv = "";
		try { pv = String(getSessionValue("__jfPauseCode") || ""); } catch (e) {}
		if (!pv) { try { pv = getActiveVoucher() || ""; } catch (e) {} }
		if (pv) {
			voucher = pv;
			try { prefillVoucherBox(pv); } catch (e) {}
		}
		d.resolve();
		return d.promise();
	}
	if ($("#voucherInput").length > 0) {
		$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT })
		.done(function (data) {
			// Split on the LAST "#", member names may contain "#",
			var str = String(data);
			// A pause marker that landed after the boot probe (or in preview):
			// switch to the paused screen instead of ever auto-logging in.
			var latePause = parsePauseMarker(str);
			if (latePause) {
				try {
					window.__pauseMarker = latePause;
					render("paused");
				} catch (e) {}
				d.resolve();
				return;
			}
			// A missing /data/<mac>.txt is not a 404 on the hotspot: it serves
			// the login page instead, so "the record" can be a whole HTML
			// document. That is not a spent code, and deleting the code this
			// phone stores over it is how the portal emptied its own box.
			if (str.length > 300 || str.indexOf("<") >= 0) {
				d.resolve();
				return;
			}
			var hash = str.lastIndexOf("#");
			var fileVoucher = (hash < 0 ? str : str.slice(0, hash)).trim();
			var validUntil = hash < 0 ? null : parseValidity(str.slice(hash + 1));
			// A member login writes "<account>#none". It is not a voucher, and
			// it must not take the customer's own code out of storage.
			if (isMemberUser(fileVoucher)) {
				d.resolve();
				return;
			}
				// Stale session file (empty, dateless, or expired voucher):
				if (fileVoucher == "" || validUntil == null || validUntil.getTime() < new Date().getTime()) {
					removeActiveVoucher();
					d.resolve();
					return;
				}
			// A code the customer typed outranks the file's voucher. The file
			// records whoever logged in last, so writing it back into the box
			// erased the new code and the queued auto-connect submitted the old
			// one instead. A live coin insert counts as the customer's code:
			// the box holds the code they just bought.
			// A member's own session file is not a voucher, so it must never come
			// back into the voucher box (or trigger an auto-login with it).
			if (!window.__voucherTouched && !(typeof insertingCoin !== 'undefined' && insertingCoin) && !isMemberUser(fileVoucher)) {
				voucher = fileVoucher;
				prefillVoucherBox(voucher);
			}
				try { markAutoLoginTried(); } catch (e) {}
				// The customer may have taken the voucher box OR the member
				// form while this fetch was in flight. autoLoginAllowed()
				// covers both, so never queue over their input.
				if (autoLoginAllowed()) { queueAutoLogin(function () { $("#connectBtn").click(); }); }
			})
			.always(function () { d.resolve(); });
	} else {
		d.resolve();
	}
	return d.promise();
}

// Validity. Status and logout pages.

// parseValidity()/parsedDate() live in pure.js (loaded before this file).

function renderExpiration(html) {
	// The expiry line is written twice: a dash (or nothing) on the first paint,
	// then the real value once the session file -- or /status as a fallback --
	// answers. Fade the dash into text instead of replacing it in one frame.
	// Only a blank/dash line animates: a soft refresh that merely re-states the
	// same time must not re-fade it every refresh-timeout. Display only.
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
	// A voucher is sold in days, not years, so an expiry more than a year out
	// cannot be a real session: the router's clock is what the expiry is built
	// from, and a router booted before NTP has a bogus date -- or this phone's
	// date was reset. Say so instead of counting down to a date that cannot be
	// trusted.
	if (diff > 366 * 86400000) { return "clock looks wrong"; }
	var mins = Math.floor(diff / 60000);
	if (mins < 1) { return "less than a minute left"; }
	if (mins < 90) { return mins + (mins == 1 ? " min left" : " mins left"); }
	var hours = Math.floor(mins / 60);
	if (hours < 48) { return hours + (hours == 1 ? " hour left" : " hours left"); }
	var days = Math.floor(hours / 24);
	return days + (days == 1 ? " day left" : " days left");
}

// Status-boot stale check: the per-MAC session file should name the same
// voucher the router reports. Mismatch = stale neighbour code, drop its
function validateStatusVoucher() {
	var d = $.Deferred();
	// Paused: the file voucher's remain/validity are what RESUME needs. This
	// check would wipe them whenever the file names a different code.
	if (getPausedFlag() == "1") { d.resolve(); return d.promise(); }
	$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT })
	.done(function (data) {
		try {
			var str = String(data);
			// Missing file = the hotspot serves its login page (see
			// resumeSession): that is not a record, so there is nothing to
			// clean up and nothing to wipe.
			if (str.length > 300 || str.indexOf("<") >= 0) { d.resolve(); return; }
			var hash = str.lastIndexOf("#");
			var fv = (hash < 0 ? str : str.slice(0, hash)).trim();
			if (fv && fv !== voucher) {
				removeVouchValue(fv, "remain");
				removeVouchValue(fv, "tempValidity");
				removeVouchValue(fv, "validity");
			}
		} catch (e) {}
		d.resolve();
	})
	.fail(function () { d.resolve(); });
	return d.promise();
}

function showValidity() {
	var d = $.Deferred();
	$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT })
		.done(function (data) {
			// Body is "$user#$validity". The old 50-char cap threw away the
			// real expiry for any member name of 30+ chars (52 total) and the
			// two sibling parsers had no cap at all. 300 still catches a router
			// error page while never touching a real session file.
			if (String(data == null ? "" : data).length > 300) {
				if (renderValidityFromSession() || fallbackValidity()) { d.resolve(); } else { d.reject(); }
				return;
			}
		var str = String(data);
		var hash = str.lastIndexOf("#");
		var fileVoucher = (hash < 0 ? str : str.slice(0, hash)).trim();
		var t = hash < 0 ? null : parseValidity(str.slice(hash + 1));
		// The router writes "<code>#none" for a code with no expiry. Believe it:
		// session time left is remaining uptime, not an expiry date.
		if (hash >= 0 && str.slice(hash + 1).trim() === "none" && (!voucher || fileVoucher === voucher)) {
			try { setVouchValue(voucher, "validity", "none"); } catch (e4) {}
			renderExpiration("No expiry");
			d.resolve();
			return;
		}
		if (t == null) {
			// A manual/Winbox code has no validity date, but its router
			// session still ends at limit-uptime -- sessiontime is the truth
			// there, ahead of the blanket "No expiry".
			if (renderValidityFromSession()) { d.resolve(); return; }
			renderExpiration("No expiry");
			d.resolve();
			return;
		}
		// "user#validUntil" is one code's session record, and only the vendo's
		// on-login writes it (it works from the sale comment a purchase leaves
		// behind). A code made by hand in MikroTik never gets a file of its
		// own, so on a phone that held an earlier code the leftover file is
		// still there with a date long past -- and the dashboard called a
		// perfectly healthy manual code "expired" while the session ran on.
		// A past date cannot be about this session either: the router ends a
		// code by deleting this very file, so a status page still being served
		// means the date is stale, never that the customer is out of time.
		var ours = (!fileVoucher || !voucher || fileVoucher === voucher);
		if (!ours || t.getTime() < new Date().getTime()) {
			if (renderValidityFromSession() || fallbackValidity()) { d.resolve(); } else { renderExpiration("No expiry"); d.resolve(); }
			return;
		}
		// Both clocks run on a voucher session: the validity date above and
		// the router's session-time-left. The session really ends at the
		// EARLIER of the two (limit-uptime can be shorter than the sale
		// validity, and vice versa), so show the earlier expiry rather than
		// whichever source happened to be consulted first.
		var finalT = t;
		try {
			var rawSt = String(window.sessiontime == null ? "" : window.sessiontime).trim();
			var secsSt = parseInt(rawSt, 10);
			if (isFinite(secsSt) && secsSt > 0) {
				var sessExp = Date.now() + secsSt * 1000;
				if (sessExp < t.getTime()) {
					finalT = new Date(sessExp);
					try { setVouchValue(voucher, "validity", String(sessExp)); } catch (e2) {}
				}
			}
		} catch (e) {}
		renderExpiration(formatExpiryLeft(finalT));
		d.resolve();
		})
		.fail(function () {
			// The file is gone (deleted by hand, or a write that never landed),
			// but the router is still serving this client's session. The
			// remaining seconds on the status page are the truth; only when
			// there is no status fact at all is the screen allowed to give up.
			if (renderValidityFromSession() || fallbackValidity()) { d.resolve(); } else { d.reject(); } });
	return d.promise();
}

// If data/<mac>.txt is missing (deleted by hand, or a failed write on the
// router), the status page still knows how long the session has left. Use
// that instead of a dash, and persist it so a later pause/reload can show the
// same answer. Only the status view has a trustworthy sessiontime: on the
// login/paused shells it belongs to a different page and would be stale.
function renderValidityFromSession() {
	try {
		if (typeof STATE !== 'undefined' && STATE !== "status") { return false; }
	} catch (e) { return false; }
	var raw = "";
	try { raw = (window.sessiontime == null) ? "" : String(window.sessiontime).trim(); } catch (e) { return false; }
	if (raw === "") { return false; }
	var secs = parseInt(raw, 10);
	// 0 (and an omitted value) means unlimited on this firmware, the same rule
	// startCountdown() uses. Remember it so the next reload does not fall back
	// to a dash for a code that has no expiry at all.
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
	// renderValidityFromSession() stores "none" for a code the router reports
	// as unlimited, so a reload can repeat "No expiry" without asking again.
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

// Coin flow.

// Coin-session generation: bumped on every fresh insert AND every cancel.
// topUp retries captured an old generation never fire, without this a
var topUpGen = 0;
function insertBtnAction() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return false; } } catch (eR) {}
	// No double-submit: one coin session at a time (second tap = busy error).
	if (insertingCoin) { return false; }
	topUpGen++;
	// Fresh session, fresh fail budget. Without this the streak left over from
	// a previous give-up trips the >=8 stop on the FIRST poll of the new
	// insert, and the ===5 warning can never re-arm.
	checkCoinFailStreak = 0;
	insertingCoin = true;
	// Arms the beforeunload guard for the whole insert, including the wait
	// before the ESP reports anything. Cleared by every exit below.
	window.__coinInsertLive = true;
	paintCoinLiveNote();
	coinToastKey = null;
	clearCoinErr();
	// A coin insert is the customer buying a code: the box now holds THAT
	// voucher, so no auto-connect may substitute an older one.
	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	$("#saveVoucherButton").attr('data-save-type', STATE == "status" ? "extend" : "purchase");
	$("#progressDiv").css('width', '100%');
	$("#progressDiv").attr("aria-valuenow", 100).attr("aria-valuetext", "Waiting for coins");
	$("#progressDiv").removeClass("time-half time-low").addClass("time-ok");
	// Caption the track instead of blanking it: an empty 38px bar with no
	// text reads as a broken widget.
	$("#progressLabel").text("Confirming purchase…");
	$("#saveVoucherButton").prop('disabled', true);
	$("#cncl").prop('disabled', false);
	$("#loaderDiv").attr("class", "spinner");try{$("#paidNote").text("Confirming purchase…");}catch(e){}
	try { closeHistoryView(); } catch (e) {}
	totalCoinReceived = 0;
	$('#totalCoin').text("0");
	$('#totalTime').html(secondsToDhms(0));

	if ($("#saveVoucherButton").attr('data-save-type') != "extend" && PAGE === "login") {
		$.ajax({
			type: "GET",
			url: "/status",
			timeout: ROUTER_TIMEOUT,
			success: function (data) {
				// String() + try: a non-string body made indexOf throw, which
				// left insertingCoin stuck true and Done permanently disabled.
				var probe = "";
				try { probe = String(data == null ? "" : data); } catch (e) { probe = ""; }
				if (probe.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") < 0) {
				// Tear the insert down BEFORE bouncing. Reload is a real unload:
				// __coinInsertLive is still armed here, so beforeunload fired a
				// "leave site?" prompt at the customer for a coin insert that
				// never started. Every other exit path clears these.
				window.__internalNav = true;
				insertingCoin = false;
				window.__coinInsertLive = false;
				totalCoinReceived = 0;
				try { $("#saveVoucherButton").prop('disabled', false); } catch (e) { }
				try { paintCoinLiveNote(); } catch (e) { }
				location.reload();
				// If the reload never happened (blocked/failed), disarm the latch
				// again or the coin-insert guard stays dead for the tab's life.
				setTimeout(function () { window.__internalNav = false; }, 4000);
			} else {
				callTopupAPI(0);
			}
			},
			error: function () {
				callTopupAPI(0);
			}
		});
	} else {
		callTopupAPI(0);
	}
	return false;
}

// Failed fresh topUp: hand the stashed code back so cancelTopUp and
function restoreStashedVoucher() {
	try {
		if (window.__stashedVoucher) {
			// Never clobber a different code the customer typed while the
			// coin window was open, only fill the empty slot.
			if (!voucher) { voucher = window.__stashedVoucher; setActiveVoucher(voucher); }
			if (!$("#voucherInput").val()) { $("#voucherInput").val(voucher || window.__stashedVoucher); }
			window.__stashedVoucher = null;
		}
	} catch (e) {}
}
function callTopupAPI(retryCount, gen) {
	if (typeof gen === 'undefined') { gen = topUpGen; }
	// Stale generation (cancelled/superseded while in flight): never retry.
	if (gen !== topUpGen) { return; }
	var isExtend = $("#saveVoucherButton").attr('data-save-type') == "extend";

	// Reuse the code, don't mint a new one. An insert that has a code in hand
	// extends THAT code: the vendo only makes a fresh one when the voucher
	// argument is empty. Every unnecessary new code costs a RouterOS hotspot
	// user that is never deleted unless it is logged into (expiry is created
	// on first login), and it burns a value out of the vendo's 1000-9999 code
	// space - so reuse is what keeps the voucher space from running out.
	if (retryCount === 0 && !isExtend && totalCoinReceived == 0) {
		// Best first: what the customer sees in the box (their code), then the
		// code this page is holding, then the venue-scoped stored one. Anything
		// left after that means a genuinely new customer, and the vendo
		// generates the code for them.
		var reuse = "";
		try { reuse = String($("#voucherInput").val() || "").trim(); } catch (e) {}
		if (!reuse) { try { reuse = String(voucher || "").trim(); } catch (e) {} }
		if (!reuse) { try { reuse = String(getActiveVoucher() || "").trim(); } catch (e) {} }
		// A free-trial code is never extended with paid time: trialNoExtend
		// already hides EXTEND for them, and buying onto the trial code here
		// would hand out a paid voucher the operator never priced. Leave it
		// empty so the vendo mints a normal code for the purchase.
		try {
			if (reuse && typeof trialNoExtend !== "undefined" && trialNoExtend && reuse.indexOf("T-") === 0) {
				reuse = "";
			}
		} catch (e) {}
		if (reuse) {
			voucher = reuse;
			try { window.__stashedVoucher = null; } catch (e) {}
		}
	}

	if (currentTopUpXhr) { try { currentTopUpXhr.abort(); } catch(e){} }
	currentTopUpXhr = $.ajax({
		type: "POST",
		url: vendoUrl("/topUp"),
		timeout: VENDO_TIMEOUT,
		data: { voucher: voucher, mac: mac, extendTime: (isExtend ? "1" : "0") },
		complete: function(){ currentTopUpXhr = null; },
		success: function (data) {
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
		if (gen !== topUpGen) { return; }
		if (data.status == "true") {
			try { window.__stashedVoucher = null; } catch (e) {}
			voucher = data.voucher;
			setActiveVoucher(voucher);
			// Pin the voucher for cancelTopUp: the global gets cleared on
			try { window.__cancelVoucher = data.voucher; } catch (e) {}
				showCoinPanel();
				insertingCoin = true;
				$('#codeGenerated').text(voucher);
				if (timer == null) {
					timer = setInterval(checkCoin, 1000);
				}
				if (isMultiVendo) {
					// The picker is only populated in manual mode; in the
					// auto modes its selected option text is empty and the
					// old unconditional read left a dangling "on ".
					var vname = "";
					try { vname = String($("#vendoSelected option:selected").text() || "").trim(); } catch (e) {}
					$("#coinPanelTitle").text(vname ? ("Please insert coins on " + vname) : "Please insert coins");
				}
				sfxStartLoop();
			} else {
				// A stale slot (someone walked away mid-purchase) makes the
				// box reject every later topUp. Releasing the pinned code
				// lets its own wait timer close, so try again once.
				if (data.errorCode == "coinslot.busy" && retryCount === 0) {
					releaseCoinSlot(function () {
						setTimeout(function () {
							if (gen !== topUpGen) { return; }
							callTopupAPI(1, gen);
						}, 1200);
					});
					return;
				}
				// ponytail: the retry-exhausted branch below hides the loader but this
				// plain-reject path did not, leaving a full-screen opaque cover with
				// reload as the only exit. Keep the two branches consistent.
				try { $("#loaderDiv").attr("class", "spinner hidden"); try { $("#paidNote").text(""); } catch (e) { } } catch (e) { }
				notifyCoinSlotError(data.errorCode);
				clearInterval(timer);
				timer = null;
				insertingCoin = false;
				// No slot was ever opened on this path (coin.slot.banned and the
				// other /topUp rejects), so nothing is at stake and the unload
				// guard must stand down too. Otherwise a customer who taps
				// INSERT COIN while banned is asked to confirm every later
				// navigation for a coin session that never started.
				window.__coinInsertLive = false;
				try { paintCoinLiveNote(); } catch (e) {}
				restoreStashedVoucher();
			}
	}, error: function (xhr, status, err) {
		// Generation-checked: a cancel during the 1s wait kills the retry.
		setTimeout(function () {
			if (gen !== topUpGen) { return; }
			if (retryCount < 3) {
				callTopupAPI(retryCount + 1, gen);
			} else {
					$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
					notifyCoinSlotError("coin.slot.notavailable");
					insertingCoin = false;
					// Same as the plain-reject branch: the slot never opened, so
					// the guard stands down with insertingCoin.
					window.__coinInsertLive = false;
					try { paintCoinLiveNote(); } catch (e) {}
					restoreStashedVoucher();
				}
			}, 1000);
		}
	});
}

var currentUseVoucherXhr = null;
function saveVoucherBtnAction() {
	// Entry guard: Done double-tap and the wait-expiry auto-finalize used
	if (window.__useVoucherBusy) { return; }
	window.__useVoucherBusy = true;
	paintCoinStage();
	// Snapshot the slot total BEFORE anything can clear it: the poll and the
	// POST race, and "did the customer pay" must not be read afterwards.
	var paidCoins = totalCoinReceived;
	$("#saveVoucherButton").prop('disabled', true);
	$("#cncl").prop('disabled', true);
	$("#loaderDiv").attr("class", "spinner");try{$("#paidNote").text("Confirming purchase…");}catch(e){}
	try { closeHistoryView(); } catch (e) {}
	setActiveVoucher( voucher);
	$('#voucherInput').val(voucher);

	clearInterval(timer);
	timer = null;
	sfxStopLoop();
	// Kill the poll too. A queued /checkCoin can land after this POST and its
	// coinslot.busy branch closes the panel + re-enables an auto-login that
	// races the login the success path is about to schedule.
	if (currentCheckCoinXhr) { try { currentCheckCoinXhr.abort(); } catch (e) {} currentCheckCoinXhr = null; }
	if (currentUseVoucherXhr) { try { currentUseVoucherXhr.abort(); } catch(e){} }
	currentUseVoucherXhr = $.ajax({
		type: "POST",
		url: vendoUrl("/useVoucher"),
		// ponytail: useVoucher is the one endpoint that can exceed VENDO_TIMEOUT.
		// It does two blocking telnet round-trips inside the request
		// (registerNewVoucher + addTimeToVoucher), so on a slow MikroTik it timed
		// out and told the customer the coin was processed when the router may
		// never have received the command. Only this call gets the longer budget;
		// the rest stay at 5000.
		timeout: 10000,
		data: { voucher: voucher },
		complete: function(){ currentUseVoucherXhr = null; },
		success: function (data) {
			window.__useVoucherBusy = false;
			window.__cancelVoucher = null;
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
		if (data.status == "true") {
			// Only the credited paths clear the slot total. Zeroing it before
			// the status check made a REFUSED purchase look like an empty
			// slot: the customer's coins vanished from the panel with no word
			// about them, and the retry could no longer tell that money was
			// still in the box.
			totalCoinReceived = 0;
			insertingCoin = false;
			try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {}
			try { sfxPlayFile("success", snd("assets/sounds/success.mp3"), false, null); sfxVibrate([60, 40, 60]); } catch (e) { }
			$.toast({ title: 'Success', content: 'Thank you for the purchase!, will do auto login shortly', type: 'success', delay: 3000 });
			autoLoginAfterUseVoucher();
		} else if (data.errorCode == "coinslot.busy" && paidCoins > 0) {
			// Lost the race with the ESP wait-expiry: the vendo already
			// registered the voucher and added the time itself (then cleared
			totalCoinReceived = 0;
			insertingCoin = false;
			if (data.validity) { try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {} }
			try { sfxPlayFile("success", snd("assets/sounds/success.mp3"), false, null); sfxVibrate([60, 40, 60]); } catch (e) { }
			$.toast({ title: 'Success', content: 'Thank you for the purchase!, will do auto login shortly', type: 'success', delay: 3000 });
			autoLoginAfterUseVoucher();
		} else {
			notifyCoinSlotError(data.errorCode);
			// Release both locks or Done + Insert stay bricked till reload.
			window.__useVoucherBusy = false;
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
			$("#saveVoucherButton").prop('disabled', false);
			$("#cncl").prop('disabled', false);
			// The purchase was refused, so the coins are still in the box and
			// DONE can try again. Keep them on screen, and keep insertingCoin
			// set so the pagehide beacon still releases the box for the next
			// customer. The unload guard (__coinInsertLive) was never cleared
			// here either, so it still asks before the coins are dropped.
			totalCoinReceived = paidCoins;
			insertingCoin = paidCoins > 0;
			if (paidCoins > 0) {
				$.toast({ title: 'Not credited', content: 'Your coins are still in the slot - tap DONE to try again', type: 'warning', delay: 6000 });
			}
		}
		}, error: function (jqXHR, status, err) {
			if (status === "abort") { window.__useVoucherBusy = false; return; }
			insertingCoin = false;
			window.__useVoucherBusy = false;
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
			$("#saveVoucherButton").prop('disabled', false);
			$("#cncl").prop('disabled', false);
			if (status === "timeout") {
				$.toast({ title: 'Error', content: 'ESP unreachable. Check that the vendo is powered on and WiFi connected', type: 'error', delay: 5000 });
			} else if (paidCoins > 0) {
				$.toast({ title: 'Warning', content: 'Connect/Login failed, however coin has been process, please manually connect using this voucher: ' + voucher, type: 'info', delay: 8000 });
			}
		}
	});
}

function autoLoginAfterUseVoucher() {
	// Nothing is at stake any more: useVoucher already registered the voucher
	// and added the time, and both callers above set totalCoinReceived = 0 and
	// insertingCoin = false before getting here. Without this the coin guard was
	// still armed for the 3s delay, and the navigation below -- which is the
	// portal's own, not the customer's -- raised the browser's "Leave site?"
	// dialog on every DONE tap. restoreCoinChrome() also clears the flag, but
	// only setPortalState() calls it and this path never returns to a state.
	window.__coinInsertLive = false;
	try { paintCoinLiveNote(); } catch (e) {}
	// Belt and braces for the same reason the already-logged-in bounce uses it:
	// anything that navigates inside this window is the portal's doing.
	window.__internalNav = true;
	// Same self-clearing latch as the insert bounce: if the follow-up
	// navigation is swallowed, the coin guard must come back.
	setTimeout(function () { window.__internalNav = false; }, 4000);
	if ($("#saveVoucherButton").attr('data-save-type') == "extend") {
		// A reload alone keeps the same router session, whose
		// time-left never picks up the extended limit. End the
		setReLoginFlag();
		setTimeout(function () {
			try { document.logout.submit(); }
			catch (e) { location.reload(); }
		}, 3000);
	} else {
		setTimeout(function () {
			try { doLogin(); } catch (e) { newLogin(); }
		}, 3000);
	}
}

var checkCoinFailStreak = 0;
var currentTopUpXhr = null;
var currentCheckCoinXhr = null;
var coinToastKey = null;
function coinToastOnce(key, opts) {
	if (coinToastKey === key) { return false; }
	coinToastKey = key;
	try { $.toast(opts); } catch (e) { }
	return true;
}
function checkCoin() {
	// Skip the tick while a poll is still in flight, aborting it can kill
	// the very response carrying status:true/newCoin (ESP is single-threaded
	if (currentCheckCoinXhr) { return; }
	currentCheckCoinXhr = $.ajax({
		type: "POST",
		url: vendoUrl("/checkCoin"),
		timeout: VENDO_TIMEOUT,
		data: { voucher: voucher },
		success: function (data) {
			checkCoinFailStreak = 0;
			if (data.status == "true") {
			clearCoinErr();
			totalCoinReceived = (isFinite(parseInt(data.totalCoin, 10)) ? parseInt(data.totalCoin, 10) : 0);
			paintCoinLiveNote();
			paintCoinTotal(data.totalCoin);
			$('#totalTime').html(secondsToDhms(parseInt(data.timeAdded, 10)));
			$('#voucherInput').val(voucher);
			setActiveVoucher( voucher);
			try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {}
				try { $("#progressLabel").text("Coins received"); } catch (e) {}
				try { $("#progressDiv").attr("aria-valuetext", "Coins received"); } catch (e) {}
				paintCoinStage();
				notifyCoinSuccess(data.newCoin);
			} else if (data.errorCode == "coin.not.inserted") {
				try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {}
				var remainTime = parseInt(parseInt(data.remainTime, 10) / 1000, 10);
				var waitTime = parseFloat(data.waitTime);
				// Clamped 0-100: waitTime=0 used to yield Infinity% width.
				var percent = (!isFinite(remainTime) || !isFinite(waitTime) || waitTime <= 0) ? 0 :
					Math.max(0, Math.min(100, parseInt(((remainTime * 1000) / waitTime) * 100, 10)));
			// NaN totalCoin used to make cancelCoin() skip the forfeit warning
			// and silently throw away money the customer had already inserted.
			totalCoinReceived = (isFinite(parseInt(data.totalCoin, 10)) ? parseInt(data.totalCoin, 10) : 0);
			paintCoinLiveNote();
			if (totalCoinReceived > 0) {
				$("#saveVoucherButton").prop('disabled', false);
				$('#voucherInput').val(voucher);
				paintCoinStage();
			}
				if (remainTime == 0) {
					if (totalCoinReceived > 0) {
						// Wait ran out with money in: finalize the purchase the
						$.toast({ title: 'Time is up', content: 'Confirming your purchase of ' + totalCoinReceived + ' peso(s)…', type: 'info', delay: 4000 });
						$("#saveVoucherButton").prop('disabled', true);
						$("#cncl").prop('disabled', true);
						saveVoucherBtnAction();
					} else {
						// ponytail: one message for one event. The coinslot.busy
						// branch a poll later stays silent, and closeCoinModal()
						// ends the panel before that poll ever happens.
						notifyCoinSlotError('coins.wait.expired');
						closeCoinModal();
					}
				} else {
					paintCoinTotal(data.totalCoin);
					$('#totalTime').html(secondsToDhms(parseInt(data.timeAdded, 10)));
					var bar = $("#progressDiv");
					// Width was already clamped; the label was not, so a missing
					// remainTime painted a literal "NaNs" and read it out.
					var dispRemain = (isFinite(remainTime) ? remainTime : 0);
					bar.css('width', percent + '%');
					bar.attr('aria-valuenow', percent);
					bar.attr('aria-valuetext', dispRemain + ' seconds remaining');
					bar.removeClass("time-ok time-half time-low");
					bar.addClass(percent > 50 ? "time-ok" : (percent >= 25 ? "time-half" : "time-low"));
					$("#progressLabel").text(dispRemain + "s");
				}
			} else if (data.errorCode == "coinslot.busy") {
				closeCoinModal();
				if (totalCoinReceived == 0) {
					// ponytail: nothing was inserted and the panel just closed, so
					// there is no customer action to take. That used to raise a
					// "Coinslot was cancelled" toast AND fill the #coinErr box.
				} else {
					$.toast({ title: 'Success', content: 'Coin slot cancelled!, but was able to succesfully process the coin ' + totalCoinReceived + ", will do auto login shortly", type: 'info', delay: 5000 });
					setTimeout(autoLoginAfterCoin, 3000);
				}
			} else if (data.errorCode == "coin.is.reading") {
				// Transient: coin pulse is being verified on the ESP.
				coinToastOnce("reading", { title: 'Verifying coin', content: 'Verifying coin, please wait..', type: 'info', delay: 2500 });
			} else if (data.errorCode == "coins.wait.expired") {
				// The box's wait window ran out. It answers with no coin data
				// at all, so the poll has nothing to poll for and dies here.
				// Coins already in the slot are still creditable - DONE does
				// not care that the wait window closed - so the panel stays
				// open for them; with an empty slot it just closes.
				clearInterval(timer);
				timer = null;
				notifyCoinSlotError('coins.wait.expired');
				if (totalCoinReceived <= 0) {
					closeCoinModal();
				} else {
					$.toast({ title: 'Time is up', content: 'Your coins are still in the slot - tap DONE now', type: 'warning', delay: 6000 });
				}
			} else {
				coinToastKey = null;
				notifyCoinSlotError(data.errorCode);
				clearInterval(timer);
				timer = null;
				// Only stand down when there is nothing left to lose. Clearing
				// this with coins still in the slot disarms the beforeunload
				// guard, so a swipe-refresh would void them with no prompt.
				if (totalCoinReceived <= 0) {
					insertingCoin = false;
					// Same pairing: the guard is what protects a live coin
					// session, so it follows insertingCoin down. Left armed,
					// a customer whose ESP reports coin.slot.banned (or any
					// terminal code) is prompted to confirm every later
					// navigation for a slot that holds nothing.
					window.__coinInsertLive = false;
					try { paintCoinLiveNote(); } catch (e) {}
				}
			}
		}, error: function (xhr, status, err) {
			if (status === "abort") return;
			checkCoinFailStreak++;
			if (checkCoinFailStreak === 5) {
				coinToastOnce("unreachable", { title: 'Connection lost', content: 'ESP unreachable. Check power & WiFi, then tap Cancel to retry.', type: 'warning', delay: 4000 });
			}
			// Give up instead of polling forever with insertingCoin stuck:
			if (checkCoinFailStreak >= 8) {
				clearInterval(timer);
				timer = null;
				// Same reasoning as the branch above: stay armed while coins sit
				// in the slot so beforeunload still asks before they are lost.
				if (totalCoinReceived <= 0) {
					insertingCoin = false;
					window.__coinInsertLive = false;
					try { paintCoinLiveNote(); } catch (e) {}
				}
				notifyCoinSlotError("coin.slot.notavailable");
			}
		},
		complete: function(){ currentCheckCoinXhr = null; }
	});
}

function closeCoinModal() {
	clearCoinErr();
	document.body.classList.remove("coin-live");
	window.__coinInsertLive = false;
	paintCoinLiveNote();
	sfxStopLoop();
	coinToastKey = null;
	clearInterval(timer);
	timer = null;
	insertingCoin = false;
	window.__useVoucherBusy = false;
	window.__cancelVoucher = null;
	paintCoinStage();
	render(STATE);
}

function autoLoginAfterCoin() {
	window.__coinInsertLive = false;
	paintCoinLiveNote();
	if ($("#saveVoucherButton").attr('data-save-type') == "extend") {
		setReLoginFlag();
		document.logout.submit();
	} else {
		newLogin();
	}
}

function newLogin() {
	location.reload();
}

// Pause. PAUSE ends the router session; OnLogout rewrites this phone's record
// to "<code>#paused#<valid-until>", and the login page opened here restores
// the paused screen from that router marker, even days later.

function resumePaused() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return; } } catch (eR) {}
	var m = window.__pauseMarker || null;
	var vc = (m && m.code) || voucher || getActiveVoucher() || "";
	if (!vc) {
		try { vc = String($("#voucherInput").val() || ""); } catch (e) {}
	}
	if (!vc) {
		try { render("login"); } catch (e) {}
		return;
	}
	voucher = vc;
	try { window.__pauseActionBusy = true; } catch (e) {}
	try { window.currentVoucher = vc; } catch (e) {}
	try { if (typeof siteScopeReady === "function" && siteScopeReady()) { setActiveVoucher(vc); } } catch (e) {}
	try { prefillVoucherBox(vc); } catch (e) {}
	try { var rb = document.getElementById("resumeBtn"); if (rb) { rb.disabled = true; } } catch (e) {}
	try { setSessionValue("__resumePending", "1"); } catch (e) {}
	try { doLogin(); } catch (e) { try { location.reload(); } catch (e2) {} }
}

function pause() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return; } } catch (eR) {}
	// A member session has no code to prefill and the login page's CONNECT
	// button only takes codes, so it is not marked paused: the marker would
	// offer to resume whatever old voucher this phone still stores.
	var isMember = !!window.__memberName;
	// The code in hand beats the stored one: a login with a new code may not
	// have been read back from the status page yet.
	var vc = voucher || getActiveVoucher();
	try { window.__pauseActionBusy = true; } catch (e) {}
	// PAUSE tears the coin flow down below (poll stopped, XHRs aborted, coins
	// zeroed), so the unload guard must come off with it -- otherwise every
	// later navigation asks to leave and PAUSE looks broken.
	window.__coinInsertLive = false;
	paintCoinLiveNote();
	try { if (window.__logoutTimer) { clearTimeout(window.__logoutTimer); window.__logoutTimer = null; } } catch (e) {}
	if (!isMember) {
		setPausedFlag();
		// Unscoped on purpose: this page's venue scope is resolved, the login
		// page's may not be when it runs, so the code, the prompt and the hold
		// are parked where neither depends on /data/site-id.txt.
		try {
			setSessionValue("__jfPauseCode", String(vc || ""));
			setSessionValue("__jfPauseHold", "1");
		} catch (e) {}
	}
	// A coin session must not outlive the pause. Left running, the poll keeps
	// ticking against a hidden panel and the wait-expiry branch auto-finalizes
	// into a login the customer never asked for, silent re-charge.
	try { clearInterval(timer); timer = null; } catch (e) {}
	try { if (currentCheckCoinXhr) { currentCheckCoinXhr.abort(); currentCheckCoinXhr = null; } } catch (e) {}
	try { if (currentTopUpXhr) { currentTopUpXhr.abort(); currentTopUpXhr = null; } } catch (e) {}
	try { if (currentUseVoucherXhr) { currentUseVoucherXhr.abort(); currentUseVoucherXhr = null; } } catch (e) {}
	// ponytail: abort() stops the in-flight request but not the topUp retry
	// ladder's setTimeout, and nothing bumped the generation there, so a retry
	// could still pass the gen check and reopen the coin panel on the way out.
	topUpGen++;
	// The countdown belongs to the session that is about to end: stop it here so
	// the last seconds are not toasted as "time limit exceeded", which would
	// arm a logout timer behind the navigation.
	try { if (window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; } } catch (e) {}
	try { sfxStopLoop(); } catch (e) {}
	try { window.__useVoucherBusy = false; } catch (e) {}
	if (totalCoinReceived > 0) {
		totalCoinReceived = 0;
		try { $.toast({ title: 'Coins not processed', content: 'Your inserted coins were not used. Tap INSERT COIN to try again.', type: 'warning', delay: 5000 }); } catch (e) {}
	}
	insertingCoin = false;
	// An in-flight insert has no more consumer once paused; release the ESP
	// slot now (the pagehide beacon can no longer see a live insert, so it
	// would never fire) and forget the pinned code so a later pagehide does
	// not cancel the *next* customer's slot.
	try { releaseCoinSlot(function () {}); } catch (e) {}
	try { window.__cancelVoucher = ""; } catch (e) {}
	// The navigation below is the portal's own, so the coin guard's beforeunload
	// prompt must not fire for it.
	window.__internalNav = true;
	// End the router session, then open the login page. $(link-logout) serves
	// the "you are logged out" page and reloading /status while the session is
	// up would just come back here, so the login page is opened directly once
	// the logout has been answered (or after a timeout, so a dead router cannot
	// strand the customer on a silent status page). OnLogout writes the pause
	// marker during that logout; the login page reads it back.
	var pausedOut = false;
	var goLogin = function () {
		if (pausedOut) { return; }
		pausedOut = true;
		try { window.location.replace("login"); } catch (e) { location.reload(); }
	};
	setTimeout(goLogin, 5000);
	try {
		var pauseCtl = null;
		try { pauseCtl = new AbortController(); setTimeout(function () { try { pauseCtl.abort(); } catch (e) {} }, 4000); } catch (e) { pauseCtl = null; }
		fetch(document.logout.action, { method: "GET", cache: "no-store", signal: pauseCtl ? pauseCtl.signal : undefined })
			.then(function () {
				goLogin();
			})
			.catch(function () {
				goLogin();
			});
	} catch (e) { goLogin(); }
}

// #coinErr is written by notifyCoinSlotError/notifyConvertFail but was never
// cleared anywhere, so the last failure stayed visible inside the NEXT
// insert modal. Every fresh insert, panel open/close and state change
// clears it; a live error is re-shown by the notify calls themselves.
function clearCoinErr() {
	try {
		var el = document.getElementById("coinErr");
		if (el) { el.textContent = ""; el.style.display = "none"; }
	} catch (e) {}
}

function notifyCoinSlotError(errorCode) {
	// The error sound now rides along in the $.toast wrapper below.
	var coinMsg = errorCodeMap[errorCode] || ('Request failed (' + errorCode + '), please try again');
	try { __diag.lastErr = errorCode + ' - ' + coinMsg; } catch (e) {}
	try {
		$("#coinErr").text(coinMsg).show();
		// Only move focus when the coin panel is actually on screen, or the
		// focus lands on a hidden div and the customer gets nothing.
		var cp = $("#coinPanel");
		if (cp && cp.is(":visible")) { $("#coinErr").focus(); }
	} catch (e) {}
	$.toast({ title: 'Error', content: coinMsg, type: 'error', delay: 5000 });
}

function notifyCoinSuccess(coin) {
	// checkCoin polls every second and the ESP may repeat status:true for
	if (coinToastOnce("coin-" + totalCoinReceived, { title: 'Coin inserted', content: coin + ' peso(s) was inserted', type: 'success', delay: 2000 })) {
		coinBlip();
	}
}

function notifyConvertFail(errorCode) {
	var msg = errorCodeMap[errorCode] || "That code could not be added";
	try { $("#coinErr").text(msg).show(); } catch (e) {}
	try { $.toast({ title: "Code not added", content: msg, type: "error", delay: 5000 }); } catch (e) {}
}

// Fold a second voucher's remaining minutes into the session the coin box
// already has open. The box does the arithmetic, so this only works on
// builds that expose /convertVoucher.
function convertVoucherAction() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return; } } catch (eR) {}
	var vc = "";
	try { vc = String($("#convertVoucherCode").val() || "").trim(); } catch (e) {}
	if (!vc) { notifyConvertFail("convertVoucher.empty"); return; }
	if (!voucher) { notifyConvertFail("convertVoucher.nosession"); return; }
	var btn = null;
	try { btn = $("#convertBtn"); btn.prop("disabled", true); } catch (e) {}
	$.ajax({
		type: "POST",
		url: vendoUrl("/convertVoucher"),
		data: "voucher=" + encodeURIComponent(voucher) + "&convertVoucher=" + encodeURIComponent(vc),
		dataType: "text",
		timeout: VENDO_TIMEOUT
	}).done(function (txt) {
		try { if (btn) btn.prop("disabled", false); } catch (e) {}
		var ok = false;
		var errCode = "";
		try {
			var d = JSON.parse(String(txt || ""));
			ok = (d && d.status === "true");
			errCode = String((d && d.errorCode) || "");
		} catch (e) {}
		if (ok) {
			clearCoinErr();
			try { $("#convertVoucherCode").val(""); } catch (e) {}
			if (window.__convertBankVc) { try { removeFromVoucherBank(window.__convertBankVc); } catch (e) {} window.__convertBankVc = null; }
			try { $.toast({ title: "Code added", content: "That code's time is now on your session", type: "success", delay: 3500 }); } catch (e) {}
		} else {
			// A box with no /convertVoucher route answers HTTP 200 with a bare
			// {"status":"false"} and no errorCode - that is the upstream
			// firmware's not-found handler. Reporting "that code cannot be
			// added" blames a perfectly good code; say the box cannot merge.
			if (!errCode) {
				notifyConvertFail("convertVoucher.unsupported");
				return;
			}
			// convertVoucher.refused covers invalid/dead/used codes. Those are
			// not worth banking. A missing route or coinslot mismatch keeps the
			// bank entry because the code itself was not proven bad.
			if (errCode === "convertVoucher.refused" && window.__convertBankVc) {
				try { removeFromVoucherBank(window.__convertBankVc); } catch (e) {}
				window.__convertBankVc = null;
			}
			notifyConvertFail("convertVoucher.refused");
		}
	}).fail(function (xhr) {
		try { if (btn) btn.prop("disabled", false); } catch (e) {}
		// A 404 or a blank body means the box has no /convertVoucher route
		// at all. Never report that as a bad code - the customer's code may
		// be perfectly good and the box simply cannot merge.
		var body = "";
		try { body = String((xhr && xhr.responseText) || ""); } catch (e) {}
		var missing = !xhr || xhr.status === 404 || xhr.status === 0 || !body.trim();
		var failErrCode = "";
		try { failErrCode = String((JSON.parse(body) || {}).errorCode || ""); } catch (e) {}
		if (failErrCode === "convertVoucher.refused" && window.__convertBankVc) {
			try { removeFromVoucherBank(window.__convertBankVc); } catch (e) {}
			window.__convertBankVc = null;
		}
		notifyConvertFail(missing ? "convertVoucher.unsupported" : "convertVoucher.refused");
	});
}

// secondsToDhms() lives in pure.js.
