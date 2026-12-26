/* Tekstry — 3D hero scene (Three.js r160, MIT licence: see assets/vendor/THREE-LICENSE.txt)
   A glowing violet open book (dark glass slabs with luminous wireframe edges and bright
   type lines) floating in a near-black space, with violet wireframe shapes, soft additive
   glow sprites and violet dust.
   Kept light for mid-range phones: low geometry, capped pixel ratio, no shadows, no
   post-processing (bloom is faked with additive sprites), and the render loop stops when
   the hero is off screen or the tab is hidden.

   Three.js is loaded from a pinned CDN copy only when the hero is about to animate.
   If both sources fail, the caller keeps the static poster image. */

var THREE = null;
var THREE_SOURCES = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js',
  'https://unpkg.com/three@0.160.0/build/three.module.min.js'
];

function loadThree() {
  var i = 0;
  function next() {
    if (i >= THREE_SOURCES.length) { return Promise.reject(new Error('Three.js could not be loaded')); }
    var url = THREE_SOURCES[i++];
    return import(url).catch(next);
  }
  return next();
}

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

function webglAvailable() {
  try {
    var c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

function roundedRectShape(w, d, r) {
  var s = new THREE.Shape();
  var x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/* Soft rounded slab, lying flat (thickness along Y). */
function slab(w, d, thick, radius, material, segments) {
  var bevel = Math.min(0.03, thick * 0.28);
  var geo = new THREE.ExtrudeGeometry(roundedRectShape(w, d, radius), {
    depth: Math.max(0.005, thick - bevel * 2),
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: segments || 4,
    steps: 1
  });
  geo.center();
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

/* Add luminous wireframe edges to a slab mesh (child, so it follows the mesh). */
function addEdges(mesh, lineMat, threshold) {
  var edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, threshold || 30), lineMat);
  mesh.add(edges);
  return edges;
}

/* Dark violet studio environment drawn on a canvas, used for glassy reflections. */
function makeEnvTexture() {
  var c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  var ctx = c.getContext('2d');
  var g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#241536');
  g.addColorStop(0.42, '#120c1e');
  g.addColorStop(0.6, '#3a1c66');
  g.addColorStop(0.8, '#0c0814');
  g.addColorStop(1, '#06050a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  function blob(x, y, r, col) {
    var rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  blob(372, 66, 130, 'rgba(237,224,255,.95)');
  blob(120, 104, 92, 'rgba(196,181,253,.6)');
  blob(250, 26, 86, 'rgba(250,244,255,.85)');
  blob(478, 156, 76, 'rgba(168,85,247,.75)');
  blob(40, 190, 74, 'rgba(124,58,237,.5)');
  var tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Soft round glow used for the faked bloom sprites. */
function makeGlowTexture() {
  var c = document.createElement('canvas');
  c.width = c.height = 128;
  var ctx = c.getContext('2d');
  var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(221,196,255,1)');
  g.addColorStop(0.28, 'rgba(168,85,247,.72)');
  g.addColorStop(0.62, 'rgba(124,58,237,.24)');
  g.addColorStop(1, 'rgba(124,58,237,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  var tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Particle dot. */
function makeDotTexture() {
  var c = document.createElement('canvas');
  c.width = c.height = 64;
  var ctx = c.getContext('2d');
  var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(245,236,255,1)');
  g.addColorStop(0.32, 'rgba(196,181,253,.9)');
  g.addColorStop(1, 'rgba(168,85,247,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  var tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function mountHero3D(canvas, opts) {
  opts = opts || {};
  if (!canvas || !webglAvailable()) { return Promise.resolve(null); }
  return loadThree().then(function (mod) {
    THREE = mod;
    return buildScene(canvas, opts);
  });
}

function buildScene(canvas, opts) {

  var container = canvas.parentElement;
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      alpha: true,
      antialias: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: true
    });
  } catch (e) {
    return null;
  }

  var isSmall = window.innerWidth < 820;
  var maxDpr = isSmall ? 1.25 : 1.6;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setClearColor(0x000000, 0);

  var scene = new THREE.Scene();
  var envTex = makeEnvTexture();
  scene.environment = envTex;
  var glowTex = makeGlowTexture();
  var dotTex = makeDotTexture();

  var camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
  var camBase = new THREE.Vector3(0, 0.5, 7.8);

  /* ---------- Lights ---------- */
  scene.add(new THREE.HemisphereLight(0xc4b5fd, 0x0a0712, 0.8));
  var key = new THREE.DirectionalLight(0xe9dcff, 2.3);
  key.position.set(3.4, 5.6, 4.4);
  scene.add(key);
  var violetFill = new THREE.PointLight(0xa855f7, 34, 18, 2);
  violetFill.position.set(-2.8, 1.3, 2.6);
  scene.add(violetFill);
  var violetTop = new THREE.PointLight(0xc4b5fd, 18, 14, 2);
  violetTop.position.set(2.4, 2.6, 2.2);
  scene.add(violetTop);
  var rim = new THREE.DirectionalLight(0x7c3aed, 1.8);
  rim.position.set(-3.2, -1.6, -3.5);
  scene.add(rim);

  /* ---------- Materials ---------- */
  var pageMat = new THREE.MeshStandardMaterial({ color: 0x1c1334, roughness: 0.4, metalness: 0.55, emissive: 0x2b1060, emissiveIntensity: 0.55 });
  var coverMat = new THREE.MeshStandardMaterial({ color: 0x2a1452, roughness: 0.26, metalness: 0.88 });
  var solidMat = new THREE.MeshStandardMaterial({ color: 0x3b2170, roughness: 0.2, metalness: 0.85, emissive: 0x2a1058, emissiveIntensity: 0.7, flatShading: true });
  var brightMat = new THREE.MeshBasicMaterial({ color: 0xc4b5fd });
  var accentMat = new THREE.MeshBasicMaterial({ color: 0xa855f7 });
  var edgeMat = new THREE.LineBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.9 });
  var edgeSoftMat = new THREE.LineBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.45 });
  var wireMat = new THREE.LineBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.9 });
  var wireLightMat = new THREE.LineBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.75 });

  /* ---------- World ---------- */
  var world = new THREE.Group();
  scene.add(world);

  /* ---------- Open book ---------- */
  var book = new THREE.Group();
  world.add(book);

  [-1, 1].forEach(function (side) {
    var half = new THREE.Group();
    half.position.set(0, 0, 0.02);
    half.rotation.z = side * 0.115; /* outer edges slightly up, gutter low */

    var cover = slab(1.42, 1.06, 0.06, 0.09, coverMat);
    cover.position.set(side * 0.73, -0.085, 0);
    addEdges(cover, edgeMat, 32);
    half.add(cover);

    var pages = slab(1.3, 0.94, 0.15, 0.055, pageMat);
    pages.position.set(side * 0.69, 0.025, 0);
    addEdges(pages, edgeSoftMat, 40);
    half.add(pages);

    /* Clean "page content" bars: a bright heading and three lines of type. */
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.018, 0.07), accentMat);
    head.position.set(side * 0.67, 0.108, 0.29);
    half.add(head);

    [0.66, 0.55, 0.38].forEach(function (w, i) {
      var line = new THREE.Mesh(new THREE.BoxGeometry(w, 0.014, 0.042), brightMat);
      line.position.set(side * 0.66, 0.104, 0.16 - i * 0.125);
      half.add(line);
    });

    book.add(half);
  });

  /* Bookmark ribbon */
  var ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.016, 0.8), accentMat);
  ribbon.position.set(0.03, 0.055, 0.52);
  ribbon.rotation.x = 0.2;
  book.add(ribbon);

  /* Faked bloom: two soft additive glow sprites behind the book. */
  function addGlow(parent, color, opacity, sx, sy, pos) {
    var m = new THREE.SpriteMaterial({
      map: glowTex, color: color, transparent: true, opacity: opacity,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    var s = new THREE.Sprite(m);
    s.scale.set(sx, sy, 1);
    s.position.set(pos[0], pos[1], pos[2]);
    parent.add(s);
    return s;
  }
  addGlow(book, 0x9333ea, 0.5, 4.9, 4.1, [0, -0.05, -0.7]);
  addGlow(book, 0x6d28d9, 0.4, 7.4, 6.2, [0, -0.1, -1.3]);
  addGlow(book, 0xc4b5fd, 0.3, 2.3, 1.2, [0, 0.1, 0.05]);

  book.rotation.x = 0.5;
  book.rotation.y = -0.12;

  /* ---------- Floating shapes (wireframe + a few dark solids) ---------- */
  var shapes = [];
  function addShape(mesh, pos, rx, wr, amp, speed, phase) {
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rx[0], rx[1], rx[2]);
    mesh.userData = { baseY: pos[1], amp: amp, speed: speed, phase: phase, rx: rx, wr: wr };
    world.add(mesh);
    shapes.push(mesh);
    return mesh;
  }

  var ring = addShape(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.TorusGeometry(0.36, 0.1, 6, 22)), wireMat),
    [1.5, 0.95, -0.35], [0.9, 0.4, 0.2], [0.18, 0.42, 0], 0.1, 0.55, 0.2);
  var ico = addShape(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.33, 0)), wireLightMat),
    [-1.4, 1.05, 0.25], [0.4, 0.2, 0.1], [0.22, 0.3, 0.1], 0.11, 0.62, 1.9);
  var ball = addShape(new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), solidMat),
    [1.15, 1.5, 0.85], [0, 0, 0], [0, 0, 0], 0.09, 0.7, 3.4);
  var octa = addShape(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.OctahedronGeometry(0.22, 0)), wireMat),
    [-0.8, 1.6, -0.75], [0.3, 0.5, 0.2], [0.3, 0.42, 0.15], 0.13, 0.5, 4.4);
  var ring2 = addShape(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.TorusGeometry(0.2, 0.055, 5, 16)), wireLightMat),
    [0.35, 1.78, -0.3], [0.35, 0.2, 0.6], [0.2, 0.34, 0.1], 0.1, 0.68, 5.2);
  var gem = addShape(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.OctahedronGeometry(0.12, 0)), wireLightMat),
    [-1.85, 0.25, -0.15], [0.3, 0.4, 0.2], [0.25, 0.35, 0.2], 0.1, 0.58, 2.6);

  /* ---------- Violet dust ---------- */
  var particleCount = isSmall ? 64 : 150;
  var pPos = new Float32Array(particleCount * 3);
  for (var i = 0; i < particleCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 9.5;
    pPos[i * 3 + 1] = (Math.random() - 0.5) * 5.2;
    pPos[i * 3 + 2] = -3.2 + Math.random() * 4.6;
  }
  var pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  var pMat = new THREE.PointsMaterial({
    size: 0.075,
    map: dotTex,
    color: 0xc4b5fd,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  var points = new THREE.Points(pGeo, pMat);
  world.add(points);

  /* ---------- Layout ---------- */
  var basePos = new THREE.Vector3(1.9, 0, 0);
  var baseScale = 1;
  var baseRotY = -0.35;

  function layout() {
    var w = container.clientWidth || window.innerWidth;
    var h = container.clientHeight || window.innerHeight;
    var aspect = w / h;
    var mobile = aspect < 0.85 || w < 700;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.6));
    renderer.setSize(w, h, false);
    camera.aspect = aspect;

    if (mobile) {
      /* Keep the book centred at about 67% of the screen width from the left,
         scaled to the screen width, and wholly inside the top 30% of the hero. */
      baseScale = clamp(0.72 * (aspect / 0.46), 0.56, 0.76);
      basePos.set(0.02, (0.5 - 0.67 * aspect) * 6.68, 0);
      camBase.set(0, 0.35, 9.7);
      ring.position.set(1.02, 1.5, -0.4);
      ico.position.set(-0.95, 1.42, 0.1);
      ball.position.set(0.78, 1.85, 0.5);
      octa.position.set(-0.46, 1.92, -0.5);
      ring2.position.set(0.1, 1.98, -0.1);
      gem.position.set(-1.25, 0.9, -0.2);
    } else {
      basePos.set(aspect > 1.45 ? 2.05 : 1.65, 0.02, 0);
      baseScale = aspect > 1.45 ? 1 : 0.88;
      camBase.set(0, 0.55, 7.9);
      ring.position.set(1.42, 0.92, -0.4);
      ico.position.set(-1.45, 1.05, 0.25);
      ball.position.set(1.05, 1.5, 0.85);
      octa.position.set(-0.85, 1.6, -0.75);
      ring2.position.set(0.3, 1.78, -0.3);
      gem.position.set(-1.85, 0.25, -0.15);
    }
    shapes.forEach(function (m) { m.userData.baseY = m.position.y; });

    camera.updateProjectionMatrix();
    camera.position.copy(camBase);
    camera.lookAt(0, 0, 0);
  }
  layout();

  /* ---------- Loop state ---------- */
  var raf = 0;
  var running = true;
  var visible = true;
  var startedAt = performance.now();
  var last = startedAt;
  var t = 0;
  var ready = false;
  var pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  function frame(now) {
    raf = 0;
    if (!running || !visible || document.hidden) { return; }

    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;

    var p = easeOutCubic(clamp((now - startedAt) / 1900, 0, 1));
    var k = Math.min(1, dt * 3.5);
    pointer.x += (pointer.tx - pointer.x) * k;
    pointer.y += (pointer.ty - pointer.y) * k;

    var sy = clamp(window.scrollY / Math.max(1, container.clientHeight), 0, 1);

    world.position.set(
      basePos.x + pointer.x * 0.16,
      basePos.y + Math.sin(t * 0.62) * 0.11 - (1 - p) * 0.42 - sy * 0.2,
      0
    );
    world.scale.setScalar(baseScale * (0.74 + 0.26 * p));
    world.rotation.y = baseRotY + (1 - p) * 0.55 + Math.sin(t * 0.24) * 0.32 + pointer.x * 0.24 - sy * 0.3;
    world.rotation.x = 0.02 + Math.sin(t * 0.2) * 0.03 + pointer.y * 0.08;

    book.rotation.x = 0.5 + Math.sin(t * 0.5) * 0.035;
    book.rotation.z = Math.sin(t * 0.38) * 0.03;
    ribbon.rotation.x = 0.2 + Math.sin(t * 0.9 + 0.6) * 0.05;

    for (var s = 0; s < shapes.length; s++) {
      var m = shapes[s];
      var u = m.userData;
      m.position.y = u.baseY + Math.sin(t * u.speed + u.phase) * u.amp;
      m.rotation.x = u.rx[0] + t * u.wr[0];
      m.rotation.y = u.rx[1] + t * u.wr[1];
      m.rotation.z = u.rx[2] + t * u.wr[2];
    }

    points.rotation.y = t * 0.022;
    points.position.y = Math.sin(t * 0.22) * 0.1;

    camera.position.set(
      camBase.x + pointer.x * 0.26,
      camBase.y - pointer.y * 0.16 - sy * 0.4,
      camBase.z
    );
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);

    if (!ready) {
      ready = true;
      if (typeof opts.onReady === 'function') { opts.onReady(); }
    }
    raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (!raf && running && visible && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  /* ---------- Pause when the hero is off screen or the tab is hidden ---------- */
  var io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) { kick(); } else { stop(); }
    }, { threshold: 0.01 });
    io.observe(container);
  }
  function onVisibility() {
    if (document.hidden) { stop(); } else { kick(); }
  }
  document.addEventListener('visibilitychange', onVisibility);

  /* ---------- Pointer parallax (desktop pointers only) ---------- */
  var finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  function onPointerMove(e) {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  }
  if (finePointer) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
  }

  /* ---------- Resize ---------- */
  var resizeTimer = 0;
  function onResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      layout();
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }, 120);
  }
  window.addEventListener('resize', onResize, { passive: true });
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(onResize);
    ro.observe(container);
  }

  /* ---------- Context loss: stop cleanly, poster takes over ---------- */
  function onContextLost(e) {
    e.preventDefault();
    running = false;
    stop();
    if (typeof opts.onFail === 'function') { opts.onFail(); }
  }
  canvas.addEventListener('webglcontextlost', onContextLost, false);

  kick();

  return {
    destroy: function () {
      running = false;
      stop();
      if (io) { io.disconnect(); }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      try { renderer.dispose(); } catch (e) { /* noop */ }
      if (envTex && envTex.dispose) { envTex.dispose(); }
    }
  };
}
