// Progressive enhancement: everything works without JavaScript; this adds the rate picker,
// live countdowns, search and filter.
(function () {
  "use strict";
  var nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  var KEY = "steuersatz";

  function pct(r) {
    return String(Math.round(r * 1000) / 10).replace(".", ",") + " %";
  }

  // ---- rate picker ----
  function applyRate(r) {
    document.querySelectorAll(".amt[data-amount]").forEach(function (el) {
      el.textContent = nf.format(Math.round(Number(el.dataset.amount) * r)) + " €";
    });
    document.querySelectorAll(".rate-label").forEach(function (el) {
      el.textContent = pct(r);
    });
    document.querySelectorAll("[data-rate-select]").forEach(function (s) {
      s.value = String(r);
    });
  }
  var saved = null;
  try {
    saved = parseFloat(localStorage.getItem(KEY));
  } catch (e) {}
  var selects = document.querySelectorAll("[data-rate-select]");
  if (saved && selects.length && [].some.call(selects[0].options, function (o) { return Number(o.value) === saved; })) {
    applyRate(saved);
  }
  selects.forEach(function (s) {
    s.addEventListener("change", function () {
      var r = Number(s.value);
      applyRate(r);
      try {
        localStorage.setItem(KEY, String(r));
      } catch (e) {}
    });
  });

  // ---- countdowns, relative to the visitor's today ----
  var now = new Date();
  var today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  document.querySelectorAll("[data-deadline]").forEach(function (el) {
    var p = el.dataset.deadline.split("-").map(Number);
    var n = Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - today) / 86400000);
    var txt = n < 0 ? "Frist vorbei" : n === 0 ? "heute" : n === 1 ? "morgen" : "in " + n + " Tagen";
    var target = el.classList.contains("cd") ? el : el.querySelector(".cd");
    if (target) target.textContent = txt;
    if (n < 0) {
      el.classList.add("past");
      if (el.tagName === "LI" && el.parentElement && el.parentElement.closest(".rail")) el.hidden = true;
    }
  });

  // ---- search and situation filter (home page only) ----
  var input = document.querySelector("[data-search-input]");
  var chips = document.querySelectorAll("[data-sit]");
  if (!input && !chips.length) return;
  var cards = document.querySelectorAll(".list .card");
  var sections = document.querySelectorAll(".list .topic");
  var result = document.querySelector("[data-result]");
  var empty = document.querySelector("[data-empty]");
  var sit = "";

  function filter() {
    var words = (input ? input.value : "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.forEach(function (c) {
      var okSit = !sit || (" " + c.dataset.for + " ").indexOf(" " + sit + " ") !== -1;
      var okText = words.every(function (w) { return c.dataset.search.indexOf(w) !== -1; });
      c.hidden = !(okSit && okText);
      if (!c.hidden) shown++;
    });
    sections.forEach(function (s) {
      s.hidden = !s.querySelector(".card:not([hidden])");
    });
    if (result) result.textContent = shown === 1 ? "1 Steuervorteil" : shown + " Steuervorteile";
    if (empty) empty.hidden = shown !== 0;
  }
  if (input) input.addEventListener("input", filter);
  chips.forEach(function (b) {
    b.addEventListener("click", function () {
      sit = b.dataset.sit;
      chips.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      filter();
    });
  });
})();

// Print buttons (all pages)
document.addEventListener("click", function (e) {
  if (e.target.closest && e.target.closest("[data-print]")) window.print();
});
