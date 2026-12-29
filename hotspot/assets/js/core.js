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

var isMultiVendo = false;
var multiVendoOption = 0;
var multiVendoAddresses = [
	{ vendoName: "Vendo 1", vendoIp: "10.0.0.254", hotspotAddress: "10.0.0.1", interfaceName: "vlan1" }
];
var vendorIpAddress = "10.0.0.254";

var brandHeaderHtml = "Voucher<em>Hotspot</em>";

var footerSocialUrl = "";
var footerSocialLabel = "Facebook";
var footerSocialIcon = "facebook";
var currencySym = "₱";
var showMemberSection = true;
var showTrialLogin = false;
var trialNoExtend = true;

var macAsVoucherCode = false;

var showConvertVoucher = true;

var __settingsLoadError = "";

var __settingsProblems = [];

var __settingsText = "";

var ROUTER_TIMEOUT = 3000;
var VENDO_TIMEOUT = 5000;

var RATES_TIMEOUT = 6000;

var voucher = (function(){ try { var k = scopedKey('activeVoucher'); var v = getStorageValue(k); if (v != null) return v;
	var bare = getStorageValue('activeVoucher'); if (bare != null && bare !== "") { setActiveVoucher(bare); removeStorageValue('activeVoucher'); return bare; } return ""; } catch(e){ return ""; } })();
if (voucher == null) { voucher = ""; }
var STATE = (typeof PAGE !== 'undefined') ? PAGE : 'login';
var insertingCoin = false;

if (typeof window.__voucherTouched === "undefined") { window.__voucherTouched = false; }
var totalCoinReceived = 0;

var timer = null;
var bootDone = false;

var AUTO_LOGIN_DWELL_MS = 2000;
window.__pendingAutoLogin = null;
window.__autoLoginTimer = null;

var siteIdSuffix = "";

var sfxUnlocked = false;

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

var SOUND_V = (function () {
	try {
		var s = (document.currentScript && document.currentScript.src) || "";
		var m = /(\?v=[\w.\-]+)/.exec(s);
		if (m) { return m[1]; }
	} catch (e) { }
	return "?v=26";
})();

var sfxAudio = {};

(function ($) {
	if (!$ || $.toast) { return; }
	var COLORS = { success: "#067647", error: "#d92d20", info: "#175cd3", warning: "#b7791f" };
	$.toast = function (o) {
		o = o || {};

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

var VOUCH_HISTORY_MAX = 30;

var VOUCH_HISTORY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
var __vouchPruned = false;
var __pendingHistPush = [];

var __histBlocked = false;

var __siteIdFallback = false;

var __diag = { t0: Date.now(), settingsMs: null, detectMs: null, bootTotalMs: null, rates: null, siteId: null, lastErr: null };
var __diagTaps = [];

(function () {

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

if (!window.__coinEscBound) { window.__coinEscBound = true; try {
	document.addEventListener("keydown", function (ev) {
		if ((ev.key === "Escape" || ev.keyCode === 27) && window.__histOpen) {
			try { closeHistoryView(); } catch (e) {}
			return;
		}
		if ((ev.key === "Escape" || ev.keyCode === 27) && window.__coinOpen) {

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

window.addEventListener("beforeunload", function (e) {

	try {
		if (window.__internalNav) { return; }
		if (window.__coinInsertLive) { e.preventDefault(); e.returnValue = ""; }
	} catch (err) {}
});

window.addEventListener("pagehide", releaseCoinSlotOnExit);

var __memSession = {};

var ROUTER_PROBE_MS = 15000;
var ROUTER_PROBE_RETRY_MS = 1200;
var ROUTER_CONTROL_SEL = "button, input, select, textarea";
var ROUTER_CLICKABLE_SEL = "a, [role=\"button\"]";

var __fitCache = {};

var LOGOUT_PENDING_MAX = 120;

window.__softSessionRefresh = function () {
	$.ajax({ type: "GET", url: "/status", timeout: ROUTER_TIMEOUT, cache: false, dataType: "text" })
		.done(function (data) {
			var html = String(data == null ? "" : data);
			if (html.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) {

				location.reload();
				return;
			}
			try {
				var facts = parseStatusFacts(html);
				if (facts.sessiontime != null && String(facts.sessiontime) !== "") {
					window.sessiontime = String(facts.sessiontime);
					var secs = parseInt(window.sessiontime, 10);
					if (isFinite(secs)) {

						window.__remainSecs = (secs === 0) ? null : secs;
						window.__remainDeadline = (secs > 0) ? Date.now() + secs * 1000 : null;
						if (secs === 0 && window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; }
						if (secs === 0) {
							$("#remainTime").html("Unlimited");
						} else if (typeof STATE !== 'undefined' && STATE === "status" && $("#remainTime").length) {
							paintCountdownBoxes("#remainTime", secs);
							paintRemainA11y(secs);
							paintCountdownUrgency(secs);
							fitCountdown("#remainTime");
						}

						try { if (typeof STATE !== 'undefined' && STATE === "status") { showValidity(); } } catch (e) {}
					}
				}
			} catch (e) {}
		})
		.fail(function () {  });
};

var SOCIAL_ICONS = {
	facebook: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M22.675 0h-21.35C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.293H9.692v-3.62h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24h-1.918c-1.5 0-1.793.713-1.793 1.763v2.313h3.584l-.467 3.62h-3.117V24h6.112c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z"/></svg>',
	globe: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
};

var topUpGen = 0;

var currentUseVoucherXhr = null;

var checkCoinFailStreak = 0;
var currentTopUpXhr = null;
var currentCheckCoinXhr = null;
var coinToastKey = null;

function queueAutoLogin(fn) {
	window.__pendingAutoLogin = fn;
	try { if (typeof bootDone !== "undefined" && bootDone) { drainAutoLogin(); } } catch (e) {}
}

function cancelAutoLogin() {
	window.__pendingAutoLogin = null;
	try { if (window.__autoLoginTimer) { clearTimeout(window.__autoLoginTimer); window.__autoLoginTimer = null; } } catch (e) {}
	try { if (window.__coinAutoLoginTimer) { clearTimeout(window.__coinAutoLoginTimer); window.__coinAutoLoginTimer = null; } } catch (e) {}
	try { if (window.__inuseRetryTimer) { clearTimeout(window.__inuseRetryTimer); window.__inuseRetryTimer = null; } } catch (e) {}
	try { if (window.__jfPurchaseRetryTimer) { clearTimeout(window.__jfPurchaseRetryTimer); window.__jfPurchaseRetryTimer = null; } } catch (e) {}
}

function autoLoginAllowed() {
	try { if (typeof routerIsBlocked === "function" && routerIsBlocked()) { return false; } } catch (eR) {}
	try { if (window.__pauseProbeUnknown) { return false; } } catch (ePU) {}
	try { if (typeof getPauseMarkerPending === "function" && getPauseMarkerPending()) { return false; } } catch (ePM) {}
	try { if (window.__voucherTouched) { return false; } } catch (e) {}
	try { if (typeof insertingCoin !== "undefined" && insertingCoin) { return false; } } catch (e2) {}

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

		if (!autoLoginAllowed()) { return; }
		try { fn(); } catch (e) {}
	}, AUTO_LOGIN_DWELL_MS);
}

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

	try {
		var h = getVoucherHistory();
		for (var i = 0; i < h.length; i++) {
			if (h[i] && h[i].member && String(h[i].v || "").trim().toLowerCase() === n) { return true; }
		}
	} catch (e) {}
	return false;
}

// True when a member account's pause is recorded locally (pauseNow sets
// __jfPauseCode/__jfPauseHold for members since the router writes no
// pause marker for them).
function memberPausePending() {
	try {
		var pc = String(getSessionValue("__jfPauseCode") || getPausedCode() || "").trim();
		return !!(pc && isMemberUser(pc));
	} catch (e) {}
	return false;
}

function prefillVoucherBox(v) {
	try {
		var vi = document.getElementById("voucherInput");
		if (!vi) { return; }
		vi.value = v;
		window.__prefillVoucher = v;
		if (document.activeElement === vi && vi.select) { vi.select(); }
	} catch (e) { }
}

// Pre-fill the member login form from a remembered member username, using
// the stored password (sessionStorage), the cached last member form, or the
// history entry (if the user opted to remember it).
function prefillMemberFormFromName(name) {
	try {
		var n = String(name || "").trim();
		if (!n) { return; }
		var pw = "";
		// The sessionStorage password belongs to the last member login; only
		// use it when the form is for that same account. Otherwise it could
		// submit one member's password to another member's username.
		var loginName = "";
		try { loginName = String(memberLoginName() || "").trim(); } catch (e0) {}
		if (loginName && loginName.toLowerCase() === n.toLowerCase()) {
			try { pw = String(memberLoginPw() || ""); } catch (e) {}
		}
		if (!pw) {
			try {
				var mc = (typeof getCachedMemberForm === "function") ? getCachedMemberForm() : null;
				if (mc && mc.u && mc.p && String(mc.u).trim().toLowerCase() === n.toLowerCase()) { pw = String(mc.p); }
			} catch (eMC) {}
		}
		if (!pw) {
			try {
				var h = getVoucherHistory();
				for (var i = 0; i < h.length; i++) {
					if (h[i] && h[i].member && String(h[i].v || "").trim().toLowerCase() === n.toLowerCase() && h[i].pw) { pw = String(h[i].pw); break; }
				}
			} catch (e) {}
		}
		var body = document.getElementById("memberSectionBody");
		if (body) { body.style.display = "block"; }
		var mh = document.getElementById("memberSectionBodyHead");
		if (mh) { mh.setAttribute("aria-expanded", "true"); }
		var mu = document.getElementById("memberUsername");
		if (mu) { mu.value = n; }
		var mp = document.getElementById("memberPassword");
		if (mp) { mp.value = pw; }
	} catch (e) { }
}

// Fill the member form from the last successful member login cached in
// localStorage. Keeps the section collapsed unless asked to open it.
function prefillCachedMemberForm(openSection) {
	try {
		if (typeof showMemberSection !== "undefined" && !showMemberSection) { return false; }
		var mc = (typeof getCachedMemberForm === "function") ? getCachedMemberForm() : null;
		if (!mc || !mc.u) { return false; }
		var mu = document.getElementById("memberUsername");
		var mp = document.getElementById("memberPassword");
		if (!mu || !mp) { return false; }
		var curU = String(mu.value || "").trim();
		if (curU && curU.toLowerCase() !== String(mc.u).trim().toLowerCase()) { return false; }
		if (!curU) { mu.value = mc.u; }
		if (!mp.value && mc.p) { mp.value = String(mc.p); }
		if (openSection) {
			var body = document.getElementById("memberSectionBody");
			if (body) { body.style.display = "block"; }
			var head = document.getElementById("memberSectionBodyHead");
			if (head) { head.setAttribute("aria-expanded", "true"); }
		}
		return true;
	} catch (e) { return false; }
}

// A paused member account (its username recorded as the pause code):
// clear the voucher/pause state and pre-fill the member form from the
// remembered credentials. No auto-submit: the member stays on the
// login screen after a pause.
function resumeMemberFromPauseCode(name) {
	try { voucher = ""; window.currentVoucher = ""; } catch (e) {}
	try { removeActiveVoucher(); } catch (e) {}
	// Pre-fill the member form from the remembered credentials, but do
	// NOT auto-submit: the member stays on the login screen after a
	// pause, and logs in manually (tap Login).
	try { prefillMemberFormFromName(name); } catch (e) {}
	try { removePausedFlag(); } catch (e) {}
	try { removeSessionValue("__jfPauseCode"); } catch (e) {}
	try { removeSessionValue("__jfPauseHold"); } catch (e) {}
}

function getSubmittedVoucher() {
	try { return String(sessionStorage.getItem("__jfSubmitted") || ""); } catch (e) { return ""; }
}

function clearSubmittedVoucher() {
	try { sessionStorage.removeItem("__jfSubmitted"); } catch (e) {}
}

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

function restoreSubmittedVoucher() {
	try {
		var sub = submittedVoucherForPage();
		if (!sub) { return ""; }

		voucher = sub;
		window.__adoptedPre = sub;
		window.__voucherTouched = true;
		try { if ($("#voucherInput").length > 0) { prefillVoucherBox(sub); } } catch (e) {}
		return sub;
	} catch (e) { return ""; }
}

function loadSiteId() {

	if (window.__siteIdPromise) { return window.__siteIdPromise; }
	var __siteP = $.ajax({ type: "GET", url: "/data/site-id.txt?date=" + (new Date().getTime()), timeout: ROUTER_TIMEOUT })
		.done(function (data) {
			var m = String(data == null ? "" : data).replace(/[^A-Za-z0-9]/g, "");
			if (/^[A-Za-z0-9]{4,32}$/.test(m)) {
				try { siteIdSuffix = m.toUpperCase(); } catch (e) {}

			__histBlocked = false;
			__siteIdFallback = false;
			try { __diag.siteId = "ok"; } catch (e) {}
			adoptScopedVoucher(true);
			try {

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

function setBootText(t) {
	$("#bootText").text(t);
}

function hideBoot() {
	if (bootDone) { return; }
	bootDone = true;
	try { __diag.bootTotalMs = Date.now() - __diag.t0; } catch (e) {}
	$("#app").attr("style", "display: block");
	try { $("#bootLoader").addClass("boot-fade"); } catch (e) {}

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

function timedStep(label, promise, soft) {
	return promise;
}

function boot() {
	try { startRouterWatch(); } catch (eWatch) {}
	try { bootDone = false; } catch (e) {}
	try { __diag.t0 = Date.now(); } catch (e) {}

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

	try { adoptScopedVoucher(false); } catch (e) {}

	try { restoreSubmittedVoucher(); } catch (e) {}

	if (getReLoginFlag() == '1' && !getPauseMarkerPending()) {
		removeReLoginFlag();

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
				// If the auto login cannot start (for example the router is still
				// busy after boot), leave the loading screen instead of waiting forever.
				setTimeout(function () {
					if (bootDone) { return; }
					try { render("login"); } catch (eRL) {}
					try { hideBoot(); } catch (eRL2) {}
				}, 6000);
			}, 500);
		};

		setTimeout(goReLogin, 9000);
		try {
			var siteP = loadSiteId();
			if (siteP && siteP.always) { siteP.always(function () { try { window.__siteIdLoaded = true; } catch (e) {} goReLogin(); }); } else { window.__siteIdLoaded = true; goReLogin(); }
		} catch (e) { goReLogin(); }

		try { loadRates(); } catch (e) {}
		return;
	}

	try { if (getReLoginFlag() == '1') { removeReLoginFlag(); } } catch (e) {}
	try { if (!window.__siteIdLoaded) { loadSiteId(); } } catch (e) {}
	try { adoptScopedVoucher(false); } catch (e) {}

	var bootStateKnown = false;
	setTimeout(function () {
		if (bootStateKnown) { hideBoot(); return; }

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
		// The background pause probe can finish before this runs and paint the
		// paused view; never let the already-resolved "login" overwrite it.
		var finalState = state;
		try { if (state == "login" && window.__pauseMarker) { finalState = "paused"; } } catch (ePM2) {}
		render(finalState);

		try { startLiveSync(); } catch (eLS) {}
		try { hideBoot(); } catch (eHB) {}
		try { timedStep("Loading Wi-Fi rates", loadRates(), true); } catch (e) {}
		if (finalState == "login") {
			// Wait for the background pause probe before any auto-login.
			var startResume = function () { try { timedStep("Checking session", resumeSession(), true); } catch (e) {} };
			if (window.__earlyPauseProbe && window.__earlyPauseProbe.done) {
				window.__earlyPauseProbe.done(function (probeRes) { if (probeRes !== "unknown" || memberPausePending()) { startResume(); } });
			} else { startResume(); }
		} else if (finalState != "paused") {
			try { timedStep("Loading session", showValidity(), true); } catch (e) {}
			try { timedStep("Checking voucher", validateStatusVoucher(), true); } catch (e) {}
		}
	});
}

function parseStatusFacts(html) {
	var facts = { voucher: "", sessiontime: "" };
	try {
		var doc = new DOMParser().parseFromString(String(html), "text/html");

		try {
			var cvEl = doc.getElementById("curV");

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

	probeStatus(0);
	function probeStatus(attempt) {
	$.ajax({ type: "GET", url: "/status", timeout: ROUTER_TIMEOUT }).done(function (data) {
		var html = String(data);
		if (html.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) {

			// Draw the login view now. The pause probe runs in the background
			// and switches to the paused view if it finds a valid marker.
			var earlyPause = $.Deferred();
			try { window.__earlyPauseProbe = earlyPause; } catch (eEP) {}
			d.resolve("login");
			probePauseState().done(function (res) {
				var m = res && res.marker;
				var nowMs = (new Date()).getTime();
				// The MAC file is the router's own truth. Only the shared code
				// index may outlive the code, so the phone clock rejects just
				// that, after a grace for clock/timezone skew (see store.js).
				var indexExpired = pauseIndexClockExpired(m);
				if (indexExpired) { m = null; }
				var pending = getPauseMarkerPending();

				var hasLoginErr = false;
				try {
					hasLoginErr = !!(String(typeof loginError !== "undefined" && loginError ? loginError : "").trim()
						|| String(typeof loginErrorOrig !== "undefined" && loginErrorOrig ? loginErrorOrig : "").trim());
				} catch (eLE) {}
				if (m && !hasLoginErr) {
					try { window.__pauseMarker = m; } catch (e) {}
					try { savePauseCache(m); } catch (eSC) {}
					try { window.__pauseProbeUnknown = false; } catch (ePU) {}
					try { if (STATE === "login") { render("paused"); } } catch (ePV) {}
					try { earlyPause.resolve("paused"); } catch (ePR) {}
					return;
				}
				try { window.__pauseMarker = null; } catch (e) {}
				if (res && res.unknown && !hasLoginErr) {
					try { window.__pauseProbeUnknown = true; } catch (ePU2) {}
					var cached = null;
					try { cached = getPauseCache(); } catch (eGC) {}
					var cachedOk = !!(cached && !(cached.validUntil && cached.validUntil.getTime() + 12 * 3600 * 1000 <= nowMs));
					try { if (cachedOk && typeof routerIsBlocked === "function" && !routerIsBlocked()) {} else { cachedOk = false; } } catch (eRB) { cachedOk = false; }
					if (cachedOk) {
						try { window.__pauseMarker = cached; } catch (eCM) {}
						try { if (STATE === "login") { render("paused"); } } catch (ePV2) {}
						try { earlyPause.resolve("paused"); } catch (ePR3) {}
						return;
					}
					try { earlyPause.resolve("unknown"); } catch (ePR4) {}
					return;
				}
				try { window.__pauseProbeUnknown = false; } catch (ePU3) {}
				if (pending && res && !res.unknown && !m) {
					try { window.__pauseExpired = true; } catch (e) {}
				}
				try { earlyPause.resolve("login"); } catch (ePR2) {}
			});
			return;
		} else {

			try { removePausedFlag(); } catch (e) {}
			try {
				var facts = parseStatusFacts(html);
				if (facts.voucher && isMemberUser(facts.voucher)) {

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

function resumeSession() {
	var d = $.Deferred();
	if (typeof STATE !== 'undefined' && STATE != "login") { d.resolve(); return d.promise(); }
	if (window.__pauseProbeUnknown) {
		// The MAC pause probe could not reach the router, but a member pause
		// is recorded locally in sessionStorage by pauseNow(). Resume it
		// (prefill only, no auto-login) before bailing out. Voucher auto-login
		// still stays off when the probe is unknown.
		try {
			if (memberPausePending()) {
				var pendingMember = String(getSessionValue("__jfPauseCode") || getPausedCode() || "").trim();
				if (pendingMember) { resumeMemberFromPauseCode(pendingMember); }
			}
		} catch (eUP) {}
		d.resolve();
		return d.promise();
	}

	var eh = String(loginError == null ? "" : loginError).toLowerCase();
	try {
		var eo = String(typeof loginErrorOrig !== "undefined" && loginErrorOrig != null ? loginErrorOrig : "").toLowerCase();
		if (eo && eo !== eh) { eh = eh ? (eh + " || " + eo) : eo; }
	} catch (e3) { }

	var em = eh.replace(/\+/g, " ");

	if (eh != "") {

		var resumePending = false;
		try { resumePending = (getSessionValue("__resumePending") == "1"); } catch (e) {}
		if (!resumePending) { removePausedFlag(); }
		try { removeSessionValue("__resumePending"); } catch (e) {}
		try { markAutoLoginTried(); } catch (e) {}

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
			|| em.indexOf("device limit") !== -1
			|| em.indexOf("still being checked") !== -1
			|| em.indexOf("sessions are allowed") !== -1
			|| em.indexOf("session limit reached") !== -1);
		if (inUse) {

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
				try { if (window.__inuseRetryTimer) { clearTimeout(window.__inuseRetryTimer); } } catch (eT0) {}
				window.__inuseRetryTimer = setTimeout(function () {
					window.__inuseRetryTimer = null;
					try {
						if (typeof autoLoginAllowed === "function" && !autoLoginAllowed()) { return; }
						if (typeof STATE !== "undefined" && STATE !== "login") { return; }
						try { clearAutoLoginTried(); } catch (e) {}
						doLogin();
					} catch (e) {}
				}, 10000);
			}
		} else if (em.indexOf("uptime limit") !== -1 || em.indexOf("uptime-limit") !== -1 || em.indexOf("traffic limit") !== -1 || em.indexOf("traffic-limit") !== -1 || em.indexOf("time has all been used") !== -1 || em.indexOf("traffic has all been used") !== -1) {

			var spentVoucher = voucher;
			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}

			$.toast({ title: 'Expired', content: (spentVoucher ? ("Your " + spentVoucher + " time has all been used") : "This code has used up all its time"), type: 'error', delay: 5000 });
		} else if (em.indexOf("invalid username or password") !== -1 || em.indexOf("invalid-username") !== -1 || em.indexOf("wrong password") !== -1 || em.indexOf("not recognized") !== -1) {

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
					if (mpw) { mpw.value = ""; }
					if (mpw && mpw.focus) { mpw.focus(); }
				} catch (eMR) {}

				try { sessionStorage.removeItem("__jfMemberPw"); } catch (eMR2) {}
				try { if (typeof clearCachedMemberForm === "function") { clearCachedMemberForm(); } } catch (eMR3) {}
				d.resolve();
				return d.promise();
			}

			if (!voucher) { try { var __sub = getSubmittedVoucher(); if (__sub) { voucher = __sub; } } catch (eSV) {} }
			// A fresh purchase keeps its own code in __jfPurchaseCode; use it as
			// the fallback when the submitted voucher was lost on reload.
			try {
				if (!voucher) {
					var __pc0 = String(getSessionValue("__jfPurchaseCode") || "").trim();
					if (__pc0) { voucher = __pc0; }
				}
			} catch (ePCF) {}
			var purchaseLogin = false;
			try { purchaseLogin = (getSessionValue("__jfPurchaseLogin") == "1"); } catch (ePL) {}
			var purchaseCode = "";
			try { purchaseCode = String(getSessionValue("__jfPurchaseCode") || "").trim(); } catch (ePC0) {}
			// Only treat this as a fresh purchase when the code being tried is
			// the one that was just bought. A different (truly invalid) code
			// must fall through to the normal "Invalid voucher" message.
			if (purchaseLogin && (purchaseCode === "" || String(voucher || "").trim() === purchaseCode)) {
				if (purchaseCode && !voucher) { voucher = purchaseCode; }
				// A fresh code from INSERT COIN may not be usable on the first
				// login right after purchase. Retry it twice before giving up.
				var purchaseRetry = 0;
				try { purchaseRetry = parseInt(getSessionValue("__jfPurchaseRetry") || "0", 10); } catch (ePR) {}
				if (!isFinite(purchaseRetry) || purchaseRetry < 0) { purchaseRetry = 0; }
				if (purchaseRetry < 2) {
					try { setSessionValue("__jfPurchaseRetry", String(purchaseRetry + 1)); } catch (ePR2) {}
					try { prefillVoucherBox(voucher); } catch (ePB) {}
					$.toast({ title: 'Verifying code', content: "Trying your new code again…", type: 'info', delay: 5000 });
					var retryPurchaseLogin = function () {
						try {
							// The user may have typed a different code, or the router may
							// be offline now. In that case, stop this purchase retry.
							var nowCode = String($('#voucherInput').val() || voucher || getSubmittedVoucher() || "").trim();
							if (purchaseCode && nowCode && nowCode !== purchaseCode) { return; }
							if (typeof routerIsOffline === "function" && routerIsOffline()) {
								try { $.toast({ title: 'Code not ready', content: "The code was created, but the router is not ready yet. Tap CONNECT to try again", type: 'error', delay: 8000 }); } catch (eT2) {}
								return;
							}
						} catch (eG) {}
						if (typeof autoLoginAllowed === "function" && !autoLoginAllowed()) { return; }
						if (typeof STATE !== "undefined" && STATE !== "login") { return; }
						try { clearAutoLoginTried(); } catch (eC) {}
						var __retryCode = String(voucher || purchaseCode || "").trim();
						if (__retryCode) {
							try { voucher = __retryCode; } catch (e) {}
							try { window.voucher = __retryCode; window.currentVoucher = __retryCode; } catch (eW) {}
						}
						try { $('#voucherInput').val(__retryCode); } catch (e) {}
						try { doLogin(); } catch (e2) { try { newLogin(); } catch (e3) {} }
					};
					try { if (window.__jfPurchaseRetryTimer) { clearTimeout(window.__jfPurchaseRetryTimer); } } catch (e) {}
					window.__jfPurchaseRetryTimer = setTimeout(retryPurchaseLogin, 5000);
					d.resolve();
					return d.promise();
				}
				try { prefillVoucherBox(voucher); } catch (ePB2) {}
				try { $.toast({ title: 'Code not ready', content: "The code was created, but the router is not ready yet. Tap CONNECT to try again", type: 'error', delay: 8000 }); } catch (eT) {}
				d.resolve();
				return d.promise();
			}

			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}

			$.toast({ title: 'Invalid voucher', content: "That code is not valid, please check it and try again", type: 'error', delay: 6000 });
		} else if (em.indexOf("this mac address is not yours") !== -1 || em.indexOf("not allowed to log in from this mac") !== -1 || em.indexOf("not valid on this device") !== -1 || em.indexOf("is not registered") !== -1) {

			removeActiveVoucher();
			voucher = "";
			try { removePausedFlag(); } catch (e) {}

			$.toast({ title: 'Wrong device', content: "This code is tied to another device and cannot be used here", type: 'error', delay: 6000 });
		} else if ((function () {

			var S = ["internal error", "configuration error", "not logged in",
				"no more free addresses", "shutting down", "challenge response",
				"radius", "did not respond", "not allowed", "invalid parameters"];
			for (var i = 0; i < S.length; i++) { if (em.indexOf(S[i]) !== -1) { return true; } }
			return false;
		})()) {
			$.toast({ title: 'Cannot connect', content: "The Wi-Fi could not check your code just now. Please tap CONNECT again in a moment", type: 'warning', delay: 6000 });
		} else {

			try {
				var raw = eh.split(" || ")[0];
				if (raw.length > 90) { raw = raw.substring(0, 90) + "..."; }
			} catch (e) { var raw = ""; }
			$.toast({ title: 'Cannot connect', content: "The Wi-Fi said: " + (raw || "unknown error") + ". Please tap CONNECT again", type: 'warning', delay: 9000 });
		}
		d.resolve();
		return d.promise();
	}

	try {
		if (window.__pauseExpired) {
			window.__pauseExpired = false;
			var dead = "";
			try { dead = String(getSessionValue("__jfPauseCode") || ""); } catch (e) {}
			if (!dead) {
				try {
					var deadLocal = getPausedCode();
					if (deadLocal && typeof isMemberUser === "function" && isMemberUser(deadLocal)) { dead = deadLocal; }
				} catch (eDL) {}
			}
			if (!dead) { try { dead = getActiveVoucher() || voucher || ""; } catch (e) {} }
			removePausedFlag();
			try { removeActiveVoucher(); } catch (e) {}
			voucher = "";
			if (dead && typeof isMemberUser === "function" && isMemberUser(dead)) {
				// A paused member account: resume it like the normal
				// pause-hold path, not with the voucher "time used up"
				// toast (which would print the username as a code).
				try { resumeMemberFromPauseCode(dead); } catch (e) {}
			} else if (dead) {
				// Do not put the expired code back in the voucher box. A router
				// that still has leftover uptime could otherwise accept it.
				try { prefillVoucherBox(""); } catch (e) {}
				try { $("#voucherInput").val(""); } catch (e) {}
				try { $.toast({ title: 'Expired', content: "This code has used up all its time", type: 'error', delay: 5000 }); } catch (e) {}
			}
			d.resolve();
			return d.promise();
		}
	} catch (e) {}

	try {
		if (autoLoginTried()) {
			d.resolve();
			return d.promise();
		}
	} catch (e) {}

	var pauseHeld = false;
	try { pauseHeld = (getSessionValue("__jfPauseHold") == "1"); } catch (e) {}
	if (getPausedFlag() == "1" || pauseHeld) {
		var pv = "";
		try { pv = String(getSessionValue("__jfPauseCode") || ""); } catch (e) {}
		if (!pv) {
			try {
				var gp = getPausedCode();
				if (gp && typeof isMemberUser === "function" && isMemberUser(gp)) { pv = gp; }
			} catch (eGP) {}
		}
		if (!pv) { try { pv = getActiveVoucher() || ""; } catch (e) {} }
		if (pv) {
			if (typeof isMemberUser === "function" && isMemberUser(pv)) {
				// A paused member account: prefill the member form from
				// the remembered credentials (no auto re-login).
				try { resumeMemberFromPauseCode(pv); } catch (e) {}
			} else {
				voucher = pv;
				try { prefillVoucherBox(pv); } catch (e) {}
			}
		}
		d.resolve();
		return d.promise();
	}
	if ($("#voucherInput").length > 0) {
		$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT })
		.done(function (data) {

			var str = String(data);

			var latePause = parsePauseMarker(str);
			if (latePause) {
				try {
					window.__pauseMarker = latePause;
					savePauseCache(latePause);
					render("paused");
				} catch (e) {}
				d.resolve();
				return;
			}

			if (str.length > 300 || str.indexOf("<") >= 0) {
				d.resolve();
				return;
			}
			var hash = str.lastIndexOf("#");
			var fileVoucher = (hash < 0 ? str : str.slice(0, hash)).trim();
			var validUntil = hash < 0 ? null : parseValidity(str.slice(hash + 1));

			if (isMemberUser(fileVoucher)) {
				d.resolve();
				return;
			}

				if (fileVoucher == "" || validUntil == null || validUntil.getTime() < new Date().getTime()) {
					removeActiveVoucher();
					dropStaleValidityFor(voucher || fileVoucher);
					d.resolve();
					return;
				}

			if (!window.__voucherTouched && !(typeof insertingCoin !== 'undefined' && insertingCoin) && !isMemberUser(fileVoucher)) {
				voucher = fileVoucher;
				prefillVoucherBox(voucher);
			}
				try { markAutoLoginTried(); } catch (e) {}

				try { if (getSessionValue("__jfPurchaseLogin") == "1" && autoLoginAllowed()) { removeSessionValue("__jfPurchaseLogin"); removeSessionValue("__jfPurchaseRetry"); removeSessionValue("__jfPurchaseCode"); } } catch (ePA) {}
				if (autoLoginAllowed()) { queueAutoLogin(function () { $("#connectBtn").click(); }); }
			})
			.always(function () { d.resolve(); });
	} else {
		d.resolve();
	}
	return d.promise();
}

function statusRecordIsOrphan(str, fv) {
	try {
		if (isMemberUser(fv)) { return true; }
		var m = parsePauseMarker(str);
		if (m) {
			// A frozen marker has no clock deadline; the router keeps it until
			// RESUME. Only a legacy absolute-until marker can clock-expire.
			if (m.pausedSecs != null) { return false; }
			if (!m.noExpiry && (!m.validUntil || m.validUntil.getTime() < new Date().getTime())) { return true; }
			return false;
		}
		var hash = String(str || "").lastIndexOf("#");
		var raw = hash < 0 ? "" : String(str).slice(hash + 1).trim();
		if (raw === "none") { return false; }
		var t = hash < 0 ? null : parseValidity(raw);
		if (t == null || t.getTime() < new Date().getTime()) { return true; }
		return false;
	} catch (e) { return false; }
}

function validateStatusVoucher() {
	var d = $.Deferred();

	if (getPausedFlag() == "1") { d.resolve(); return d.promise(); }
	$.ajax({ type: "GET", url: "/data/" + macNoColon() + ".txt?query=" + new Date().getTime(), timeout: ROUTER_TIMEOUT })
	.done(function (data) {
		try {
			var str = String(data);

			if (str.length > 300 || str.indexOf("<") >= 0) { d.resolve(); return; }
			if (!str.trim()) { d.resolve(); return; }
			var hash = str.lastIndexOf("#");
			var fv = (hash < 0 ? str : str.slice(0, hash)).trim();
			if (fv && fv !== voucher) {
				removeVouchValue(fv, "remain");
				removeVouchValue(fv, "tempValidity");
				removeVouchValue(fv, "validity");
			}
			if (statusRecordIsOrphan(str, fv)) {
				removeActiveVoucher();
				dropStaleValidityFor(voucher || fv);
				renderExpiration("-");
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

			if (String(data == null ? "" : data).length > 300) {
				if (renderValidityFromSession() || fallbackValidity()) { d.resolve(); } else { d.reject(); }
				return;
			}
		var str = String(data);
		if (!str.trim()) {
			removeActiveVoucher();
			dropStaleValidityFor(voucher);
			renderExpiration("-");
			d.resolve();
			return;
		}
		if (isStaleDataRecord(str, voucher)) {
			dropStaleValidityFor(voucher);
			removeActiveVoucher();
			renderExpiration("-");
			d.resolve();
			return;
		}
		var hash = str.lastIndexOf("#");
		var fileVoucher = (hash < 0 ? str : str.slice(0, hash)).trim();
		var t = hash < 0 ? null : parseValidity(str.slice(hash + 1));

		if (hash >= 0 && str.slice(hash + 1).trim() === "none" && (!voucher || fileVoucher === voucher)) {
			try { setVouchValue(voucher, "validity", "none"); } catch (e4) {}
			renderExpiration("No expiry");
			d.resolve();
			return;
		}
		if (t == null) {

			if (renderValidityFromSession()) { d.resolve(); return; }
			renderExpiration("No expiry");
			d.resolve();
			return;
		}

		var ours = (!fileVoucher || !voucher || fileVoucher === voucher);
		if (!ours || t.getTime() < new Date().getTime()) {
			// The data file no longer belongs to this code. Drop the cached
			// validity so it cannot paint a countdown that the router does not have.
			dropStaleValidityFor(voucher);
			removeActiveVoucher();
			renderExpiration("-");
			d.resolve();
			return;
		}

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

			if (renderValidityFromSession() || fallbackValidity()) { d.resolve(); } else { d.reject(); } });
	return d.promise();
}

function newLogin() {
	location.reload();
}

function resumePaused() {
	try { if (typeof routerIsOffline === "function" && routerIsOffline()) { return; } } catch (eR) {}
	if (typeof routerSiteGuard === "function") {
		routerSiteGuard(function () { try { resumePausedNow(); } catch (e) {} });
		return;
	}
	resumePausedNow();
}

function resumePausedNow() {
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
	try { if (typeof routerIsOffline === "function" && routerIsOffline()) { return; } } catch (eR) {}
	if (typeof routerSiteGuard === "function") {
		routerSiteGuard(function () { try { pauseNow(); } catch (e) {} });
		return;
	}
	pauseNow();
}

function pauseNow() {
	var vc = voucher || getActiveVoucher();
	var isMember = !!window.__memberName;
	try { if (!isMember && typeof memberLoginName === "function" && memberLoginName()) { isMember = true; } } catch (e) {}
	try { if (!isMember && vc && typeof isMemberUser === "function" && isMemberUser(vc)) { isMember = true; } } catch (e) {}
	try { window.__pauseActionBusy = true; } catch (e) {}

	window.__coinInsertLive = false;
	paintCoinLiveNote();
	try { if (window.__logoutTimer) { clearTimeout(window.__logoutTimer); window.__logoutTimer = null; } } catch (e) {}
	if (!isMember) {
		setPausedFlag();
		try { setPausedCode(vc); } catch (ePC) {}

		try {
			setSessionValue("__jfPauseCode", String(vc || ""));
			setSessionValue("__jfPauseHold", "1");
		} catch (e) {}
	}

	try { clearInterval(timer); timer = null; } catch (e) {}
	try { if (currentCheckCoinXhr) { currentCheckCoinXhr.abort(); currentCheckCoinXhr = null; } } catch (e) {}
	try { if (currentTopUpXhr) { currentTopUpXhr.abort(); currentTopUpXhr = null; } } catch (e) {}
	try { if (currentUseVoucherXhr) { currentUseVoucherXhr.abort(); currentUseVoucherXhr = null; } } catch (e) {}

	topUpGen++;

	try { if (window.remainingTimer) { clearInterval(window.remainingTimer); window.remainingTimer = null; } } catch (e) {}
	try { sfxStopLoop(); } catch (e) {}
	try { window.__useVoucherBusy = false; } catch (e) {}
	if (totalCoinReceived > 0) {
		totalCoinReceived = 0;
		try { $.toast({ title: 'Coins not processed', content: 'Your inserted coins were not used. Tap INSERT COIN to try again.', type: 'warning', delay: 5000 }); } catch (e) {}
	}
	insertingCoin = false;

	try { releaseCoinSlot(function () {}); } catch (e) {}
	try { window.__cancelVoucher = ""; } catch (e) {}

	window.__internalNav = true;

	var pausedOut = false;
	var leaveForLogin = function () {
		if (pausedOut) { return; }
		pausedOut = true;
		try { window.location.replace("login"); } catch (e) { location.reload(); }
	};
	if (isMember) {
		// Accounts have no pause marker (OnLogout skips them: no session
		// record), so probing for one can never confirm and always lands
		// in failPause's misleading "session still active" toast. For a
		// member the logout itself is the pause; just go to login.
		// Record the member username as the pause code so the login view
		// prefills the member form (username + password) and the member taps
		// Login manually instead of leaving the login screen empty.
		var mname = "";
		try { mname = window.__memberName || memberLoginName() || ""; } catch (e) {}
		if (!mname && vc && typeof isMemberUser === "function" && isMemberUser(vc)) { mname = vc; }
		if (mname) {
			try { setPausedFlag(); } catch (e) {}
			try { setPausedCode(mname); } catch (e) {}
			try { setSessionValue("__jfPauseCode", mname); } catch (e) {}
			try { setSessionValue("__jfPauseHold", "1"); } catch (e) {}
		}
		setTimeout(function () { leaveForLogin(); }, 5000);
		try {
			fetch(document.logout.action, { method: "GET", cache: "no-store", credentials: "same-origin" })
				.then(function () { leaveForLogin(); })
				.catch(function () { leaveForLogin(); });
		} catch (e) { leaveForLogin(); }
		return;
	}
	var failPause = function () {
		if (pausedOut) { return; }
		pausedOut = true;
		window.__internalNav = false;
		try { window.__pauseActionBusy = false; } catch (eB) {}
		try { removePausedFlag(); } catch (eF) {}
		try { $.toast({ title: "Pause failed", content: "Your session is still active. Check the connection and tap PAUSE again.", type: "error", delay: 6000 }); } catch (eT) {}
		setTimeout(function () { try { window.location.replace("status"); } catch (e1) { location.reload(); } }, 1800);
	};
	var hardTimeout = setTimeout(function () { failPause(); }, 15000);
	var confirmPause = function (triesLeft) {
		probePauseState().done(function (res) {
			var m = res && res.marker;
			var nowMs = (new Date()).getTime();
			var idxExpired = pauseIndexClockExpired(m);
			if (m && !idxExpired) {
				clearTimeout(hardTimeout);
				try { window.__pauseMarker = m; } catch (eM) {}
				try { savePauseCache(m); } catch (eSC) {}
				leaveForLogin();
				return;
			}
			if (triesLeft > 0) {
				setTimeout(function () {
					try {
						fetch(document.logout.action, { method: "GET", cache: "no-store", credentials: "same-origin" })
							.then(function () { confirmPause(triesLeft - 1); })
							.catch(function () { confirmPause(triesLeft - 1); });
					} catch (e2) { confirmPause(triesLeft - 1); }
				}, 600);
				return;
			}
			clearTimeout(hardTimeout);
			failPause();
		});
	};
	try {
		fetch(document.logout.action, { method: "GET", cache: "no-store", credentials: "same-origin" })
			.then(function () { confirmPause(1); })
			.catch(function () { confirmPause(1); });
	} catch (e) { confirmPause(1); }
}
