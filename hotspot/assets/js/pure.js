// Pure helpers extracted from core.js: no jQuery, DOM, storage or network
// access at load or call time (rateDisplay reads the global currencySym at
// call time, which core.js defines). Loaded before core.js by portal.html,
// and loadable directly by Node (mock-router/unit-test.js) so the parsing
// and validation logic that used to be browser-only verifiable is unit
// tested. Keep it that way: anything touching $/document/localStorage
// belongs in core.js, not here.

// settings.json shape check. A wrong-typed key used to be dropped in
// silence below, which is indistinguishable from a portal ignoring the file:
// "isMultiVendo": "true" (string) simply did nothing, and a vendo entry with no
// address surfaced only as a picker that would not connect. Returns readable
// problems; the values that are usable are still applied, and
// reportSettingsError() shows the first one.
function validateSettings(obj) {
	var p = [];
	if (!obj || typeof obj !== "object" || Array.isArray(obj)) { return ["settings.json must be a JSON object"]; }
	function wantBool(k) { if (k in obj && typeof obj[k] !== "boolean") { p.push(k + " must be true or false"); } }
	function wantStr(k) { if (k in obj && typeof obj[k] !== "string") { p.push(k + " must be a string"); } }
	wantBool("isMultiVendo"); wantBool("showMemberSection"); wantBool("showTrialLogin");
	wantBool("trialNoExtend"); wantBool("macAsVoucherCode"); wantBool("showConvertVoucher");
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
	// Was: var h = Math.floor(mins / 60); if (h < 24) return h + " hour(s)";
	// That floored and threw the remainder away, so a 90-minute rate sold as
	// "1 hour" and a 25-hour rate sold as "1 day". Carry the remainder down
	// through days, hours and minutes the same way paintRemainA11y() does.
	var d = Math.floor(mins / 1440);
	var h = Math.floor(mins % 1440 / 60);
	var m = mins % 60;
	var parts = [];
	if (d) { parts.push(d + (d == 1 ? " day" : " days")); }
	if (h) { parts.push(h + (h == 1 ? " hour" : " hours")); }
	if (m) { parts.push(m + (m == 1 ? " min" : " mins")); }
	return parts.join(" ");
}

// The vendo answers /getRates with its rates.data file: one rate per "|",
// fields split by "#" (name#price#minutes#validity#dataLimit#profile). The
// parser below mirrors the firmware's own split. A hand-edited copy of that
// file can come back with newlines between rows instead of pipes, so both are
// accepted rather than blanking the table over one stray line break.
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

// priceHint is the authoritative price column (rates.data field 1). The name
// normally already carries the number, so output is unchanged for every shipped
// row; the hint only rescues names that do not, e.g. "2-hour promo" scraping
// as 2 when the real price is 5.
// ponytail: kept the scrape rather than adding a column, so today's table is
// byte-identical and only the broken case changes.
function rateDisplay(raw, priceHint) {
	var t = String(raw == null ? "" : raw).trim();
	var m = t.match(/(\d+(?:\.\d+)?)/);
	if (m) { try { return currencySym + new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 }).format(parseFloat(m[1])); } catch (e) {} return currencySym + m[1]; }
	if (priceHint != null && String(priceHint).trim() != "") { return rateDisplay(String(priceHint)); }
	return t;
}

// The expiry a session file carries. RouterOS writes "nov/30 01:16:07" on
// ROS6 and "2026-11-30 01:16:07" on ROS7; neither is ISO 8601, and Safari
// returns NaN for both. Going through Date.parse therefore read EVERY IPS
// session file as stale on an iPhone, which hid the countdown and let
// resumeSession wipe the stored code. Fields are parsed by hand instead.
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
		// No year. Picking the current one read every code as valid for ~a
		// year across New Year, which let the staleness gate auto-login a dead
		// code, so test the three plausible years and keep the nearest.
		var best = null, bestDist = Infinity;
		for (y = now.getFullYear() - 1; y <= now.getFullYear() + 1; y++) {
			var at = new Date(y, mo, dd, hh, mi, ss).getTime();
			var dist = Math.abs(at - nowMs);
			if (dist < bestDist) { bestDist = dist; best = at; }
		}
		return parsedDate(best);
	}
	// A bare time is "today, at that time".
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

// A /status response only proves the portal's router is reachable when it
// looks like one of this portal's own shells. A private Wi-Fi router or a
// public site can also answer HTTP 200 at the same address.
function isRouterPortalHtml(html) {
	var s = String(html == null ? "" : html);
	if (s.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") >= 0) { return true; }
	// Logged-in status shell: require both its title and its voucher span.
	return s.indexOf("Voucher Hotspot - Status") >= 0 && s.indexOf('id="curV"') >= 0;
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
