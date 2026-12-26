/* Tekstry — page motion: nav state, scroll reveals, lazy 3D hero loader. */
(function () {
  'use strict';

  var doc = document;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* ---------- Nav: solid background after a short scroll ---------- */
  var nav = doc.getElementById('nav');
  var ticking = false;
  function onScroll() {
    if (ticking) { return; }
    ticking = true;
    window.requestAnimationFrame(function () {
      if (nav) { nav.classList.toggle('scrolled', window.scrollY > 24); }
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Scroll reveals (IntersectionObserver, text shows with no JS) ---------- */
  var reveals = Array.prototype.slice.call(doc.querySelectorAll('.reveal'));
  if (!('IntersectionObserver' in window) || reduce.matches) {
    reveals.forEach(function (el) { el.classList.add('in'); });
  } else {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -7% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { revealObserver.observe(el); });
  }

  /* ---------- 3D hero: load after the page text, only when it makes sense ---------- */
  var hero = doc.getElementById('top');
  var canvas = doc.getElementById('hero-canvas');
  var handle = null;
  var started = false;

  function canRun3D() {
    if (reduce.matches) { return false; }
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.saveData) { return false; }
    return true;
  }

  function start3D() {
    if (started || !hero || !canvas || !canRun3D()) { return; }
    started = true;
    import('./hero3d.js').then(function (mod) {
      return mod.mountHero3D(canvas, {
        onReady: function () { hero.classList.add('has-gl'); }
      });
    }).then(function (h) {
      handle = h || null;
      if (handle && !canRun3D()) { stop3D(); }
    }).catch(function (err) {
      if (window.console && console.warn) { console.warn('Tekstry: 3D hero not started.', err); }
      hero.classList.remove('has-gl');
    });
  }

  function stop3D() {
    if (handle && typeof handle.destroy === 'function') { handle.destroy(); }
    handle = null;
    if (hero) { hero.classList.remove('has-gl'); }
  }

  function schedule3D() {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(start3D, { timeout: 2200 });
    } else {
      window.setTimeout(start3D, 600);
    }
  }

  if (doc.readyState === 'complete') {
    schedule3D();
  } else {
    window.addEventListener('load', schedule3D, { once: true });
  }

  if (reduce.addEventListener) {
    reduce.addEventListener('change', function () {
      if (reduce.matches) { stop3D(); }
    });
  }
})();
