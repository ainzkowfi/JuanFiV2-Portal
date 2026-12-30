function validateSettings(obj) {
	var p = [];
	if (!obj || typeof obj !== "object" || Array.isArray(obj)) { return ["settings.json must be a JSON object"]; }
	function wantBool(k) { if (k in obj && typeof obj[k] !== "boolean") { p.push(k + " must be true or false"); } }
	function wantStr(k) { if (k in obj && typeof obj[k] !== "string") { p.push(k + " must be a string"); } }
	wantBool("isMultiVendo"); wantBool("showMemberSection");
	wantBool("macAsVoucherCode");
	wantStr("brandHeaderHtml"); wantStr("footerSocialUrl"); wantStr("footerSocialLabel");
	wantStr("footerSocialIcon"); wantStr("currency"); wantStr("vendorIpAddress");
	if ("multiVendoOption" in obj && [0, 1, 2].indexOf(obj.multiVendoOption) === -1) {
		p.push("multiVendoOption must be 0, 1 or 2");
	}
	if ("multiVendoAddresses" in obj) {
		if (!Array.isArray(obj.multiVendoAddresses)) {
			p.push("multiVendoAddresses must be an array");
		} else {
			obj.multiVendoAddresses.forEach(function (v, i) {
				var at = "multiVendoAddresses[" + i + "]";
				if (!v || typeof v !== "object" || Array.isArray(v)) { p.push(at + " must be an object"); return; }
				if (typeof v.vendoIp !== "string" || !v.vendoIp) { p.push(at + ".vendoIp is required"); }
				if (obj.multiVendoOption === 1 && (typeof v.hotspotAddress !== "string" || !v.hotspotAddress)) {
					p.push(at + ".hotspotAddress is required when multiVendoOption is 1");
				}
				if (obj.multiVendoOption === 2 && (typeof v.interfaceName !== "string" || !v.interfaceName)) {
					p.push(at + ".interfaceName is required when multiVendoOption is 2");
				}
			});
		}
	}
	if (obj.isMultiVendo === true && (!Array.isArray(obj.multiVendoAddresses) || !obj.multiVendoAddresses.length)) {
		p.push("isMultiVendo is true but multiVendoAddresses is empty");
	}
	if (typeof obj.currency === "string" && obj.currency === "") { p.push("currency must not be empty"); }
	return p;
}

function humanDuration(mins) {
	mins = parseInt(mins || 0, 10);
	if (mins <= 0) { return "-"; }
	if (mins < 60) { return mins + (mins == 1 ? " min" : " mins"); }

	var d = Math.floor(mins / 1440);
	var h = Math.floor(mins % 1440 / 60);
	var m = mins % 60;
	var parts = [];
	if (d) { parts.push(d + (d == 1 ? " day" : " days")); }
	if (h) { parts.push(h + (h == 1 ? " hour" : " hours")); }
	if (m) { parts.push(m + (m == 1 ? " min" : " mins")); }
	return parts.join(" ");
}

function parseRatesBody(text) {
	var rows = String(text == null ? "" : text).replace(/\r/g, "").split(/\||\n|;/);
	var out = [];
	for (var i = 0; i < rows.length; i++) {
		var row = rows[i].replace(/^\s+|\s+$/g, "");
		if (row == "") { continue; }
		var c = row.split("#");
		if (c.length < 4 || String(c[0]).replace(/^\s+|\s+$/g, "") == "") { continue; }
		out.push(c);
	}
	return out;
}

function ratesCanonical(rows) {
	return rows.map(function (r) {
		return r.map(function (c) { return String(c == null ? "" : c).trim(); }).join('#');
	}).join('|');
}

function escHtml(s) {
	return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function rateDisplay(raw, priceHint) {
	var t = String(raw == null ? "" : raw).trim();
	var m = t.match(/(\d+(?:\.\d+)?)/);
	if (m) { try { return currencySym + new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 }).format(parseFloat(m[1])); } catch (e) {} return currencySym + m[1]; }
	if (priceHint != null && String(priceHint).trim() != "") { return rateDisplay(String(priceHint)); }
	return t;
}

var ROS_MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseValidity(raw) {
	raw = String(raw == null ? "" : raw).trim();
	if (raw.length == 0) { return null; }
	var now = new Date();
	var m, nowMs = now.getTime(), hh, mi, ss, mo, dd, y;
	m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(raw);
	if (m) {
		hh = parseInt(m[4], 10); mi = parseInt(m[5], 10); ss = parseInt(m[6] || 0, 10);
		if (hh > 23 || mi > 59 || ss > 59) { return null; }
		return parsedDate(new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), hh, mi, ss).getTime());
	}
	m = /^([A-Za-z]{3})\/(\d{1,2})(?:\/(\d{4}))?[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(raw);
	if (m) {
		mo = ROS_MONTHS[m[1].toLowerCase()];
		if (mo == null) { return null; }
		dd = parseInt(m[2], 10); hh = parseInt(m[4], 10); mi = parseInt(m[5], 10); ss = parseInt(m[6] || 0, 10);
		if (dd < 1 || dd > 31 || hh > 23 || mi > 59 || ss > 59) { return null; }
		if (m[3]) { return parsedDate(new Date(parseInt(m[3], 10), mo, dd, hh, mi, ss).getTime()); }

		var best = null, bestDist = Infinity;
		for (y = now.getFullYear() - 1; y <= now.getFullYear() + 1; y++) {
			var at = new Date(y, mo, dd, hh, mi, ss).getTime();
			var dist = Math.abs(at - nowMs);
			if (dist < bestDist) { bestDist = dist; best = at; }
		}
		return parsedDate(best);
	}

	m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
	if (m) {
		hh = parseInt(m[1], 10); mi = parseInt(m[2], 10); ss = parseInt(m[3] || 0, 10);
		if (hh > 23 || mi > 59 || ss > 59) { return null; }
		return parsedDate(new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mi, ss).getTime());
	}
	return parsedDate(Date.parse(raw));
}
function parsedDate(ms) {
	var d = new Date(ms);
	return (d instanceof Date && isFinite(d.getTime())) ? d : null;
}

var EXPIRY_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Short expiry text for the narrow status meta row: at most two words.
// Same day -> "10:45 PM"; another day -> "Dec 31"; past -> "Expired".
function expiryShortText(t, now) {
	var T = (t instanceof Date) ? t : new Date(t);
	if (!isFinite(T.getTime())) { return "-"; }
	var N = now ? ((now instanceof Date) ? now : new Date(now)) : new Date();
	if (T.getTime() - N.getTime() <= 0) { return "Expired"; }
	if (T.getFullYear() === N.getFullYear() && T.getMonth() === N.getMonth() && T.getDate() === N.getDate()) {
		var h = T.getHours(), m = T.getMinutes();
		var ap = (h < 12) ? "AM" : "PM";
		var h12 = h % 12;
		if (h12 === 0) { h12 = 12; }
		return h12 + ":" + (m < 10 ? "0" : "") + m + " " + ap;
	}
	return EXPIRY_MONTHS[T.getMonth()] + " " + T.getDate();
}

function isRouterPortalHtml(html) {
	var s = String(html == null ? "" : html);
	if (s.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) { return true; }

	if (s.indexOf("Voucher Hotspot - Status") >= 0 && s.indexOf('id="curV"') >= 0) { return true; }

	if (s.indexOf('id="view-paused"') >= 0 && s.indexOf("assets/js/core.js") >= 0) { return true; }
	return false;
}

function secondsToDhms(seconds) {
	seconds = Number(seconds);
	if (!isFinite(seconds) || seconds <= 0) { return "-"; }
	seconds = Math.max(0, seconds);
	var mins = Math.floor(seconds / 60);
	if (mins < 1) { return "less than a minute"; }
	if (mins < 60) { return mins + (mins == 1 ? " min" : " mins"); }
	var hours = Math.floor(mins / 60);
	var remMins = mins % 60;
	if (hours < 48) {
		var hTxt = hours + (hours == 1 ? " hour" : " hours");
		if (remMins == 0) { return hTxt; }
		return hTxt + " and " + remMins + (remMins == 1 ? " min" : " mins");
	}
	var days = Math.floor(hours / 24);
	var remHours = hours % 24;
	var dTxt = days + (days == 1 ? " day" : " days");
	if (remHours == 0) { return dTxt; }
	return dTxt + " and " + remHours + (remHours == 1 ? " hour" : " hours");
}
