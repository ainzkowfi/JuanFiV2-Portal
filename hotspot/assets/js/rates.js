function ratesTableHtml(rows) {
	var html = "<div class='table-responsive'><table class='table table-striped'>";
	html += "<thead><tr><th scope=\"col\">Rate</th><th scope=\"col\">Time</th><th scope=\"col\">Expiry</th>";
	html += "</tr></thead><tbody>";
	for (var i = 0; i < rows.length; i++) {
		var c = rows[i];
		html += "<tr><td>" + escHtml(rateDisplay(c[0], c[1])) + "</td>";
		html += "<td>" + humanDuration(c[2]) + "</td>";
		html += "<td>" + humanDuration(c[3]) + "</td>";
		html += "</tr>";
	}
	return html + "</tbody></table></div>";
}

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

var __ratesXhr = null;
var __ratesGen = 0;
var __ratesDeferred = null;
var __ratesHost = "";
var __ratesShown = "";

var __ratesBusy = false;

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

		try { d.resolve(); } catch (e) {}
	} else {
		$("#ratesBody").html("<p>Loading Wi-Fi rates…</p>");
		__ratesShown = "";
	}
	var xhr = $.ajax({
		type: "GET",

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
