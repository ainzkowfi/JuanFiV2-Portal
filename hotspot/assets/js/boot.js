(function () {
  function fail(msg) {
    var bt = document.getElementById("bootText");
    if (!bt) { return; }
    bt.textContent = msg || "Failed to load portal. Please reload.";

    var host = bt.parentNode;
    if (!host || host.getElementsByClassName("boot-retry").length) { return; }
    var rb = document.createElement("button");
    rb.type = "button";
    rb.className = "boot-retry";
    rb.textContent = "RETRY";
    rb.onclick = function () { location.reload(); };
    host.appendChild(rb);
  }
  function checkLibs() {

    if (typeof window.jQuery === "undefined") {
      fail("jQuery failed to load.");
      return false;
    }
    if (typeof window.hexMD5 === "undefined") {
      fail("Login library failed to load.");
      return false;
    }
    return true;
  }
  function injectScripts(scripts) {
    var externals = [];
    var inlines = [];
    for (var i = 0; i < scripts.length; i++) {
      var s = scripts[i];
      if (s.src) { externals.push(s.src); }
      else { inlines.push(s.textContent); }
    }
    function runInlines() {
      for (var j = 0; j < inlines.length; j++) {
        var t = document.createElement("script");
        t.text = inlines[j];
        document.body.appendChild(t);
      }
    }
    if (!externals.length) { runInlines(); checkLibs(); return; }
    var remaining = externals.length;
    function next() {
      remaining--;
      if (remaining <= 0) { runInlines(); checkLibs(); }
    }
    for (var k = 0; k < externals.length; k++) {
      var el = document.createElement("script");
      el.src = externals[k];
      try { el.async = false; } catch (e) {}
      el.onload = next;
      el.onerror = next;
      document.body.appendChild(el);
    }
  }
  function inject(html) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var app = doc.getElementById("app");
    if (!app) { fail("Portal page is empty."); return; }

    var host = document.getElementById("app");
    if (!host) { fail("Portal page is empty."); return; }
    host.innerHTML = app.innerHTML;
    injectScripts(Array.prototype.slice.call(doc.querySelectorAll("script")));
  }

  if (window.fetch) {
    var done = false;
    setTimeout(function () { if (!done) { done = true; fail("Portal is taking too long."); } }, 10000);

    fetch("portal.html?v=6ae1b5e7").then(function (r) {
      if (done) { return null; }
      done = true;
      if (!r.ok) { throw 0; }
      return r.text();
    }).then(function (t) { if (t !== null) { inject(t); } })
    .catch(function () { fail(); });
  } else {
    try {
      var x = new XMLHttpRequest();
      var done = false;
      function settle(fn) { if (done) { return; } done = true; fn(); }

      setTimeout(function () { settle(function () { fail("Portal is taking too long."); }); }, 10000);
      x.open("GET", "portal.html?v=6ae1b5e7", true);
      try { x.timeout = 8000; } catch (e) {}
      x.onreadystatechange = function () {
        if (x.readyState === 4) {
          settle(function () {
            if (x.status === 200) { inject(x.responseText); }
            else { fail(); }
          });
        }
      };
      x.onerror = function () { settle(function () { fail(); }); };
      try { x.ontimeout = function () { settle(function () { fail("Portal is taking too long."); }); }; } catch (e) {}
      x.send();
    } catch (e) { fail(); }
  }
})();
