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

		var sv = getActiveVoucher();
		if (!sv) {
			try {
				var hist = getVoucherHistory();

				if (hist) {
					for (var hi = 0; hi < hist.length; hi++) {
						if (hist[hi] && hist[hi].v && !hist[hi].member) { sv = String(hist[hi].v); break; }
					}
				}
			} catch (e2) { }
		}
		if (!sv) { try { sv = window.__macPrefill || ""; } catch (e3) { } }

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

function siteScopeReady() { try { return typeof siteIdSuffix !== 'undefined' && !!siteIdSuffix; } catch (e) { return false; } }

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
	try { pruneVoucherList('voucherBank', VOUCH_BANK_MAX, VOUCH_BANK_TTL_MS); } catch (e) {}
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

	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}

	try { $("#voucherInput").val(vc); } catch (e) {}
	try { closeHistoryView(); } catch (e) {}
	try {
		if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(vc); }
		else { var ta = document.createElement('textarea'); ta.value = vc; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} document.body.removeChild(ta); }
	} catch (e) {}
	try { $.toast({ title: 'Copied', content: "Voucher copied to clipboard", type: 'success', delay: 2500 }); } catch (e) {}
}

function useHistoryMember(entry) {
	var name = String((entry && entry.v) || "").trim();
	if (!name) { return; }
	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	try { closeHistoryView(); } catch (e) {}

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

function getVoucherBank() { return histBlocked() ? [] : readJsonList('voucherBank'); }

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

	try { showHistoryView(); } catch (e) {}
}

function closeBankView() {
	try { document.getElementById('view-bank').style.display = "none"; } catch (e) {}
	window.__bankOpen = false;
	try { if (window.__bankOpener && document.contains(window.__bankOpener)) { window.__bankOpener.focus(); } window.__bankOpener = null; } catch (e) {}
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
	var validUntil = noExpiry ? null : parseValidity(raw);
	return { code: code, noExpiry: noExpiry, validUntil: validUntil, raw: s };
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

function wipePortalStorage() {
	var fixed = ["activeVoucher", "activeVoucher_ts", "isPaused", "jfPausedPending", "forceLogout",
		"redirectLogin", "ignoreSaveCode", "insertCoinRefreshed",
		"totalCoinReceived", "reLogin", "selectedVendo", "voucherHistory",
		"voucherBank", "pendingHistQueue", "lastUp", "lastDown"];
	var scopedBases = ["activeVoucher", "activeVoucher_ts", "isPaused", "reLogin", "selectedVendo", "voucherHistory", "voucherBank", "lastUp", "lastDown", "wifiRates"];

	var perVoucher = /^[A-Za-z0-9][A-Za-z0-9-]{2,31}(remain|tempValidity|validity)(_[^_]+)?$/;
	function isOurs(k) {
		if (fixed.indexOf(k) >= 0) { return true; }
		for (var b = 0; b < scopedBases.length; b++) {
			if (k === scopedBases[b] || k.indexOf(scopedBases[b] + "_") === 0) { return true; }
		}
		return perVoucher.test(k);
	}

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
