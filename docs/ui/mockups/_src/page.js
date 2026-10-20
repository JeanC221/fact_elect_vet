// Marco de revisión: tamaño de pantalla (1366×768 / 1920×1080), escala para
// caber en el ancho disponible y pestañas «Propuesta / Antes» por estado.
(function () {
  var pgEl = document.querySelector(".pg");
  var BEFORE_BASE = (pgEl && pgEl.getAttribute("data-before-base")) || "../antes/";
  // T16: «1024», «768» y «390» = portátil, tablet y móvil (cada estado elige con data-sizes).
  var SIZES = { s: [1366, 768], l: [1920, 1080], "1024": [1024, 768], "768": [768, 1024], "390": [390, 844] };
  var size = "s";
  try { size = localStorage.getItem("t14.size") || "s"; } catch (e) {}
  if (!SIZES[size]) size = "s";

  var states = Array.prototype.slice.call(document.querySelectorAll(".pg-state[data-frame]"));

  states.forEach(function (st) {
    var tpl = st.querySelector("template.frame");
    var base = st.getAttribute("data-before-base") || BEFORE_BASE;
    var befores = (st.getAttribute("data-before") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var bar = document.createElement("div");
    bar.className = "pg-tabs";
    var views = [["prop", "Propuesta"]];
    if (befores.length) views.push(["antes", "Antes (captura real)"]);
    else views.push(["antes", "Antes (sin captura)"]);
    var stage = document.createElement("div");
    stage.className = "stage";
    var inner = document.createElement("div");
    inner.className = "stage-inner";
    stage.appendChild(inner);
    var head = st.querySelector(".pg-state-h");
    head.appendChild(bar);
    st.appendChild(stage);
    var current = "prop";
    // Tamaños propios del estado (data-sizes="1024,768,390"): botones en su cabecera, no globales.
    var own = (st.getAttribute("data-sizes") || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var stSize = own[0];
    function sz() { return own.length ? stSize : size; }
    if (own.length > 1) {
      var sb = document.createElement("div");
      sb.className = "pg-tabs";
      sb.setAttribute("role", "group");
      sb.setAttribute("aria-label", "Ancho de pantalla");
      own.forEach(function (k) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = SIZES[k][0] + " px";
        b.setAttribute("aria-pressed", String(k === stSize));
        b.addEventListener("click", function () {
          stSize = k;
          Array.prototype.forEach.call(sb.children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
          render();
        });
        sb.appendChild(b);
      });
      st.querySelector(".pg-state-h").appendChild(sb);
    } else if (own.length === 1) {
      var lb = document.createElement("span");
      lb.className = "pg-id";
      lb.textContent = SIZES[stSize][0] + " × " + SIZES[stSize][1];
      st.querySelector(".pg-state-h").appendChild(lb);
    }
    function render() {
      inner.innerHTML = "";
      var w = SIZES[sz()][0], h = SIZES[sz()][1];
      if (current === "prop") {
        var app = document.createElement("div");
        app.className = "app";
        app.style.width = w + "px";
        app.style.height = h + "px";
        app.appendChild(tpl.content.cloneNode(true));
        inner.appendChild(app);
      } else if (befores.length) {
        befores.forEach(function (f) {
          var img = document.createElement("img");
          img.alt = "Captura actual: " + f;
          img.loading = "lazy";
          img.src = base + f.replace("{w}", own.length ? stSize : size === "l" ? "1920" : "1366");
          img.width = w;
          img.onerror = function () {
            if (img.src.indexOf("-1920") > -1) { img.src = img.src.replace("-1920", "-1366"); return; }
            var m = document.createElement("div"); m.className = "shot-missing"; m.textContent = "No hay captura para «" + f + "».";
            img.replaceWith(m);
          };
          inner.appendChild(img);
        });
      } else {
        var m = document.createElement("div");
        m.className = "shot-missing";
        m.textContent = st.getAttribute("data-before-note") || "Este estado no se pudo forzar en la captura; ver la descripción.";
        inner.appendChild(m);
      }
      fit();
    }
    function fit() {
      var w = SIZES[sz()][0], h = SIZES[sz()][1];
      var avail = stage.clientWidth - 2;
      var k = Math.min(1, avail / w);
      inner.style.transform = "scale(" + k + ")";
      inner.style.width = w + "px";
      var contentH = current === "prop" ? h : (inner.scrollHeight || h);
      stage.style.height = Math.ceil(contentH * k) + 2 + "px";
    }
    views.forEach(function (v) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = v[1];
      b.setAttribute("aria-pressed", String(v[0] === current));
      b.addEventListener("click", function () {
        current = v[0];
        Array.prototype.forEach.call(bar.children, function (x) { x.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
        render();
      });
      bar.appendChild(b);
    });
    st._render = render; st._fit = fit;
    render();
    inner.addEventListener("load", fit, true);
  });

  var sizeBtns = document.querySelectorAll(".pg-size button");
  Array.prototype.forEach.call(sizeBtns, function (b) {
    b.setAttribute("aria-pressed", String(b.getAttribute("data-size") === size));
    b.addEventListener("click", function () {
      size = b.getAttribute("data-size");
      try { localStorage.setItem("t14.size", size); } catch (e) {}
      Array.prototype.forEach.call(sizeBtns, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      states.forEach(function (st) { st._render(); });
    });
  });
  window.addEventListener("resize", function () { states.forEach(function (st) { st._fit(); }); });
})();
