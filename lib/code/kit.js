/* Wedding invite kit: shared plumbing for every template (needs GSAP + ScrollTrigger).
   What the guest SEES differs per template; these helpers are the engine underneath.
   Usage: Kit.parallax(root), Kit.write(el), Kit.music(src), Kit.guest(), Kit.countdown(date, cb), Kit.rsvp(cfg, data) */
(function (w) {
  const Kit = {};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ?to=Name personalisation, trimmed and length-capped */
  Kit.guest = () => (new URLSearchParams(location.search).get('to') || '').trim().slice(0, 60);

  /* Fill [data-k] text and [data-img] sources from a CONFIG object (dot paths allowed) */
  Kit.fill = (cfg, root = document) => {
    const get = p => p.split('.').reduce((o, k) => (o == null ? o : o[k]), cfg);
    root.querySelectorAll('[data-k]').forEach(el => { const v = get(el.dataset.k); if (v != null) el.textContent = v; });
    root.querySelectorAll('[data-img]').forEach(el => { const v = get(el.dataset.img); if (v) el.src = v; });
  };

  /* Depth: any element with data-depth="0.4" moves at that fraction of scroll inside its section,
     plus an optional tilt response (data-tilt="12" = max px) on phones and mouse on desktop. */
  Kit.parallax = (root = document) => {
    if (reduce) return;
    root.querySelectorAll('[data-depth]').forEach(el => {
      const d = parseFloat(el.dataset.depth), sec = el.closest('section') || el.parentElement;
      gsap.fromTo(el, { yPercent: -d * 30 }, { yPercent: d * 30, ease: 'none',
        scrollTrigger: { trigger: sec, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    const tilters = [...root.querySelectorAll('[data-tilt]')];
    if (!tilters.length) return;
    const move = (nx, ny) => tilters.forEach(el => { const m = parseFloat(el.dataset.tilt);
      gsap.to(el, { x: nx * m, y: ny * m * .6, duration: .8, ease: 'power2.out', overwrite: 'auto' }); });
    addEventListener('pointermove', e => move(e.clientX / innerWidth - .5, e.clientY / innerHeight - .5), { passive: true });
    Kit.enableTilt = async () => {          // iOS needs a gesture-gated permission
      try { if (w.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch (e) {}
      addEventListener('deviceorientation', e => { if (e.gamma == null) return;
        move(Math.max(-1, Math.min(1, e.gamma / 30)) / 2, Math.max(-1, Math.min(1, (e.beta - 45) / 30)) / 2); }, { passive: true });
    };
  };

  /* Handwriting: an SVG <text class="ink"> is traced stroke by stroke, then the ink fills in.
     el = <svg> holding one or more <text>; returns the timeline. */
  Kit.write = (svg, { dur = 2.4, delay = 0, fill } = {}) => {
    const texts = [...svg.querySelectorAll('text')];
    const tl = gsap.timeline({ delay, paused: true });
    texts.forEach((t, i) => {
      const len = 1400;
      gsap.set(t, { strokeDasharray: len, strokeDashoffset: len, fillOpacity: 0 });
      tl.to(t, { strokeDashoffset: 0, duration: dur, ease: 'power1.inOut' }, i * dur * .55)
        .to(t, { fillOpacity: 1, duration: .8, ease: 'power1.out' }, i * dur * .55 + dur * .7);
    });
    if (reduce) tl.progress(1);
    return tl;
  };

  /* Text appearing letter by letter (for typed/pressed/carved reveals the template styles each letter) */
  Kit.letters = el => { const s = el.textContent; el.textContent = '';
    return [...s].map(ch => { const sp = document.createElement('span'); sp.className = 'ch';
      sp.textContent = ch === ' ' ? ' ' : ch; el.appendChild(sp); return sp; }); };

  /* Music: crossfading loop with mute; starts only from a gesture. Returns {start, toggle} */
  Kit.music = (src, btn, vol = .5, opts = {}) => {
    const loop = opts.loop !== false;
    const a = [new Audio(src), new Audio(src)]; let cur = 0, on = false, muted = false, pending = false;
    a.forEach(x => { x.preload = 'auto'; x.volume = 0; });
    const fade = (x, to, ms) => { clearInterval(x._f); const f = x.volume, t0 = performance.now();
      x._f = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / ms); x.volume = f + (to - f) * k;
        if (k >= 1) { clearInterval(x._f); if (!to) x.pause(); } }, 40); };
    const play = x => x.play().then(() => pending = false).catch(() => pending = true);
    setInterval(() => { const x = a[cur]; if (!loop || !on || x.paused || !x.duration) return;
      if (x.duration - x.currentTime < 5) { const y = a[1 - cur]; y.currentTime = 0; y.volume = 0; play(y);
        fade(y, muted ? 0 : vol, 5000); fade(x, 0, 5000); cur = 1 - cur; } }, 250);
    if (!loop) a[0].addEventListener('ended', () => { on = false; if (btn) btn.classList.add('off'); });   /* plays once, then the button shows it has ended */
    addEventListener('pointerdown', () => { if (on && pending && !muted) { play(a[cur]); fade(a[cur], vol, 1200); } });
    const set = () => { if (!btn) return; btn.classList.toggle('off', muted); btn.setAttribute('aria-label', muted ? 'Play music' : 'Mute music'); };
    if (btn) btn.addEventListener('click', () => { muted = !muted; const x = a[cur];
      if (!muted && x.paused) play(x); fade(x, muted ? 0 : vol, 600); set(); });
    return { start() { on = true; play(a[cur]); fade(a[cur], vol, 2500); set(); } };
  };

  /* Countdown: calls cb({d,h,m,s,done}) every second */
  Kit.countdown = (iso, cb) => { const T = new Date(iso).getTime();
    const tick = () => { let s = Math.max(0, Math.floor((T - Date.now()) / 1000));
      cb({ d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60, done: s === 0 }); };
    tick(); return setInterval(tick, 1000); };

  /* RSVP: WhatsApp or email with a prefilled message */
  Kit.rsvp = (cfg, lines) => { const body = lines.filter(Boolean).join('\n');
    const url = cfg.via === 'whatsapp' ? `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(body)}`
      : `mailto:${cfg.email}?subject=${encodeURIComponent(cfg.subject || 'RSVP')}&body=${encodeURIComponent(body)}`;
    w.open(url, '_blank', 'noopener'); };

  /* Maps link from an address */
  Kit.map = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

  /* Date in the couple's own time zone (never the viewer's) */
  Kit.date = (iso, tz, opts) => new Date(iso).toLocaleDateString('en-IN', { timeZone: tz, ...opts });

  /* Sprite sheet player for hand-made loops (fireworks, flame, embers): el gets background frames */
  Kit.sprite = (el, { frames, cols, fps = 24, loop = true }) => {
    let i = 0; const rows = Math.ceil(frames / cols);
    el.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
    const id = setInterval(() => { const c = i % cols, r = Math.floor(i / cols);
      el.style.backgroundPosition = `${cols > 1 ? c / (cols - 1) * 100 : 0}% ${rows > 1 ? r / (rows - 1) * 100 : 0}%`;
      i++; if (i >= frames) { if (loop) i = 0; else clearInterval(id); } }, 1000 / fps);
    return () => clearInterval(id);
  };


  /* ---- text appearing: words rise out of a mask (or letters for small labels), when they scroll into view ---- */
  Kit.splitReveal = (sel, { by = 'word', stagger = .06, y = 110, rot = 4, start = 'top 86%' } = {}) => {
    document.querySelectorAll(sel).forEach(el => {
      if (el.dataset.split) return; el.dataset.split = 1;
      const walk = node => [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          /* letters are split as whole graphemes, so Indic letters keep their vowel signs (Tamil, Devanagari) */
          const graphemes = t => (typeof Intl !== 'undefined' && Intl.Segmenter) ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map(x => x.segment) : [...t];
          const indic = /[\u0900-\u0DFF]/.test(n.textContent);
          const parts = by === 'char' && !indic ? graphemes(n.textContent) : n.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          /* letters of one word stay together on one line: each word gets a no-wrap holder */
          let holder = null; const sink = () => holder || frag;
          if (by === 'char' && !indic) {
            const words = n.textContent.split(/(\s+)/);
            words.forEach(wd => { if (!wd) return;
              if (/^\s+$/.test(wd)) { frag.appendChild(document.createTextNode(wd)); return; }
              const hold = document.createElement('span'); hold.style.whiteSpace = 'nowrap'; hold.style.display = 'inline-block';
              graphemes(wd).forEach(ch => { const o = document.createElement('span'); o.className = 'sr-o'; o.style.cssText = 'display:inline-block;overflow:hidden;vertical-align:top;padding-bottom:.08em';
                const i = document.createElement('span'); i.className = 'sr-i'; i.style.display = 'inline-block'; i.textContent = ch; o.appendChild(i); hold.appendChild(o); });
              frag.appendChild(hold); });
            n.replaceWith(frag); return;
          }
          parts.forEach(p => { if (!p) return;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
            const o = document.createElement('span'); o.className = 'sr-o'; o.style.cssText = 'display:inline-block;overflow:hidden;vertical-align:top;padding-bottom:.08em';
            const i = document.createElement('span'); i.className = 'sr-i'; i.style.display = 'inline-block'; i.textContent = p; o.appendChild(i); frag.appendChild(o); });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && !n.classList.contains('sr-o')) walk(n);
      });
      walk(el);
      const bits = el.querySelectorAll('.sr-i');
      if (reduce) return;
      gsap.set(bits, { yPercent: y, rotation: rot, opacity: 0 });
      const go = () => gsap.to(bits, { yPercent: 0, rotation: 0, opacity: 1, duration: .9, ease: 'power3.out', stagger });
      if (el.dataset.when === 'manual') { el.__reveal = go; return; }
      ScrollTrigger.create({ trigger: el, start, once: true, onEnter: go });
    });
  };

  /* ---- continuous rotation: a slow, endless turn (optionally sped up while the guest scrolls) ---- */
  Kit.spin = (el, secondsPerTurn = 40, { scrollBoost = 0, dir = 1 } = {}) => {
    if (!el || reduce) return;
    const tw = gsap.to(el, { rotation: 360 * dir, duration: secondsPerTurn, ease: 'none', repeat: -1, transformOrigin: '50% 50%' });
    if (scrollBoost) ScrollTrigger.create({ onUpdate: s => {
      const v = Math.min(4, Math.abs(s.getVelocity()) / 600) * scrollBoost;
      gsap.to(tw, { timeScale: 1 + v, duration: .4, overwrite: true, onComplete: () => gsap.to(tw, { timeScale: 1, duration: 1.4 }) }); } });
    return tw;
  };

  w.Kit = Kit;
})(window);
