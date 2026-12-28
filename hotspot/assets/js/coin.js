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

function cancelCoin() {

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

	var cancelVc = voucher;
	try { if (window.__cancelVoucher) { cancelVc = window.__cancelVoucher; } } catch (e) {}

	try { $("#saveVoucherButton").attr('disabled', false); } catch (e) {}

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

	try {
		if (window.__stashedVoucher) {
			voucher = window.__stashedVoucher;
			window.__stashedVoucher = null;
			if (!$("#voucherInput").val()) { $("#voucherInput").val(voucher); }
		}
	} catch (e) {}
	render(STATE);
}

function insertBtnAction() {
	try { if (typeof routerIsOffline === "function" && routerIsOffline()) { return false; } } catch (eR) {}
	if (typeof routerSiteGuard === "function") {
		routerSiteGuard(function () { try { insertBtnActionNow(); } catch (e) {} });
		return false;
	}
	return insertBtnActionNow();
}

function insertBtnActionNow() {
	if (insertingCoin) { return false; }
	topUpGen++;

	checkCoinFailStreak = 0;
	insertingCoin = true;

	window.__coinInsertLive = true;
	paintCoinLiveNote();
	coinToastKey = null;
	clearCoinErr();

	window.__voucherTouched = true;
	try { cancelAutoLogin(); } catch (e) {}
	$("#saveVoucherButton").attr('data-save-type', STATE == "status" ? "extend" : "purchase");
	$("#progressDiv").css('width', '100%');
	$("#progressDiv").attr("aria-valuenow", 100).attr("aria-valuetext", "Waiting for coins");
	$("#progressDiv").removeClass("time-half time-low").addClass("time-ok");

	$("#progressLabel").text("Waiting for coins");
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

				var probe = "";
				try { probe = String(data == null ? "" : data); } catch (e) { probe = ""; }
				if (probe.indexOf("IAMNOTLOGINSTRINGPLEASEDONTREMOVE") < 0) {

				window.__internalNav = true;
				insertingCoin = false;
				window.__coinInsertLive = false;
				totalCoinReceived = 0;
				try { $("#saveVoucherButton").prop('disabled', false); } catch (e) { }
				try { paintCoinLiveNote(); } catch (e) { }
				location.reload();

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

function restoreStashedVoucher() {
	try {
		if (window.__stashedVoucher) {

			if (!voucher) { voucher = window.__stashedVoucher; setActiveVoucher(voucher); }
			if (!$("#voucherInput").val()) { $("#voucherInput").val(voucher || window.__stashedVoucher); }
			window.__stashedVoucher = null;
		}
	} catch (e) {}
}

function callTopupAPI(retryCount, gen) {
	if (typeof gen === 'undefined') { gen = topUpGen; }

	if (gen !== topUpGen) { return; }
	var isExtend = $("#saveVoucherButton").attr('data-save-type') == "extend";

	if (retryCount === 0 && !isExtend && totalCoinReceived == 0) {

		var reuse = "";
		try { reuse = String($("#voucherInput").val() || "").trim(); } catch (e) {}
		if (!reuse) { try { reuse = String(voucher || "").trim(); } catch (e) {} }
		if (!reuse) { try { reuse = String(getActiveVoucher() || "").trim(); } catch (e) {} }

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

			try { window.__cancelVoucher = data.voucher; } catch (e) {}
				showCoinPanel();
				insertingCoin = true;
				$('#codeGenerated').text(voucher);
				if (timer == null) {
					timer = setInterval(checkCoin, 1000);
				}
				if (isMultiVendo) {

					var vname = "";
					try { vname = String($("#vendoSelected option:selected").text() || "").trim(); } catch (e) {}
					$("#coinPanelTitle").text(vname ? ("Please insert coins on " + vname) : "Please insert coins");
				}
				sfxStartLoop();
			} else {

				if (data.errorCode == "coinslot.busy" && retryCount === 0) {
					releaseCoinSlot(function () {
						setTimeout(function () {
							if (gen !== topUpGen) { return; }
							callTopupAPI(1, gen);
						}, 1200);
					});
					return;
				}

				try { $("#loaderDiv").attr("class", "spinner hidden"); try { $("#paidNote").text(""); } catch (e) { } } catch (e) { }
				notifyCoinSlotError(data.errorCode);
				clearInterval(timer);
				timer = null;
				insertingCoin = false;

				window.__coinInsertLive = false;
				try { paintCoinLiveNote(); } catch (e) {}
				restoreStashedVoucher();
			}
	}, error: function (xhr, status, err) {

		setTimeout(function () {
			if (gen !== topUpGen) { return; }
			if (retryCount < 3) {
				callTopupAPI(retryCount + 1, gen);
			} else {
					$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
					notifyCoinSlotError("coin.slot.notavailable");
					insertingCoin = false;

					window.__coinInsertLive = false;
					try { paintCoinLiveNote(); } catch (e) {}
					restoreStashedVoucher();
				}
			}, 1000);
		}
	});
}

function saveVoucherBtnAction() {
	if (typeof routerSiteGuard === "function") {
		routerSiteGuard(function () { try { saveVoucherBtnActionNow(); } catch (e) {} });
		return;
	}
	saveVoucherBtnActionNow();
}

function saveVoucherBtnActionNow() {
	if (window.__useVoucherBusy) { return; }
	window.__useVoucherBusy = true;
	paintCoinStage();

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

	if (currentCheckCoinXhr) { try { currentCheckCoinXhr.abort(); } catch (e) {} currentCheckCoinXhr = null; }
	if (currentUseVoucherXhr) { try { currentUseVoucherXhr.abort(); } catch(e){} }
	currentUseVoucherXhr = $.ajax({
		type: "POST",
		url: vendoUrl("/useVoucher"),

		timeout: 10000,
		data: { voucher: voucher },
		complete: function(){ currentUseVoucherXhr = null; },
		success: function (data) {
			window.__useVoucherBusy = false;
			window.__cancelVoucher = null;
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
		if (data.status == "true") {

			totalCoinReceived = 0;
			insertingCoin = false;
			try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {}
			try { sfxPlayFile("success", snd("assets/sounds/success.mp3"), false, null); sfxVibrate([60, 40, 60]); } catch (e) { }
			$.toast({ title: 'Success', content: 'Thank you for the purchase!, will do auto login shortly', type: 'success', delay: 3000 });
			autoLoginAfterUseVoucher();
		} else if (data.errorCode == "coinslot.busy" && paidCoins > 0) {

			totalCoinReceived = 0;
			insertingCoin = false;
			if (data.validity) { try { if (getVouchValue(voucher, "tempValidity") !== data.validity) { setVouchValue(voucher, "tempValidity", data.validity); } } catch (e) {} }
			try { sfxPlayFile("success", snd("assets/sounds/success.mp3"), false, null); sfxVibrate([60, 40, 60]); } catch (e) { }
			$.toast({ title: 'Success', content: 'Thank you for the purchase!, will do auto login shortly', type: 'success', delay: 3000 });
			autoLoginAfterUseVoucher();
		} else {
			notifyCoinSlotError(data.errorCode);

			window.__useVoucherBusy = false;
			$("#loaderDiv").attr("class", "spinner hidden");try{$("#paidNote").text("");}catch(e){}
			$("#saveVoucherButton").prop('disabled', false);
			$("#cncl").prop('disabled', false);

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

	window.__coinInsertLive = false;
	try { paintCoinLiveNote(); } catch (e) {}

	window.__internalNav = true;

	setTimeout(function () { window.__internalNav = false; }, 15000);
	var __extend = ($("#saveVoucherButton").attr('data-save-type') == "extend");
	if (!__extend) {
		try { setSessionValue("__jfPurchaseLogin", "1"); } catch (e) {}
		try { setSessionValue("__jfPurchaseCode", String(voucher || "").trim()); } catch (e) {}
		try { removeSessionValue("__jfPurchaseRetry"); } catch (e) {}
	} else {
		try { removeSessionValue("__jfPurchaseLogin"); } catch (e) {}
		try { removeSessionValue("__jfPurchaseRetry"); } catch (e) {}
		try { removeSessionValue("__jfPurchaseCode"); } catch (e) {}
	}
	if (__extend) {

		setReLoginFlag();
		setTimeout(function () {
			var sub = function () { try { document.logout.submit(); } catch (e) { location.reload(); } };
			if (typeof routerSiteGuard === "function") { routerSiteGuard(sub); return; }
			sub();
		}, 3000);
	} else {
		try { if (window.__coinAutoLoginTimer) { clearTimeout(window.__coinAutoLoginTimer); } } catch (eT0) {}
		window.__coinAutoLoginTimer = setTimeout(function () {
			window.__coinAutoLoginTimer = null;
			if (typeof autoLoginAllowed === "function" && !autoLoginAllowed()) { return; }
			if (typeof STATE !== "undefined" && STATE !== "login") { return; }
			try { doLogin(); } catch (e) { newLogin(); }
		}, 5000);
	}
}

function coinToastOnce(key, opts) {
	if (coinToastKey === key) { return false; }
	coinToastKey = key;
	try { $.toast(opts); } catch (e) { }
	return true;
}

function checkCoin() {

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

				var percent = (!isFinite(remainTime) || !isFinite(waitTime) || waitTime <= 0) ? 0 :
					Math.max(0, Math.min(100, parseInt(((remainTime * 1000) / waitTime) * 100, 10)));

			totalCoinReceived = (isFinite(parseInt(data.totalCoin, 10)) ? parseInt(data.totalCoin, 10) : 0);
			paintCoinLiveNote();
			if (totalCoinReceived > 0) {
				$("#saveVoucherButton").prop('disabled', false);
				$('#voucherInput').val(voucher);
				paintCoinStage();
			}
				if (remainTime == 0) {
					if (totalCoinReceived > 0) {

						$("#saveVoucherButton").prop('disabled', true);
						$("#cncl").prop('disabled', true);
						saveVoucherBtnAction();
					} else {

						notifyCoinSlotError('coins.wait.expired');
						closeCoinModal();
					}
				} else {
					paintCoinTotal(data.totalCoin);
					$('#totalTime').html(secondsToDhms(parseInt(data.timeAdded, 10)));
					var bar = $("#progressDiv");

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

				} else {
					$.toast({ title: 'Success', content: 'Coin slot cancelled!, but was able to succesfully process the coin ' + totalCoinReceived + ", will do auto login shortly", type: 'info', delay: 5000 });
					setTimeout(autoLoginAfterCoin, 3000);
				}
			} else if (data.errorCode == "coin.is.reading") {

				coinToastOnce("reading", { title: 'Verifying coin', content: 'Verifying coin, please wait..', type: 'info', delay: 2500 });
			} else if (data.errorCode == "coins.wait.expired") {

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

				if (totalCoinReceived <= 0) {
					insertingCoin = false;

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

			if (checkCoinFailStreak >= 8) {
				clearInterval(timer);
				timer = null;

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

function clearCoinErr() {
	try {
		var el = document.getElementById("coinErr");
		if (el) { el.textContent = ""; el.style.display = "none"; }
	} catch (e) {}
}

function notifyCoinSlotError(errorCode) {

	var coinMsg = errorCodeMap[errorCode] || ('Request failed (' + errorCode + '), please try again');
	try { __diag.lastErr = errorCode + ' - ' + coinMsg; } catch (e) {}
	try {
		$("#coinErr").text(coinMsg).show();

		var cp = $("#coinPanel");
		if (cp && cp.is(":visible")) { $("#coinErr").focus(); }
	} catch (e) {}
	$.toast({ title: 'Error', content: coinMsg, type: 'error', delay: 5000 });
}

function notifyCoinSuccess(coin) {

	if (coinToastOnce("coin-" + totalCoinReceived, { title: 'Coin inserted', content: coin + ' peso(s) was inserted', type: 'success', delay: 2000 })) {
		coinBlip();
	}
}

function notifyConvertFail(errorCode) {
	var msg = errorCodeMap[errorCode] || "That code could not be added";
	try { $("#coinErr").text(msg).show(); } catch (e) {}
	try { $.toast({ title: "Code not added", content: msg, type: "error", delay: 5000 }); } catch (e) {}
}

function convertVoucherAction() {
	try { if (typeof routerIsOffline === "function" && routerIsOffline()) { return; } } catch (eR) {}
	if (typeof routerSiteGuard === "function") {
		routerSiteGuard(function () { try { convertVoucherActionNow(); } catch (e) {} });
		return;
	}
	convertVoucherActionNow();
}

function convertVoucherActionNow() {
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
			try { $.toast({ title: "Code added", content: "That code's time is now on your session", type: "success", delay: 3500 }); } catch (e) {}
		} else {

			if (!errCode) {
				notifyConvertFail("convertVoucher.unsupported");
				return;
			}
			notifyConvertFail("convertVoucher.refused");
		}
	}).fail(function (xhr) {
		try { if (btn) btn.prop("disabled", false); } catch (e) {}

		var body = "";
		try { body = String((xhr && xhr.responseText) || ""); } catch (e) {}
		var missing = !xhr || xhr.status === 404 || xhr.status === 0 || !body.trim();
		var failErrCode = "";
		try { failErrCode = String((JSON.parse(body) || {}).errorCode || ""); } catch (e) {}
		notifyConvertFail(missing ? "convertVoucher.unsupported" : "convertVoucher.refused");
	});
}
