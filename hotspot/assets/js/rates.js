// Rates section: table rendering, the stale-while-revalidate cache and
// loadRates() (single-flight, generation-guarded, one retry). Part of the
// portal file split; loaded after pure.js and before core.js by
// portal.html. Shares the portal globals ($, vendoUrl, storage helpers,
// RATES_TIMEOUT, __diag) at CALL time only -- nothing here runs at load.

// Promo rates. Inline section, no modal.
// humanDuration()/parseRatesBody() live in pure.js (loaded before this file).

function ratesTableHtml(rows) {
	// Best value = lowest price per hour (field 1 = price, field 2 = minutes).
	var bestIdx = -1, bestPph = Infinity;
	for (var bi = 0; bi < rows.length; bi++) {
		var bPrice = parseFloat(rows[bi][1]), bMins = parseInt(rows[bi][2], 10);
		if (isFinite(bPrice) && bPrice > 0 && isFinite(bMins) && bMins > 0) {
			var pph = bPrice / (bMins / 60);
			if (pph < bestPph) { bestPph = pph; bestIdx = bi; }
		}
	}
	var html = "<div class='table-responsive'><table class='table table-striped'>";
	html += "<thead><tr><th scope=\"col\">Rate</th><th scope=\"col\">Time</th><th scope=\"col\">Expiry</th>";
	html += "</tr></thead><tbody>";
	for (var i = 0; i < rows.length; i++) {
		var c = rows[i];
		html += "<tr><td>" + escHtml(rateDisplay(c[0], c[1])) + (rows.length > 1 && i === bestIdx ? ' <span class="rates-best">Best value</span>' : "") + "</td>";
		html += "<td>" + humanDuration(c[2]) + "</td>";
		html += "<td>" + humanDuration(c[3]) + "</td>";
		html += "</tr>";
	}
	return html + "</tbody></table></div>";
}

// Just the host the request went to, for the failure line: a customer cannot
// read a console, and "no answer from 10.0.0.254" is what tells the operator
// whether the portal looked at the right box at all.
function vendoHostLabel() {
	var h = "";
	try {
		h = String(vendoUrl("")).replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/.*$/, "");
	} catch (e) {}
	return h;
}

function showRatesError(why) {
	$("#ratesBody").html('<p class="rates-err">Rates are unavailable right now. ' + escHtml(why) +
		' <button type="button" class="btn rates-retry" onclick="loadRates(); return false">RETRY</button></p>');
}

// One retry: the ESP drops or stalls a request while it is busy with the coin
// slot, and a second ask a moment later normally lands.
// Single-flight + generation-guarded: boot used to fire this twice (the
// manual vendo picker's change trigger in applyFlags, then the boot job), and
// the two responses raced -- a slow failure could paint an error over a good
// table, or an old vendo's rates over a fresh pick. One logical load at a
// time per vendo host: a repeat call for the same host joins the pending
// load, a different host aborts and supersedes it, and stale callbacks
// (generation mismatch) never paint.
// Cached (stale-while-revalidate): the last good rates are kept venue-scoped
// (plus the bare key as the pre-scope fallback, like selectedVendo) tagged
// with the vendo host they came from. Every load still fetches fresh rates,
// but a usable cache paints instantly instead of the placeholder, and the
// fetch then compares canonical parsed rows against the cache: unchanged
// means the on-screen table is left completely alone (no repaint, no
// flicker); changed means re-cache and repaint. A failed fetch with a cache
// on screen keeps the cached table rather than painting an error over it.
// Returns a Deferred that resolves after the first real paint -- the cached
// table when there is one (fetch continues in the background), otherwise
// the fetch's terminal paint -- so the boot reveal can wait for rates being
// on screen without waiting on the network when a cache hit already did it.
var __ratesXhr = null;
var __ratesGen = 0;
var __ratesDeferred = null;
var __ratesHost = "";
var __ratesShown = "";
// Logical-load-in-flight flag, separate from the Deferred: a cache hit
// resolves the Deferred at once while the revalidating fetch (and any retry
// backoff) is still running, and repeat calls must join that load, not
// abort and restart it.
var __ratesBusy = false;
// Vendo reachability as last proven by a rates fetch: drives the coin
// button's dimmed "coin box offline" look so INSERT COIN does not invite a
// tap that can only fail. Optimistic (healthy) until a fetch proves otherwise.
var __vendoHealthy = true;
function paintCoinHealth() {
	try {
		var b = document.getElementById('insertBtn');
		if (b) { b.classList.toggle('vendo-down', !__vendoHealthy); }
	} catch (e) {}
}
function setVendoHealthy(ok) {
	__vendoHealthy = !!ok;
	paintCoinHealth();
}
// ratesCanonical() lives in pure.js.
function getWifiRatesCache() {
	try {
		var raw = getStorageValue(scopedKey('wifiRates'));
		if (!raw) { raw = getStorageValue('wifiRates'); }
		if (!raw) { return null; }
		var o = JSON.parse(raw);
		if (!o || typeof o.host !== "string" || typeof o.text !== "string" || !(o.rows instanceof Array)) { return null; }
		return o;
	} catch (e) { return null; }
}
function setWifiRatesCache(host, canonical, rows) {
	try {
		var s = JSON.stringify({ host: host, text: canonical, rows: rows });
		setStorageValue(scopedKey('wifiRates'), s);
		setStorageValue('wifiRates', s);
	} catch (e) {}
}
function clearWifiRatesCache() {
	try { removeStorageValue(scopedKey('wifiRates')); } catch (e) {}
	try { removeStorageValue('wifiRates'); } catch (e) {}
}
// Paint the cached table for this host if there is one. Returns true when a
// usable cache exists (already on screen counts), false otherwise.
function paintCachedRates(host) {
	var c = getWifiRatesCache();
	if (!c || c.host !== host || !c.rows.length) { return false; }
	if (__ratesShown !== c.text) {
		$("#ratesBody").html(ratesTableHtml(c.rows));
		__ratesShown = c.text;
	}
	return true;
}
function loadRates(attempt) {
	var isRetry = attempt != null;
	var tries = isRetry ? attempt : 2;
	var host = "";
	try { host = vendoUrl(""); } catch (e) {}
	if (!isRetry && __ratesBusy && __ratesDeferred && __ratesHost === host) {
		return __ratesDeferred.promise();
	}
	var gen, d;
	if (!isRetry) {
		__ratesGen++;
		gen = __ratesGen;
		if (__ratesXhr) { try { __ratesXhr.abort(); } catch (e) {} }
		__ratesXhr = null;
		__ratesDeferred = $.Deferred();
		__ratesHost = host;
		__ratesBusy = true;
	}
	d = __ratesDeferred || $.Deferred();
	gen = __ratesGen;
	var __rt0 = Date.now();
	var __rcached = false;
	try { __rcached = !!getWifiRatesCache(); } catch (e) {}
	function noteRates(result) {
		try { __diag.rates = { host: host, result: result, ms: Date.now() - __rt0, cached: __rcached }; } catch (e) {}
	}
	if (paintCachedRates(host)) {
		// Cache hit: rates are already on screen, so settle now and let the
		// fetch below revalidate in the background.
		try { d.resolve(); } catch (e) {}
	} else {
		$("#ratesBody").html("<p>Loading Wi-Fi rates…</p>");
		__ratesShown = "";
	}
	var xhr = $.ajax({
		type: "GET",
		// text, never the sniffed type: a box that serves rates.data as
		// application/json made jQuery try to parse "5#60#60|" as JSON, throw,
		// and land in .fail() with a perfectly good rate list in hand.
		dataType: "text",
		cache: false,
		url: vendoUrl("/getRates?date=" + (new Date().getTime())),
		timeout: RATES_TIMEOUT
	});
	__ratesXhr = xhr;
	xhr.done(function (data) {
		if (gen !== __ratesGen) { return; }
		__ratesBusy = false;
		if (__ratesXhr === xhr) { __ratesXhr = null; }
		var text = String(data == null ? "" : data);
		// An HTML page here is the box's admin page or a captive redirect, not
		// a rate list. Reporting "no rates configured" would send the operator
		// to a screen that is not the problem. With a cache on screen that
		// verdict is wrong too -- keep showing the last good rates.
		if (text.indexOf("<") !== -1) {
			noteRates("html-page");
			if (!paintCachedRates(host)) {
				showRatesError("The coin box answered with a web page instead of a rate list.");
				setVendoHealthy(false);
			}
			try { d.resolve(); } catch (e) {}
			return;
		}
		var rows = parseRatesBody(text);
		setVendoHealthy(true);
		if (rows.length == 0) {
			noteRates("none-configured");
			clearWifiRatesCache();
			__ratesShown = "";
			$("#ratesBody").html("<p>No Wi-Fi rates configured on this vendo yet.</p>");
			try { d.resolve(); } catch (e) {}
			return;
		}
		var canonical = ratesCanonical(rows);
		var cached = getWifiRatesCache();
		if (__ratesShown && cached && cached.host === host && cached.text === canonical) {
			// Unchanged: the cached table is on screen, leave it alone.
			noteRates("unchanged");
			try { d.resolve(); } catch (e) {}
			return;
		}
		setWifiRatesCache(host, canonical, rows);
		$("#ratesBody").html(ratesTableHtml(rows));
		__ratesShown = canonical;
		noteRates("ok");
		try { d.resolve(); } catch (e) {}
	}).fail(function () {
		if (gen !== __ratesGen) { return; }
		if (__ratesXhr === xhr) { __ratesXhr = null; }
		if (tries > 1) {
			var retryGen = gen;
			setTimeout(function () { if (retryGen === __ratesGen) { try { loadRates(tries - 1); } catch (e) {} } }, 1200);
			return;
		}
		__ratesBusy = false;
		setVendoHealthy(false);
		noteRates("error");
		if (!paintCachedRates(host)) {
			var label = vendoHostLabel();
			showRatesError(label ? ("The coin box at " + label + " did not answer.") : "The coin box did not answer.");
		}
		try { d.resolve(); } catch (e) {}
	});
	return d.promise();
}
