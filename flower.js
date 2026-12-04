// Grows a flower from a piece of text. The same words always grow the same flower.
(() => {
  const TAU = Math.PI * 2, GOLDEN = Math.PI * (3 - Math.sqrt(5));
  // [heart, petal, edge]
  const PALETTES = [
    [[255, 196, 92], [244, 63, 94], [255, 182, 193]],
    [[255, 226, 140], [255, 106, 61], [255, 205, 170]],
    [[255, 120, 110], [214, 64, 159], [255, 190, 225]],
    [[255, 170, 60], [255, 138, 128], [255, 236, 214]],
    [[250, 110, 140], [150, 110, 235], [225, 205, 255]],
    [[255, 214, 110], [232, 48, 70], [255, 150, 110]],
    [[255, 160, 150], [246, 196, 120], [255, 244, 220]],
    [[255, 190, 120], [226, 84, 130], [190, 170, 255]],
  ];

  function randoms(text) {
    let h = 2166136261;
    for (const c of text.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    return () => { // mulberry32
      h = (h + 0x6d2b79f5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function genes(text) {
    const r = randoms(text), between = (a, b) => a + (b - a) * r();
    r();
    return {
      colors: PALETTES[Math.floor(r() * PALETTES.length)].flat(),
      petals: Math.round(between(15, 34)), width: between(.3, .52), tip: between(1.6, 5),
      ruffle: between(.02, .09), waves: between(2, 6), curl: between(-.3, .3),
      inner: between(.3, .5), tilt: between(.8, .95), turn: between(0, TAU),
    };
  }

  const mix = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * t) : a + (b - a) * t);
  const rgba = (c, i, a) => `rgba(${c[i] | 0},${c[i + 1] | 0},${c[i + 2] | 0},${a})`;

  // bloom: 0 is a bud, 1 is fully open
  function paint(ctx, g, x, y, R, bloom, veins) {
    const c = g.colors;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.25);
    ctx.scale(1, g.tilt);
    ctx.lineCap = "round";
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.15);
    glow.addColorStop(0, rgba(c, 3, .34 * bloom)); glow.addColorStop(1, rgba(c, 3, 0));
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = glow;
    ctx.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);

    const count = Math.ceil(g.petals);
    for (let i = 0; i < count; i++) {
      const age = 1 - i / g.petals;                       // outer petals first
      const open = Math.min(1, Math.max(0, bloom * 1.6 - (1 - age) * .6));
      if (open <= 0) continue;
      const len = R * (g.inner + (1 - g.inner) * Math.sqrt(age)) * (.35 + .65 * open);
      const half = len * g.width * (.35 + .65 * open) * (1.25 - .35 * age);
      ctx.save();
      ctx.rotate(g.turn + i * GOLDEN);

      const point = (s, u) => {
        const t = 1 - (1 - u) ** 2.4; // more points near the tip, where it curves
        const spread = Math.pow(t, .75) * Math.sqrt(1 - Math.pow(t, g.tip)) * 1.35; // closes in a round tip
        const wave = Math.sin(s * g.waves + i * 1.7) * g.ruffle * spread * t;
        return [len * (t + wave), half * s * spread + g.curl * len * t * t * .35];
      };

      // silk: a soft body, deeper where petals tuck under each other
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) ctx.lineTo(...point(-1, k / 24));
      for (let k = 24; k >= 0; k--) ctx.lineTo(...point(1, k / 24));
      ctx.closePath();
      const body = ctx.createRadialGradient(0, 0, len * .05, 0, 0, len);
      body.addColorStop(0, rgba(c, 0, .12)); body.addColorStop(.3, rgba(c, 3, .1)); body.addColorStop(.75, rgba(c, 3, .42)); body.addColorStop(1, rgba(c, 6, .5));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgba(62,2,28,${.5 * open})`;
      ctx.fill();
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = body;
      ctx.fill();

      // veins
      const line = ctx.createRadialGradient(0, 0, 0, 0, 0, len);
      line.addColorStop(0, rgba(c, 0, .55)); line.addColorStop(.4, rgba(c, 3, .3)); line.addColorStop(1, rgba(c, 6, .5));
      ctx.strokeStyle = line;
      ctx.lineWidth = Math.max(.5, R / 620);
      ctx.beginPath();
      for (let v = 0; v <= veins; v++) {
        const s = (v / veins) * 2 - 1;
        ctx.moveTo(...point(s, .03));
        for (let k = 1; k <= 18; k++) ctx.lineTo(...point(s, .03 + .97 * k / 18));
      }
      ctx.stroke();
      ctx.restore();
    }

    // stamens
    const heart = ctx.createRadialGradient(0, 0, 0, 0, 0, R * .3);
    heart.addColorStop(0, rgba(c, 0, .85 * bloom)); heart.addColorStop(.35, rgba(c, 0, .3 * bloom)); heart.addColorStop(1, rgba(c, 0, 0));
    ctx.fillStyle = heart;
    ctx.fillRect(-R * .3, -R * .3, R * .6, R * .6);
    for (let i = 1; i < 70; i++) {
      const d = R * .017 * Math.sqrt(i) * (.5 + .5 * bloom), a = i * GOLDEN;
      ctx.fillStyle = rgba(c, 0, .9 * bloom);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, R * (.005 + .00009 * i), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Put flowers on a canvas. Each is { text, x, y, size, bloom }, where x, y and size
   * are fractions of the canvas. Returns a function that changes a flower's text.
   */
  window.growFlowers = (canvas, flowers, { animate = true } = {}) => {
    const ctx = canvas.getContext("2d");
    const still = !animate || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = flowers.map((f) => genes(f.text));
    let from = now.slice(), to = now.slice(), began, opening = true, frame = 0;

    const draw = (time) => {
      if (!canvas.clientWidth) return; // not on the page yet
      began ??= time;
      const t = still ? 1 : Math.min(1, (time - began) / (opening ? 2400 : 700));
      const ease = 1 - Math.pow(1 - t, 3);
      const w = canvas.clientWidth, h = canvas.clientHeight, scale = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      flowers.forEach((f, i) => {
        now[i] = Object.fromEntries(Object.keys(to[i]).map((k) => [k, mix(from[i][k], to[i][k], opening ? 1 : ease)]));
        const bloom = (f.bloom ?? 1) * (opening ? .3 + .7 * ease : 1);
        const R = f.size * Math.min(canvas.width, canvas.height) / 2;
        paint(ctx, now[i], f.x * canvas.width, f.y * canvas.height, R, bloom, t < 1 ? 16 : 34);
      });
      if (t < 1) frame = requestAnimationFrame(draw); else opening = false;
    };
    const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
    new ResizeObserver(redraw).observe(canvas);
    return (index, text) => {
      from = now.map((g) => ({ ...g })); to = to.slice(); to[index] = genes(text);
      opening = false; began = performance.now(); redraw();
    };
  };
})();
