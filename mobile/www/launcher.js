// Launcher for the Android app: remembers which Chai Maths server to use,
// checks it is reachable, then opens it full screen in this WebView.
(function () {
  var KEY = "chaiMaths.server";
  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };
  var form = $("form"), input = $("url"), error = $("error"), openAnyway = $("open-anyway");

  function normalise(raw) {
    var v = (raw || "").trim().replace(/\/+$/, "");
    if (!v) return "";
    if (!/^https?:\/\//i.test(v)) v = "http://" + v;
    try {
      var u = new URL(v);
      return u.protocol + "//" + u.host;
    } catch (e) {
      return "";
    }
  }

  // Resolves if something answers at the address, rejects on network error or timeout.
  function probe(url) {
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, 6000);
    return fetch(url + "/api/me", { mode: "no-cors", cache: "no-store", signal: ctrl.signal })
      .finally(function () { clearTimeout(t); });
  }

  function showForm(message, url) {
    $("connecting").hidden = true;
    form.hidden = false;
    input.value = url || localStorage.getItem(KEY) || (window.CHAI_DEFAULT_SERVER || "");
    error.hidden = !message;
    error.textContent = message || "";
    openAnyway.hidden = !message || !url;
  }

  function go(url) {
    localStorage.setItem(KEY, url);
    location.href = url + "/";
  }

  function connect(url) {
    form.hidden = true;
    $("connecting").hidden = false;
    $("connecting-url").textContent = url;
    probe(url).then(
      function () { go(url); },
      function () {
        showForm("Can't reach " + url + ". Is the server running, and is this phone on the same Wi-Fi as the laptop?", url);
      }
    );
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var url = normalise(input.value);
    if (!url) return showForm("That doesn't look like an address. Try something like http://192.168.1.5:3000");
    connect(url);
  });
  openAnyway.addEventListener("click", function () { go(normalise(input.value)); });
  $("cancel").addEventListener("click", function () { showForm(""); });

  var saved = localStorage.getItem(KEY) || normalise(window.CHAI_DEFAULT_SERVER || "");
  if (params.has("change") || params.has("failed") || !saved) {
    showForm(params.has("failed") ? "Lost the connection to the server. Check the Wi-Fi and the address, then try again." : "", saved);
  } else {
    connect(saved);
  }
})();
