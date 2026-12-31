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

	document.cookie = name + '=; Max-Age=-99999999; path=/';
}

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
	// A member username stored here by mistake must never be resumed as a
	// voucher code; purge it as soon as it is recognized as a member.
	try { if (v && typeof isMemberUser === "function" && isMemberUser(v)) { removeActiveVoucher(); return ""; } } catch (e) {}
	try {
		var ts = getStorageValue(scopedKey('activeVoucher_ts'));
		var age = Date.now() - parseInt(ts, 10);
		if (v && !ts) {

			setStorageValue(scopedKey('activeVoucher_ts'), String(Date.now()));
		} else if (v && isFinite(age) && age > 7*24*60*60*1000) {
			removeActiveVoucher();
			return "";
		} else if (v && ts && !isFinite(age)) {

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

		if (prev !== v || !ts || (Date.now() - parseInt(ts, 10)) > 60000) {
			setStorageValue(scopedKey('activeVoucher_ts'), String(Date.now()));
			setStorageValue(k, v);
		}
	} catch(e){}
	return v;
}

function removeActiveVoucher() { try { removeStorageValue(scopedKey('activeVoucher_ts')); } catch(e){} return removeStorageValue(scopedKey('activeVoucher')); }

function adoptScopedVoucher(fill) {
	try {

		// A delete is logged in or out by the router with a live status page,
		// so never let the saved history hand a removed code back as active.
		var onStatus = false;
		try { onStatus = (typeof STATE !== "undefined" && STATE == "status"); } catch (eSt) {}
		var sv = onStatus ? "" : getActiveVoucher();
		if (!sv && !onStatus) {
			try {
				var hist = getVoucherHistory();

				if (hist) {
					for (var hi = 0; hi < hist.length; hi++) {
						if (hist[hi] && hist[hi].v && !hist[hi].member) { sv = String(hist[hi].v); break; }
					}
				}
			} catch (e2) { }
		}
		var sub = "";
		try {
			sub = submittedVoucherForPage();
			if (sub) { sv = sub; }
		} catch (e4) { }
		// On the status page the router is the only source of truth. Keep the
		// code shown on screen, but do not fill from saved history when the
		// router no longer knows this device.
		if (onStatus && !sub) { sv = ""; }
		if (!sv && !onStatus) { try { sv = window.__macPrefill || ""; } catch (e3) { } }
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

function siteScopeReady() { try { return typeof siteIdSuffix !== 'undefined' && !!siteIdSuffix; } catch (e) { return false; } }

function histBlocked() { if (__siteIdFallback) { return false; } return !!__histBlocked || !siteScopeReady(); }

function flushPendingHistory() {
	var q = __pendingHistPush; __pendingHistPush = [];
	for (var i = 0; i < q.length; i++) {
		try {
			var it = q[i];
			if (it && typeof it === "object" && it.member) { pushMemberHistory(it.v); }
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

		var t = parseInt(e.t, 10);
		if (!isFinite(t) || t <= 0 || now - t > ttlMs) { continue; }
		out.push(e);
	}
	var before = "";
	var after = "";
	try { before = JSON.stringify(list); after = JSON.stringify(out); } catch (e2) { return; }
	if (before !== after) { try { setStorageValue(scopedKey(base), after); } catch (e3) {} }
}

function pruneVoucherStore() {
	if (__vouchPruned || histBlocked()) { return; }
	__vouchPruned = true;
	try { pruneVoucherList('voucherHistory', VOUCH_HISTORY_MAX, VOUCH_HISTORY_TTL_MS); } catch (e) {}
	try { scrubMemberPasswords(); } catch (e) {}
}

function readJsonList(key) { pruneVoucherStore(); try { var v = JSON.parse(getStorageValue(scopedKey(key)) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }

function getVoucherHistory() { return histBlocked() ? [] : readJsonList('voucherHistory'); }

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

	// Latest entry for a name wins across both kinds: a member username must
	// not linger as a voucher-history entry (or vice versa).
	var h = getVoucherHistory().filter(function (e) { return !(e && String(e.v || "") === String(entry.v || "")); });
	h.unshift(entry);
	try { setStorageValue(scopedKey('voucherHistory'), JSON.stringify(h.slice(0, VOUCH_HISTORY_MAX))); } catch (e) {}
}

function pushVoucherHistory(vc) {
	vc = String(vc || "").trim();
	if (!vc) { return; }
	var m = "";
	try { m = String(window.mac || "").toUpperCase(); } catch (e2) {}
	recordHistoryEntry({ v: vc, t: Date.now(), m: m });
}

// History entries never keep a member password. Older entries are cleaned
// once after the site id loads; the last member login stays in memberForm.
function scrubMemberPasswords() {
	try {
		var raw = getStorageValue(scopedKey('voucherHistory'));
		if (!raw) { return; }
		var h = JSON.parse(raw);
		if (!(h instanceof Array)) { return; }
		var changed = false;
		for (var i = 0; i < h.length; i++) {
			if (h[i] && h[i].member && h[i].pw) { h[i].pw = ""; changed = true; }
		}
		if (changed) { setStorageValue(scopedKey('voucherHistory'), JSON.stringify(h)); }
	} catch (e) {}
}

function pushMemberHistory(name) {
	name = String(name || "").trim();
	if (!name) { return; }
	var m = "";
	try { m = String(window.mac || "").toUpperCase(); } catch (e2) {}
	recordHistoryEntry({ v: name, t: Date.now(), m: m, member: 1, pw: "" });
}

// Cache the last successful member login for the member form so it can be
// prefilled on a later login page (including after a pause or a new tab).
function memberFormCacheKey() { return scopedKey('memberForm'); }

function getCachedMemberForm() {
	try {
		var cur = venueScopeSuffix();
		var keys = [memberFormCacheKey()];
		if (cur !== 'ERROR_SITE_ID') { keys.push('memberForm_ERROR_SITE_ID'); }
		for (var i = 0; i < keys.length; i++) {
			var raw = getStorageValue(keys[i]);
			if (!raw) { continue; }
			var o = null;
			try { o = JSON.parse(raw); } catch (eP) { continue; }
			if (!o || typeof o !== 'object') { continue; }
			var site = String(o.site || '');
			if (site !== cur && site !== 'ERROR_SITE_ID') { continue; }
			var u = String(o.u || '').trim();
			if (!u) { continue; }
			var t = parseInt(o.t, 10);
			if (!isFinite(t) || t <= 0 || (Date.now() - t) > VOUCH_HISTORY_TTL_MS) { continue; }
			return { u: u, p: String(o.p || '') };
		}
		return null;
	} catch (e) { return null; }
}

function cacheMemberForm(name, pw) {
	try {
		var u = String(name || '').trim();
		if (!u) { return false; }
		var p = (pw == null) ? '' : String(pw);
		if (!p) {
			var old = getCachedMemberForm();
			if (old && old.u.toLowerCase() === u.toLowerCase()) { p = old.p; }
		}
		var cur = venueScopeSuffix();
		setStorageValue(memberFormCacheKey(), JSON.stringify({ u: u, p: p, t: Date.now(), site: cur }));
		if (cur !== 'ERROR_SITE_ID') {
			try { removeStorageValue('memberForm_ERROR_SITE_ID'); } catch (eF) {}
		}
		return true;
	} catch (e) { return false; }
}

function clearCachedMemberForm() {
	try { removeStorageValue(memberFormCacheKey()); } catch (e) {}
	try { removeStorageValue('memberForm_ERROR_SITE_ID'); } catch (e2) {}
}

function vKey(vc, suffix) { return (vc ? scopedKey(vc + suffix) : null); }

function getVouchValue(vc, suffix) { var k = vKey(vc, suffix); return k ? getStorageValue(k) : null; }

function setVouchValue(vc, suffix, val) { var k = vKey(vc, suffix); if (k) { setStorageValue(k, val); } }

function removeVouchValue(vc, suffix) { var k = vKey(vc, suffix); if (k) { removeStorageValue(k); } }

function getPausedFlag() { return getStorageValue(scopedKey('isPaused')); }

function setPausedFlag() {
	try { setStorageValue('jfPausedPending', "1"); } catch (e) {}
	return setStorageValue(scopedKey('isPaused'), "1");
}

function removePausedFlag() {
	try { removeStorageValue('jfPausedPending'); } catch (e) {}
	try { removeStorageValue('jfPausedCode'); } catch (e) {}
	try { removeSessionValue("__jfPauseToast"); removeSessionValue("__jfPauseCode"); removeSessionValue("__jfPauseHold"); } catch (e) {}
	return removeStorageValue(scopedKey('isPaused'));
}

function getPausedCode() {
	try { return String(getStorageValue('jfPausedCode') || ''); } catch (e) { return ""; }
}

function setPausedCode(v) {
	try { if (v) { setStorageValue('jfPausedCode', String(v)); } } catch (e) {}
}

function getPauseMarkerPending() {
	try { if (getStorageValue('jfPausedPending') == "1") { return true; } } catch (e) {}
	try { if (getPausedFlag() == "1") { return true; } } catch (e) {}
	try { if (getSessionValue("__jfPauseHold") == "1") { return true; } } catch (e) {}
	return false;
}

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
	// A frozen pause marker stores the seconds left at pause time. Older
	// markers stored the absolute valid-until date; keep reading those too.
	var pausedSecs = null;
	if (!noExpiry && /^\d+$/.test(raw)) {
		pausedSecs = parseInt(raw, 10);
		if (!isFinite(pausedSecs) || pausedSecs < 0) { pausedSecs = 0; }
	}
	var validUntil = (noExpiry || pausedSecs != null) ? null : parseValidity(raw);
	return { code: code, noExpiry: noExpiry, pausedSecs: pausedSecs, validUntil: validUntil, raw: s };
}

// A data file held after the user (or its validity scheduler) was removed.
// A normal record is "code#valid-until"; a pause marker is "code#paused#...".
// Anything else is stale and must not give the phone a countdown.
function isStaleDataRecord(str, code) {
	try {
		var s = String(str == null ? "" : str).trim();
		if (!s || s.length > 300 || s.indexOf("<") >= 0 || s === "not found") { return false; }
		if (s.indexOf("#paused#") === 0 || s.indexOf("#paused") === 0) { return false; }
		var hash = s.lastIndexOf("#");
		if (hash <= 0) { return true; }
		var fileCode = s.slice(0, hash).trim();
		if (code && fileCode.toLowerCase() !== String(code).toLowerCase()) { return true; }
		var raw = s.slice(hash + 1).trim();
		return raw !== "none" && parseValidity(raw) == null;
	} catch (e) { return false; }
}

function dropStaleValidityFor(code) {
	try { if (code) { removeVouchValue(code, "validity"); removeVouchValue(code, "tempValidity"); removeVouchValue(code, "remain"); } } catch (e) {}
}

// Only the shared code index can clock-expire a marker: the validity
// scheduler deletes that file at the true expiry, so its presence on the
// router is the truth. The phone clock (and its timezone) can be skewed
// against the router's, so reject an index marker only 12h past valid-until.
function pauseIndexClockExpired(m) {
	try { return !!(m && m.fromIndex && m.validUntil && (m.validUntil.getTime() + 12 * 3600 * 1000 <= Date.now())); } catch (e) { return false; }
}

function pauseCodeCandidates() {
	var out = [];
	function add(v) {
		v = String(v == null ? "" : v).trim();
		if (!v || v.length > 64) { return; }
		if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v)) { return; }
		try { if (isMemberUser(v)) { return; } } catch (e) {}
		for (var i = 0; i < out.length; i++) { if (out[i] === v) { return; } }
		out.push(v);
	}
	try { add(getSessionValue("__jfPauseCode")); } catch (e) {}
	try { add(getPausedCode()); } catch (e) {}
	try { add(getActiveVoucher()); } catch (e) {}
	// Before site-id.txt loads, scoped reads miss the real venue's keys;
	// also try the ERROR_SITE_ID scope stored values were written under.
	try { add(getStorageValue('activeVoucher_ERROR_SITE_ID')); } catch (e) {}
	try {
		var hist = getVoucherHistory();
		for (var hi = 0; hist && hi < hist.length && hi < 5; hi++) {
			if (hist[hi] && !hist[hi].member) { add(hist[hi].v); }
		}
	} catch (e) {}
	try { add(voucher); } catch (e) {}
	try { add($("#voucherInput").val()); } catch (e) {}
	return out;
}

function getReLoginFlag() { return getStorageValue('reLogin'); }

function setReLoginFlag() { return setStorageValue('reLogin', "1"); }

function removeReLoginFlag() { return removeStorageValue('reLogin'); }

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

function macNoColon() {
	return String(mac).split(":").join("");
}
