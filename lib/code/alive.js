/* alive.js: bring a painted still to life (no video, no loop seam, always moving).
   Kit.alive(container, { image, mask, fg, fgTop, fgBottom, horizon })
     image   the scene; if fg is given this is the clean plate with the garlands painted out
     mask    motion map: R = water, B = flame (G unused)
     fg      optional RGBA layer of hanging garlands; it swings as one piece from its top, nothing behind it bends
     horizon y (0-1) above which water motion is never applied
   Falls back to the still image if WebGL is unavailable. */
(function (w) {
  const VS = `attribute vec2 p; varying vec2 v; void main(){ v = p * .5 + .5; v.y = 1. - v.y; gl_Position = vec4(p, 0, 1); }`;
  const FS = `precision highp float;
  varying vec2 v; uniform sampler2D img, msk, fgt; uniform float t, hasFg, horizon, fgTop, fgBottom; uniform vec2 scale, offs, flow; uniform float flameWarp, waterAmp, clouds;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ return .55 * n(p) + .3 * n(p * 2.1 + 3.7) + .15 * n(p * 4.3 + 9.1); }
  void main(){
    vec2 uv = v * scale + offs;
    vec3 m = texture2D(msk, uv).rgb;
    float water = m.r * smoothstep(horizon, horizon + .025, uv.y);          /* never above the waterline */
    /* the water is a flat surface seen in perspective: z = distance into the scene (huge near the horizon).
       Ripple lines lie horizontally on that surface and drift from the horizon toward the viewer,
       so on screen they move down, growing and speeding up as they come closer. */
    float depth = smoothstep(horizon, 1., uv.y);
    float z = 1. / max(uv.y - horizon, .004);
    vec2 q = vec2((uv.x - .5) * z * 1.6, z * .9 + t * .36);   /* + : lines travel toward the viewer (top to bottom) */
    float f1 = fbm(q * vec2(1., 3.2)), f2 = fbm(q * vec2(1.3, 4.1) + 7.3);
    float lines = sin(q.y * 6.2832 * 1.4 + (f1 - .5) * 5.);                /* soft horizontal swell lines */
    vec2 d = waterAmp * water * water * vec2((f1 - .5) * mix(.0024, .008, depth), (lines * .6 + (f2 - .5)) * mix(.0013, .0072, depth));
    /* never pull bank or boat pixels into the water: only take displaced colour from water */
    d *= smoothstep(.25, .65, texture2D(msk, uv - d).r);
    /* flame: each flame flickers on its own rhythm (noise keyed to its position); only the bright core may lick upward */
    float flick = .6 * n(vec2(uv.x * 55. + uv.y * 9., t * 7.5)) + .4 * n(vec2(uv.x * 23. - uv.y * 31., t * 13.));
    float core = m.b * m.b;
    d += core * flameWarp * vec2((flick - .5) * .003, (n(vec2(t * 4., uv.x * 30.)) - .5) * .004);
    vec4 c = texture2D(img, uv - d);
    /* moving light on the current: ridges of the flow catch the sun, travelling with it */
    float ridge = smoothstep(.6, .85, f1) * smoothstep(.55, 1., lines * .5 + .5);
    c.rgb += waterAmp * water * ridge * vec3(1., .9, .66) * mix(.05, .14, depth);  /* sun catching the crests, travelling with the current */
    c.rgb *= 1. + waterAmp * water * lines * mix(.025, .085, depth);                  /* gentle light on each swell line */
    c.rgb *= 1. + m.b * ((flick - .5) * .55 + .06);                       /* breathing brightness */
    c.rgb += m.b * flick * vec3(.16, .07, .0);                               /* warm glow that rises and falls */
    /* garlands: one layer, swinging from the top, stronger at the free ends, in gusts */
    if (hasFg > .5) {
      float k = clamp((uv.y - fgTop) / max(.001, fgBottom - fgTop), 0., 1.);
      float gust = .65 + .35 * sin(t * .37) * sin(t * .23 + 1.7);
      float ph = m.g * 6.2832;                                           /* each strand has its own timing (constant across it) */
      float sway = (sin(t * 1.9 + ph) * .016 + sin(t * 3.1 + ph * 1.7 + 1.) * .004) * gust * pow(k, 1.6);   /* rigid bend from the top: no shear */
      vec4 g = texture2D(fgt, uv - vec2(sway, 0.));
      c.rgb = mix(c.rgb, g.rgb, g.a);
    }
    /* clouds: soft wisps drifting slowly across the sky (G channel = sky, used only when there is no garland layer) */
    if (clouds > 0. && hasFg < .5) {
      float sky = m.g;
      vec2 cq = vec2(uv.x * 2.4 - t * .07, uv.y * 6.);                  /* drifts right-to-left, visibly, about one sky-width a minute */
      float cl = fbm(cq) * .6 + fbm(cq * 2.1 + vec2(-t * .1, 3.1)) * .4;
      cl = smoothstep(.38, .66, cl);
      float shade = smoothstep(.55, .9, fbm(cq * 1.7 + 9.));               /* soft grey undersides so the clouds read as shapes */
      vec3 cloudCol = mix(vec3(1., .98, .93), vec3(.86, .82, .8), shade * .6);
      c.rgb = mix(c.rgb, cloudCol, clamp(sky * cl * clouds * 1.3, 0., .92));
    }
    gl_FragColor = vec4(c.rgb, 1.);
  }`;

  function tex(gl, im) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    return t;
  }
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

  async function alive(box, o) {
    const cv = document.createElement('canvas');
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .8s';
    const gl = cv.getContext('webgl', { premultipliedAlpha: false, antialias: false });
    if (!gl) return null;
    let im, mk, fg = null;
    try { [im, mk, fg] = await Promise.all([load(o.image), load(o.mask), o.fg ? load(o.fg) : Promise.resolve(null)]); } catch (e) { return null; }
    const pr = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([k, src]) => { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); gl.attachShader(pr, s); });
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null; gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = n => gl.getUniformLocation(pr, n);
    gl.activeTexture(gl.TEXTURE0); tex(gl, im); gl.uniform1i(U('img'), 0);
    gl.activeTexture(gl.TEXTURE1); tex(gl, mk); gl.uniform1i(U('msk'), 1);
    gl.activeTexture(gl.TEXTURE2); tex(gl, fg || mk); gl.uniform1i(U('fgt'), 2);
    gl.uniform1f(U('hasFg'), fg ? 1 : 0); gl.uniform1f(U('horizon'), o.horizon ?? .5);
    gl.uniform2f(U('flow'), ...(o.flow || [0, 1])); gl.uniform1f(U('flameWarp'), o.flameWarp ?? 1); gl.uniform1f(U('waterAmp'), o.waterAmp ?? 1); gl.uniform1f(U('clouds'), o.clouds ?? 0); gl.uniform1f(U('fgTop'), o.fgTop ?? 0); gl.uniform1f(U('fgBottom'), o.fgBottom ?? .5);
    function size() {
      const dpr = Math.min(2, devicePixelRatio || 1), W = box.clientWidth, H = box.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); gl.viewport(0, 0, cv.width, cv.height);
      const ia = im.width / im.height, ba = W / H, sx = ba > ia ? 1 : ba / ia, sy = ba > ia ? ia / ba : 1;
      gl.uniform2f(U('scale'), sx, sy); gl.uniform2f(U('offs'), (1 - sx) / 2, (1 - sy) / 2);
    }
    size(); addEventListener('resize', size);
    box.insertBefore(cv, o.before || null);           /* e.g. underneath an opening film */
    let on = true; const t0 = performance.now();
    cv.__set = (n, v) => gl.uniform1f(U(n), v);       /* e.g. ease the water in after an opening film */
    cv.__at = sec => { gl.uniform1f(U('t'), sec); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const px = new Uint8Array(cv.width * cv.height * 4); gl.readPixels(0, 0, cv.width, cv.height, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
    new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on) frame(); }).observe(box);
    function frame() { if (!on || document.hidden) return;
      gl.uniform1f(U('t'), (performance.now() - t0) / 1000); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!o.hold) cv.style.opacity = 1; requestAnimationFrame(frame); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) frame(); });
    frame();
    return cv;
  }
  w.Kit = w.Kit || {}; w.Kit.alive = alive;
})(window);
