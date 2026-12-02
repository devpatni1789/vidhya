(() => {
  "use strict";

  const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = reduceQuery.matches;

  /* ========================================================================
     1. DOM REFERENCES
     ======================================================================== */
  const progressBar = document.getElementById("scrollProgressBar");
  const toranBanner = document.getElementById("toranBanner");
  const gateStage = document.getElementById("gate");
  const doorLeft = document.getElementById("doorLeft");
  const doorRight = document.getElementById("doorRight");
  const royalSeal = document.getElementById("royalSeal");
  const heroInner = document.getElementById("heroInner");
  const scrollMandala = document.getElementById("scrollMandala");
  const scrollCue = document.getElementById("scrollCue");

  const hastMelapSvg = document.getElementById("hastMelapSvg");
  const knotDrawPath = document.getElementById("knotDrawPath");

  const timelineStage = document.getElementById("timelineStage");
  const timelineDrawLine = document.getElementById("timelineDrawLine");

  const routeCard = document.getElementById("routeCard");
  const routeActivePath = document.getElementById("routeActivePath");
  const royalConvoy = document.getElementById("royalConvoy");
  const palaceSkyline = document.getElementById("palaceSkyline");
  const playRouteBtn = document.getElementById("playRouteBtn");

  const sideDots = Array.from(document.querySelectorAll(".side-dot"));
  const sections = Array.from(document.querySelectorAll("section[id]"));
  const sectionHeaders = Array.from(document.querySelectorAll(".section-header"));
  const timelineCards = Array.from(document.querySelectorAll(".timeline-card"));
  const revealTargets = Array.from(
    document.querySelectorAll(".reveal-up, .reveal-left, .reveal-right, .reveal-scale")
  );

  /* ========================================================================
     2. MATH + WRITE HELPERS
     Every scroll-driven value is clamped, eased and written only when it
     actually changes. Writes are transform / opacity / dash-offset only.
     ======================================================================== */
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  // Progress of a story "beat" between two points of the gate timeline
  const beat = (g, from, to) => easeOutCubic(clamp01((g - from) / (to - from)));

  const writeCache = new WeakMap();
  function cachedWrite(el, key, value, apply) {
    if (!el) return;
    let cache = writeCache.get(el);
    if (!cache) {
      cache = new Map();
      writeCache.set(el, cache);
    }
    if (cache.get(key) === value) return;
    cache.set(key, value);
    apply(value);
  }
  const setStyle = (el, prop, value) =>
    cachedWrite(el, prop, value, (v) => el.style.setProperty(prop, v));
  const setAttr = (el, name, value) =>
    cachedWrite(el, "attr:" + name, value, (v) => el.setAttribute(name, v));

  /* ========================================================================
     3. SVG PATH LENGTH INITIALIZATIONS
     ======================================================================== */
  const timelineLen = timelineDrawLine ? timelineDrawLine.getTotalLength() : 800;
  if (timelineDrawLine) {
    timelineDrawLine.style.strokeDasharray = `${timelineLen}`;
    timelineDrawLine.style.strokeDashoffset = `${timelineLen}`;
  }

  const routeLen = routeActivePath ? routeActivePath.getTotalLength() : 900;
  if (routeActivePath) {
    routeActivePath.style.strokeDasharray = `${routeLen}`;
    routeActivePath.style.strokeDashoffset = `${routeLen}`;
  }

  const knotLen = knotDrawPath ? knotDrawPath.getTotalLength() : 260;
  if (knotDrawPath) {
    knotDrawPath.style.strokeDasharray = `${knotLen}`;
    knotDrawPath.style.strokeDashoffset = `${knotLen}`;
  }

  /* ========================================================================
     4. CACHED LAYOUT METRICS
     Positions are measured once (load, resize, font load, content change)
     and never read per frame, so scrolling triggers zero forced layouts.
     offsetTop is used instead of getBoundingClientRect so that transforms
     applied during reveals cannot skew the measurements.
     ======================================================================== */
  const metrics = {
    gateRange: 1,
    docMax: 1,
    knotTop: 0,
    timeTop: 0,
    timeH: 1,
    routeTop: 0,
    routeH: 1,
    sections: [],
    headers: [],
    cards: [],
  };

  function docTop(el) {
    let y = 0;
    for (let n = el; n; n = n.offsetParent) y += n.offsetTop;
    return y;
  }

  function measure() {
    const vh = window.innerHeight;
    metrics.gateRange = Math.max(1, gateStage ? gateStage.offsetHeight - vh : 1);
    metrics.docMax = Math.max(1, document.documentElement.scrollHeight - vh);

    if (hastMelapSvg) metrics.knotTop = docTop(hastMelapSvg.parentElement || hastMelapSvg);
    if (timelineStage) {
      metrics.timeTop = docTop(timelineStage);
      metrics.timeH = Math.max(1, timelineStage.offsetHeight);
    }
    if (routeCard) {
      metrics.routeTop = docTop(routeCard);
      metrics.routeH = Math.max(1, routeCard.offsetHeight);
    }

    metrics.sections = sections.map((s) => ({ id: s.id, top: docTop(s) }));
    metrics.headers = sectionHeaders.map((el) => ({ el, top: docTop(el) }));
    metrics.cards = timelineCards.map((card) => ({
      node: card.querySelector(".timeline-node"),
      // Fraction of the spine at which this card's node sits
      rel: timelineStage ? (docTop(card) - metrics.timeTop + 43) / metrics.timeH : 0,
      lit: null,
    }));
  }

  /* ========================================================================
     5. UNIFIED SCROLL CHOREOGRAPHY
     One smoothed clock (exponential ease toward the scroll-derived target)
     drives every scroll-linked element, so gate, hero, elephants, mandala,
     timeline and procession always move in step. Rendering happens in a
     single rAF pass, and the loop sleeps as soon as everything settles.
     ======================================================================== */
  const keys = ["g", "knot", "time", "route", "tilt"];
  const target = { g: 0, knot: 0, time: 0, route: 0, tilt: 0 };
  const current = { g: 0, knot: 0, time: 0, route: 0, tilt: 0 };

  // Hero layers: each element enters on its own beat of the gate story
  const heroLayers = [
    ["--h1", 0.14, 0.44], // crest
    ["--h2", 0.2, 0.5], // shree lines
    ["--h3", 0.26, 0.56], // kankotri rule
    ["--h4", 0.34, 0.7], // couple names
    ["--h5", 0.5, 0.8], // date banner
    ["--h6", 0.6, 0.9], // call to action
  ];

  let manualStart = 0; // performance time when the procession button was pressed
  const manualDuration = 3800;
  let lastScrollY = window.scrollY;
  let lastFrameTime = 0;
  let rafId = 0;
  let activeDotId = null;
  let activeDotSet = false;

  function computeTargets(now) {
    const sy = window.scrollY;
    const vh = window.innerHeight;
    const dy = sy - lastScrollY;
    lastScrollY = sy;

    target.g = clamp01(sy / metrics.gateRange);
    target.knot = clamp01((vh * 0.9 - (metrics.knotTop - sy)) / (vh * 0.48));
    target.time = clamp01((vh * 0.65 - (metrics.timeTop - sy)) / metrics.timeH);
    // Toran reacts to scroll velocity, then springs back to rest
    target.tilt = prefersReducedMotion ? 0 : Math.max(-0.9, Math.min(0.9, dy * 0.04));

    if (manualStart) {
      const p = clamp01((now - manualStart) / manualDuration);
      target.route = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      if (p >= 1) {
        manualStart = 0;
        spawnPetalBurst(34);
      }
    } else {
      const start = vh * 0.9;
      const end = vh * 0.18;
      const rectTop = metrics.routeTop - sy;
      target.route = clamp01((start - rectTop) / (start - end + metrics.routeH * 0.35));
    }
  }

  function render(c) {
    const sy = window.scrollY;
    const vh = window.innerHeight;
    const reduced = prefersReducedMotion;
    const g = reduced ? 1 : c.g;

    // Reading progress: transform only, never width (width forces layout)
    setStyle(progressBar, "transform", `scaleX(${clamp01(sy / metrics.docMax).toFixed(4)})`);

    // Toran garland sway
    setStyle(toranBanner, "transform", `skewX(${c.tilt.toFixed(2)}deg)`);

    // Palace gates: one eased leaf movement across the first 82% of the stage
    const doors = easeInOutCubic(clamp01(g / 0.82));
    setStyle(doorLeft, "transform", `translate3d(${(-doors * 102).toFixed(2)}%, 0, 0)`);
    setStyle(doorRight, "transform", `translate3d(${(doors * 102).toFixed(2)}%, 0, 0)`);

    // Royal seal melts away as the gates begin to part
    const sealOpacity = 1 - beat(g, 0, 0.22);
    setStyle(royalSeal, "opacity", sealOpacity.toFixed(3));
    setStyle(royalSeal, "pointer-events", sealOpacity < 0.08 ? "none" : "auto");
    setStyle(scrollCue, "opacity", clamp01(1 - g / 0.12).toFixed(3));

    // Mandala: slow rotation, fades in as the gates open
    if (scrollMandala) {
      setStyle(scrollMandala, "transform", reduced ? "rotate(0deg)" : `rotate(${(g * 95).toFixed(2)}deg)`);
      setStyle(scrollMandala, "opacity", (0.3 + 0.7 * beat(g, 0.04, 0.55)).toFixed(3));
    }

    // Hero: staggered layers, elephants, and an exit as the stage unpins
    if (heroInner) {
      for (const [name, from, to] of heroLayers) {
        setStyle(heroInner, name, reduced ? "1" : beat(g, from, to).toFixed(3));
      }
      setStyle(heroInner, "--pE", reduced ? "1" : beat(g, 0.3, 0.78).toFixed(3));
      setStyle(heroInner, "--hx", reduced ? "0" : beat(g, 0.9, 1).toFixed(3));
    }

    // Hast Melap sacred knot
    if (knotDrawPath) {
      setStyle(knotDrawPath, "stroke-dashoffset", (knotLen * (1 - c.knot)).toFixed(2));
    }

    // Timeline golden spine, plus each node lighting as the spine reaches it
    if (timelineDrawLine) {
      setStyle(timelineDrawLine, "stroke-dashoffset", (timelineLen * (1 - c.time)).toFixed(2));
    }
    for (const card of metrics.cards) {
      const lit = c.time >= card.rel - 0.01;
      if (card.node && card.lit !== lit) {
        card.lit = lit;
        card.node.classList.toggle("is-lit", lit);
      }
    }

    // Hathi-Ghoda procession
    if (routeActivePath) {
      setStyle(routeActivePath, "stroke-dashoffset", (routeLen * (1 - c.route)).toFixed(2));
    }
    if (royalConvoy && routeActivePath) {
      const pt = routeActivePath.getPointAtLength(routeLen * (0.08 + c.route * 0.72));
      setAttr(royalConvoy, "transform", `translate(${(pt.x - 165).toFixed(1)}, ${(pt.y - 140).toFixed(1)})`);
    }
    if (palaceSkyline) {
      setAttr(palaceSkyline, "transform", `translate(${(-c.route * 46).toFixed(1)}, 0)`);
    }

    // Section headers ease upward and dim as they leave the top of the screen
    if (!reduced) {
      for (const h of metrics.headers) {
        const leave = clamp01((vh * 0.12 - (h.top - sy)) / (vh * 0.25));
        setStyle(h.el, "--leave", leave.toFixed(3));
      }
    }

    // Active side navigation dot (pure math on cached section positions)
    const probe = sy + vh * 0.45;
    let currentId = metrics.sections[0] ? metrics.sections[0].id : "gate";
    for (const s of metrics.sections) {
      if (s.top <= probe) currentId = s.id;
    }
    if (!activeDotSet || currentId !== activeDotId) {
      activeDotSet = true;
      activeDotId = currentId;
      sideDots.forEach((dot) => dot.classList.toggle("active", dot.dataset.section === currentId));
    }
  }

  function tick(now) {
    rafId = 0;
    const dt = lastFrameTime ? Math.min(0.05, (now - lastFrameTime) / 1000) : 1 / 60;
    lastFrameTime = now;

    computeTargets(now);

    let settled = true;
    if (prefersReducedMotion) {
      keys.forEach((key) => (current[key] = target[key]));
    } else {
      // Frame-rate independent exponential smoothing (~90ms time constant)
      const k = 1 - Math.exp(-dt * 11);
      for (const key of keys) {
        const diff = target[key] - current[key];
        if (Math.abs(diff) > 0.0005) {
          current[key] += diff * k;
          settled = false;
        } else {
          current[key] = target[key];
        }
      }
    }

    if (manualStart) {
      // The procession button plays on its own exact timing
      current.route = target.route;
      settled = false;
    }

    render(current);

    if (!settled) schedule();
  }

  function schedule() {
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  window.addEventListener("scroll", schedule, { passive: true });

  let measureRaf = 0;
  function measureSoon() {
    if (measureRaf) return;
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0;
      measure();
      schedule();
    });
  }
  window.addEventListener("resize", measureSoon, { passive: true });
  window.addEventListener("load", measureSoon);
  window.addEventListener("pageshow", measureSoon);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(measureSoon);
  }
  if ("ResizeObserver" in window) {
    new ResizeObserver(measureSoon).observe(document.body);
  }

  if (playRouteBtn) {
    playRouteBtn.addEventListener("click", () => {
      manualStart = performance.now();
      schedule();
    });
  }

  /* ========================================================================
     6. CALM, ONE-SHOT REVEALS
     Targets enter in a short stagger so no more than a few animate at once.
     ======================================================================== */
  let revealObserver = null;

  function setupReveals() {
    if (prefersReducedMotion || !("IntersectionObserver" in window)) {
      if (revealObserver) {
        revealObserver.disconnect();
        revealObserver = null;
      }
      revealTargets.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    if (revealObserver) return;

    revealObserver = new IntersectionObserver(
      (entries) => {
        const hits = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        hits.forEach((entry, i) => {
          const el = entry.target;
          revealObserver.unobserve(el);
          el.style.transitionDelay = `${Math.min(i * 90, 360)}ms`;
          el.classList.add("is-visible");

          const done = (ev) => {
            if (ev.propertyName !== "opacity") return;
            el.style.transitionDelay = "";
            el.removeEventListener("transitionend", done);
          };
          el.addEventListener("transitionend", done);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    );

    revealTargets.forEach((el) => {
      if (!el.classList.contains("is-visible")) revealObserver.observe(el);
    });
  }

  function onMotionPreferenceChange(e) {
    prefersReducedMotion = e.matches;
    setupReveals();
    lastFrameTime = 0;
    measureSoon();
  }
  if (reduceQuery.addEventListener) {
    reduceQuery.addEventListener("change", onMotionPreferenceChange);
  } else if (reduceQuery.addListener) {
    reduceQuery.addListener(onMotionPreferenceChange);
  }

  /* ========================================================================
     7. LIVE WEDDING FUNCTIONS COUNTDOWN
     ======================================================================== */
  const cdHeading = document.getElementById("countdownHeading");
  const cdDays = document.getElementById("cdDays");
  const cdHours = document.getElementById("cdHours");
  const cdMinutes = document.getElementById("cdMinutes");
  const cdSeconds = document.getElementById("cdSeconds");

  const milestones = [
    { date: new Date("2026-12-05T09:00:00+05:30"), label: "ચાલ્લો (05/12/2026) • Countdown to Challo" },
    { date: new Date("2026-12-07T18:00:00+05:30"), label: "ફૂલેકું (07/12/2026) • Countdown to Fuleku" },
    { date: new Date("2026-12-10T18:00:00+05:30"), label: "વરઘોડો (10/12/2026) • Countdown to Varghodo" },
    { date: new Date("2026-12-10T23:59:59+05:30"), label: "હસ્ત મેળાપ (10/12/2026 રાત્રે ૧૨:૦૦ વાગ્યે) • Hast Melap" },
  ];

  function updateCountdown() {
    if (!cdDays || !cdHours || !cdMinutes || !cdSeconds) return;
    const now = Date.now();
    const nextEvent = milestones.find((m) => m.date.getTime() > now);

    if (!nextEvent) {
      if (cdHeading) cdHeading.textContent = "શુભ લગ્નોત્સવ સંપન્ન • Forever Blessed Together";
      cdDays.textContent = "00";
      cdHours.textContent = "00";
      cdMinutes.textContent = "00";
      cdSeconds.textContent = "00";
      return;
    }

    if (cdHeading) cdHeading.textContent = nextEvent.label;
    const diff = nextEvent.date.getTime() - now;
    const d = Math.floor(diff / (1000 * 60 * 60 * 24));
    const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const m = Math.floor((diff / (1000 * 60)) % 60);
    const s = Math.floor((diff / 1000) % 60);

    cdDays.textContent = String(d).padStart(2, "0");
    cdHours.textContent = String(h).padStart(2, "0");
    cdMinutes.textContent = String(m).padStart(2, "0");
    cdSeconds.textContent = String(s).padStart(2, "0");
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  /* ========================================================================
     8. FLOATING MARIGOLD & ROSE PETALS CANVAS (DPR-aware)
     ======================================================================== */
  const canvas = document.getElementById("petals-canvas");
  const ctx = canvas ? canvas.getContext("2d") : null;
  const petals = [];
  const petalColors = ["#d97706", "#e5a93c", "#9e1929", "#faeaad", "#d95d5d"];
  let canvasDpr = 1;
  let canvasW = window.innerWidth;
  let canvasH = window.innerHeight;

  function resizeCanvas() {
    if (!canvas) return;
    canvasDpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasW = window.innerWidth;
    canvasH = window.innerHeight;
    canvas.width = Math.round(canvasW * canvasDpr);
    canvas.height = Math.round(canvasH * canvasDpr);
  }

  function createPetal(burst = false) {
    return {
      x: burst ? canvasW * 0.5 + (Math.random() - 0.5) * 240 : Math.random() * canvasW,
      y: burst ? canvasH * 0.55 + (Math.random() - 0.5) * 140 : -20 - Math.random() * canvasH,
      size: 4.5 + Math.random() * 5.5,
      vx: burst ? (Math.random() - 0.5) * 6.5 : (Math.random() - 0.5) * 0.75,
      vy: burst ? -3.5 - Math.random() * 5.5 : 0.65 + Math.random() * 0.9,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.045,
      color: petalColors[Math.floor(Math.random() * petalColors.length)],
      alpha: 0.5 + Math.random() * 0.35,
      burst,
    };
  }

  function spawnPetalBurst(count = 30) {
    if (prefersReducedMotion || !ctx) return;
    // Cap the total so repeated bursts never flood the frame budget
    const room = Math.max(0, 90 - petals.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) petals.push(createPetal(true));
  }

  if (canvas && ctx && !prefersReducedMotion) {
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas, { passive: true });
    const ambient = canvasW < 600 ? 12 : 18;
    for (let i = 0; i < ambient; i++) petals.push(createPetal(false));

    function animatePetals() {
      ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
      ctx.clearRect(0, 0, canvasW, canvasH);
      for (let i = petals.length - 1; i >= 0; i--) {
        const p = petals[i];
        p.x += p.vx + Math.sin(p.y * 0.02) * 0.3;
        p.y += p.vy;
        p.rot += p.vRot;
        if (p.burst) p.vy += 0.11;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.48, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (p.y > canvasH + 30) {
          if (p.burst) {
            petals.splice(i, 1);
          } else {
            p.y = -20;
            p.x = Math.random() * canvasW;
          }
        }
      }
      requestAnimationFrame(animatePetals);
    }
    requestAnimationFrame(animatePetals);
  }

  /* ========================================================================
     9. CONTINUOUS INDIAN WEDDING INSTRUMENTAL (SHEHNAI + TANPURA + DHOLAK)
     ======================================================================== */
  const musicToggle = document.getElementById("musicToggle");
  const musicLabel = document.getElementById("musicLabel");

  let audioCtx = null;
  let masterGain = null;
  let droneNodes = [];
  let melodyTimer = null;
  let rhythmTimer = null;
  let musicPlaying = false;
  let melodyStep = 0;
  let beatStep = 0;

  // Traditional Auspicious Raag Bhupali Wedding Melody (Hz & Beats)
  // Scale: C5(523.25), D5(587.33), E5(659.25), G5(783.99), A5(880.00), C6(1046.50), A4(440.00), G4(392.00)
  const shehnaiPhrase = [
    { f: 523.25, d: 0.7 },
    { f: 587.33, d: 0.55 },
    { f: 659.25, d: 0.85 },
    { f: 783.99, d: 0.7 },
    { f: 659.25, d: 0.5 },
    { f: 587.33, d: 0.6 },
    { f: 523.25, d: 1.05 },
    { f: 0, d: 0.35 },
    { f: 659.25, d: 0.6 },
    { f: 783.99, d: 0.65 },
    { f: 880.0, d: 0.8 },
    { f: 1046.5, d: 1.1 },
    { f: 880.0, d: 0.6 },
    { f: 783.99, d: 0.7 },
    { f: 659.25, d: 0.65 },
    { f: 587.33, d: 0.65 },
    { f: 523.25, d: 1.2 },
    { f: 0, d: 0.5 },
  ];

  function ensureAudioContext() {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      audioCtx = new Ctor();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.0001;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return true;
  }

  function startTanpuraDrone() {
    if (!audioCtx || !masterGain || droneNodes.length) return;
    // Warm Sa (C3), Pa (G3), Sa (C4) strings
    const droneFreqs = [130.81, 196.0, 261.63];
    const droneFilter = audioCtx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 520;

    const droneGain = audioCtx.createGain();
    droneGain.gain.value = 0.14;
    droneFilter.connect(droneGain);
    droneGain.connect(masterGain);

    droneFreqs.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      osc.type = idx === 0 ? "triangle" : "sine";
      osc.frequency.value = freq;
      osc.detune.value = (idx - 1) * 3;
      osc.connect(droneFilter);
      osc.start();
      droneNodes.push(osc);
    });
  }

  function stopTanpuraDrone() {
    droneNodes.forEach((osc) => {
      try { osc.stop(); osc.disconnect(); } catch {}
    });
    droneNodes = [];
  }

  function playShehnaiNote(freq, durationSec, prevFreq) {
    if (!audioCtx || !masterGain || !musicPlaying || freq <= 0) return;
    const now = audioCtx.currentTime;

    const osc1 = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    osc1.type = "sawtooth";
    osc2.type = "triangle";

    // Expressive meend (portamento glide) from previous note
    const startFreq = prevFreq > 0 ? prevFreq : freq;
    osc1.frequency.setValueAtTime(startFreq, now);
    osc1.frequency.exponentialRampToValueAtTime(freq, now + 0.11);
    osc2.frequency.setValueAtTime(startFreq, now);
    osc2.frequency.exponentialRampToValueAtTime(freq, now + 0.11);

    // Subtle vocal vibrato
    const vib = audioCtx.createOscillator();
    const vibGain = audioCtx.createGain();
    vib.frequency.value = 5.2;
    vibGain.gain.value = 3.2;
    vib.connect(vibGain);
    vibGain.connect(osc1.frequency);
    vibGain.connect(osc2.frequency);

    // Warm nasal Shehnai / Bansuri formant filter
    const formant = audioCtx.createBiquadFilter();
    formant.type = "bandpass";
    formant.frequency.value = 1150;
    formant.Q.value = 1.1;

    const warmth = audioCtx.createBiquadFilter();
    warmth.type = "lowpass";
    warmth.frequency.value = 2100;

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.12);
    env.gain.setValueAtTime(0.09, now + durationSec * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.15);

    osc1.connect(formant);
    osc2.connect(formant);
    formant.connect(warmth);
    warmth.connect(env);
    env.connect(masterGain);

    osc1.start(now);
    osc2.start(now);
    vib.start(now);
    const stopAt = now + durationSec + 0.2;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    vib.stop(stopAt);
  }

  function scheduleNextMelody() {
    if (!musicPlaying) return;
    const prev = shehnaiPhrase[(melodyStep - 1 + shehnaiPhrase.length) % shehnaiPhrase.length];
    const curr = shehnaiPhrase[melodyStep % shehnaiPhrase.length];
    playShehnaiNote(curr.f, curr.d, prev.f);
    melodyStep = (melodyStep + 1) % shehnaiPhrase.length;
    melodyTimer = setTimeout(scheduleNextMelody, curr.d * 1000);
  }

  function playDholakBeat() {
    if (!audioCtx || !masterGain || !musicPlaying) return;
    const now = audioCtx.currentTime;
    const step = beatStep % 8;

    // Warm Baya low thump on beats 0, 3, 4
    if (step === 0 || step === 3 || step === 4) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(105, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    // Crisp Daya / Manjira chime on beats 2, 6
    if (step === 2 || step === 6) {
      const bell = audioCtx.createOscillator();
      const bGain = audioCtx.createGain();
      bell.type = "sine";
      bell.frequency.value = step === 2 ? 1567.98 : 2093.0;
      bGain.gain.setValueAtTime(0.018, now);
      bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      bell.connect(bGain);
      bGain.connect(masterGain);
      bell.start(now);
      bell.stop(now + 0.24);
    }

    beatStep = (beatStep + 1) % 8;
  }

  /* ---- Background track: the uploaded sacred-harmonies MP3 (looped) ---- */
  const BG_TRACK_URL = "background-music.mp3";
  const BG_VOLUME = 0.55;
  let bgAudio = null;
  let bgTrackOk = true;
  let bgFadeTimer = null;

  function getBgAudio() {
    if (!bgAudio) {
      bgAudio = new Audio(BG_TRACK_URL);
      bgAudio.loop = true;
      bgAudio.preload = "auto";
      bgAudio.volume = 0;
    }
    return bgAudio;
  }

  function fadeBg(to, ms, done) {
    const a = bgAudio;
    if (!a) return;
    if (bgFadeTimer) clearInterval(bgFadeTimer);
    const from = a.volume;
    const steps = Math.max(1, Math.round(ms / 50));
    let i = 0;
    bgFadeTimer = setInterval(() => {
      i += 1;
      // Ease-in-out so the swell and the fade-out both feel gentle
      const t = i / steps;
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      a.volume = Math.max(0, Math.min(1, from + (to - from) * eased));
      if (i >= steps) {
        clearInterval(bgFadeTimer);
        bgFadeTimer = null;
        if (done) done();
      }
    }, 50);
  }

  function setMusicUi(on) {
    if (musicToggle) musicToggle.setAttribute("aria-pressed", on ? "true" : "false");
    if (musicLabel) musicLabel.textContent = on ? "સંગીત ચાલુ" : "સંગીત";
  }

  function startWeddingMusic() {
    if (musicPlaying) return;

    if (bgTrackOk) {
      musicPlaying = true;
      setMusicUi(true);
      const a = getBgAudio();
      a.play()
        .then(() => {
          if (musicPlaying) fadeBg(BG_VOLUME, 2200);
        })
        .catch(() => {
          // Only fall back to the synthesized track if the file itself failed
          if (a.error) {
            bgTrackOk = false;
            musicPlaying = false;
            startWeddingMusic();
          } else {
            musicPlaying = false;
            setMusicUi(false);
          }
        });
      return;
    }

    startSynthMusic();
  }

  function startSynthMusic() {
    if (musicPlaying) return;
    if (!ensureAudioContext()) return;
    musicPlaying = true;

    const now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
    masterGain.gain.linearRampToValueAtTime(0.65, now + 0.6);

    startTanpuraDrone();
    scheduleNextMelody();
    rhythmTimer = setInterval(playDholakBeat, 380);

    if (musicToggle) musicToggle.setAttribute("aria-pressed", "true");
    if (musicLabel) musicLabel.textContent = "સંગીત ચાલુ";
  }

  function stopWeddingMusic() {
    if (!musicPlaying) return;
    musicPlaying = false;
    clearTimeout(melodyTimer);
    clearInterval(rhythmTimer);

    if (bgAudio && !bgAudio.paused) {
      const a = bgAudio;
      fadeBg(0, 1200, () => {
        if (!musicPlaying) a.pause();
      });
    }

    if (audioCtx && masterGain) {
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
    }
    setTimeout(() => {
      if (!musicPlaying) stopTanpuraDrone();
    }, 380);

    if (musicToggle) musicToggle.setAttribute("aria-pressed", "false");
    if (musicLabel) musicLabel.textContent = "સંગીત";
  }

  if (musicToggle) {
    musicToggle.addEventListener("click", () => {
      if (musicPlaying) {
        stopWeddingMusic();
      } else {
        startWeddingMusic();
      }
    });
  }

  // Royal Seal Click -> Smoothly Open Gates + Start Wedding Instrumental
  if (royalSeal && gateStage) {
    royalSeal.addEventListener("click", () => {
      const targetY = Math.max(1, gateStage.offsetHeight - window.innerHeight * 0.9);
      window.scrollTo({ top: targetY, behavior: "smooth" });
      spawnPetalBurst(36);
      if (!musicPlaying) startWeddingMusic();
    });
  }

  /* ========================================================================
     10. LANGUAGE SWITCH, PRINT & BLESSINGS CONTROLS
     ======================================================================== */
  const langToggle = document.getElementById("langToggle");
  const langLabel = document.getElementById("langLabel");
  const langModes = [
    { cls: "lang-both", label: "દ્વિભાષી" },
    { cls: "lang-gu", label: "ગુજરાતી" },
    { cls: "lang-en", label: "English" },
  ];
  let langIdx = 0;
  if (langToggle && langLabel) {
    langToggle.addEventListener("click", () => {
      langIdx = (langIdx + 1) % langModes.length;
      document.body.classList.remove("lang-both", "lang-gu", "lang-en");
      document.body.classList.add(langModes[langIdx].cls);
      langLabel.textContent = langModes[langIdx].label;
      // Language changes text height, so refresh the cached positions
      measureSoon();
    });
  }

  const printBtn = document.getElementById("printBtn");
  if (printBtn) {
    printBtn.addEventListener("click", () => window.print());
  }

  const showerBlessingsBtn = document.getElementById("showerBlessingsBtn");
  const blessingFeedback = document.getElementById("blessingFeedback");
  let blessingCount = 0;
  if (showerBlessingsBtn && blessingFeedback) {
    showerBlessingsBtn.addEventListener("click", () => {
      blessingCount += 1;
      spawnPetalBurst(48);
      if (!musicPlaying) startWeddingMusic();
      blessingFeedback.textContent = `કૃણાલ અને અંજલિને આપના હૃદયપૂર્વકના શુભાશીર્વાદ પાઠવ્યા બદલ આભાર (${blessingCount})`;
    });
  }

  /* ========================================================================
     11. BOOT
     ======================================================================== */
  measure();
  setupReveals();
  schedule();
})();
