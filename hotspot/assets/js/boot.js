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
  function injectScripts(scripts, i) {
    if (i >= scripts.length) { checkLibs(); return; }
    var s = scripts[i];
    var el = document.createElement("script");
    function next() { injectScripts(scripts, i + 1); }
    if (s.src) {
      el.src = s.src;
      el.onload = next;
      el.onerror = next;
      document.body.appendChild(el);
    } else {
      el.text = s.textContent;
      document.body.appendChild(el);
      next();
    }
  }
  function inject(html) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var app = doc.getElementById("app");
    if (!app) { fail("Portal page is empty."); return; }

    var host = document.getElementById("app");
    if (!host) { fail("Portal page is empty."); return; }
    host.innerHTML = app.innerHTML;
    injectScripts(Array.prototype.slice.call(doc.querySelectorAll("script")), 0);
  }

  if (window.fetch) {
    var done = false;
    setTimeout(function () { if (!done) { done = true; fail("Portal is taking too long."); } }, 10000);

    fetch("portal.html?v=9da92762").then(function (r) {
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
      x.open("GET", "portal.html?v=9da92762", true);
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
