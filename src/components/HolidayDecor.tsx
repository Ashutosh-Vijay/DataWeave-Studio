/**
 * Christmas / New Year dressing for the welcome screen: strings of warm lights
 * across the empty band above the card, a snowy pine bough in each top corner
 * (needles, holly, a cone, a swinging bauble) and a drift of snow along the
 * bottom. Drawn as SVG from seeded randomness, so it is the same every time,
 * sharp at any size, and re-coloured for Dusk and Paper.
 *
 * It stays out of the card: the lights only use the gap above it (measured from
 * [data-empty-card]) and drop out when that gap is too small; the corners live
 * in the gutters either side of the 800px column. Nothing here takes clicks.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../ThemeContext';
import { holidayUrl } from '../assets';

type Variant = 'christmas' | 'newyear';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A point and direction on a quadratic Bézier. */
function quad(p0: [number, number], c: [number, number], p1: [number, number], t: number) {
  const u = 1 - t;
  return {
    x: u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0],
    y: u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1],
    dx: 2 * u * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0]),
    dy: 2 * u * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1]),
  };
}

const CSS = `
@keyframes hd-twinkle { 0%, 100% { opacity: .9 } 30% { opacity: .55 } 55% { opacity: 1 } 72% { opacity: .7 } }
@keyframes hd-flicker { 0%, 80%, 100% { opacity: .95 } 83% { opacity: .12 } 86% { opacity: .8 } 88% { opacity: .2 } 92% { opacity: 1 } }
@keyframes hd-glint { 0%, 70%, 100% { opacity: 0; transform: scale(.4) } 80% { opacity: 1; transform: scale(1) } 90% { opacity: .2; transform: scale(.6) } }
@keyframes hd-sway { 0%, 100% { transform: rotate(-5deg) } 50% { transform: rotate(5deg) } }
@keyframes hd-sway-sm { 0%, 100% { transform: rotate(-3deg) } 50% { transform: rotate(3deg) } }
.hd-glow { animation: hd-twinkle var(--d) ease-in-out var(--l) infinite; }
.hd-flick { animation: hd-flicker var(--d) linear var(--l) infinite; }
.hd-glint { transform-box: fill-box; transform-origin: center; animation: hd-glint var(--d) ease-in-out var(--l) infinite; }
.hd-sway { transform-box: view-box; animation: hd-sway var(--d) ease-in-out var(--l) infinite; }
.hd-sway-sm { transform-box: view-box; animation: hd-sway-sm var(--d) ease-in-out var(--l) infinite; }
@media (prefers-reduced-motion: reduce) { .hd-glow, .hd-flick, .hd-glint, .hd-sway, .hd-sway-sm { animation: none; } }
`;

/** The classic mix: mostly warm white and amber, some red and soft green. */
const BULBS = [
  { core: '#fffaf0', mid: '#ffe3a8', edge: '#c8902c', halo: '255,214,150', weight: 0.34 },
  { core: '#fff1cc', mid: '#ffbd48', edge: '#b06812', halo: '255,168,58', weight: 0.26 },
  { core: '#ffe1dc', mid: '#ff4f45', edge: '#8c1010', halo: '255,76,64', weight: 0.22 },
  { core: '#eaffec', mid: '#62d27c', edge: '#1d6a32', halo: '96,218,124', weight: 0.18 },
];
/** On Paper a glow does nothing (light on light), so the bulbs are more
 *  saturated and their halo is a soft darker shadow instead. */
const BULBS_LIGHT = [
  { core: '#fff3c4', mid: '#ffc63a', edge: '#a06a08', halo: '120,80,10', weight: 0.34 },
  { core: '#ffe0a0', mid: '#ff9a14', edge: '#8a4a04', halo: '120,60,8', weight: 0.26 },
  { core: '#ffb3ad', mid: '#e1251c', edge: '#760909', halo: '110,16,16', weight: 0.22 },
  { core: '#c2f5cd', mid: '#1ea548', edge: '#0b4f22', halo: '16,80,36', weight: 0.18 },
];
const pickBulb = (x: number) => { let acc = 0; for (let i = 0; i < BULBS.length; i++) { acc += BULBS[i].weight; if (x < acc) return i; } return 0; };

export function HolidayDecor({ variant }: { variant: Variant }) {
  const { isDark } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, top: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const card = el.parentElement?.querySelector('[data-empty-card]') as HTMLElement | null;
      const top = card ? card.getBoundingClientRect().top - el.getBoundingClientRect().top : 0;
      setSize({ w: el.clientWidth, h: el.clientHeight, top });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);

  const { w, h, top } = size;
  const gutter = (w - 800) / 2;
  const corner = Math.max(0, Math.min(360, gutter * 0.66));
  // Lights hang in the band above the card; with no room, they stay away.
  const sagRoom = top - 34;
  const pal = isDark
    ? { wire: '#2b2620', star1: '#ffe9a8', star2: '#c8902a', snow1: '#ffffff', snow2: '#cfdcec', snowEdge: 'rgba(0,0,0,0)', shadow: 'rgba(0,0,0,.55)', lip: 'rgba(150,175,210,.35)', drift: ['#e6ecf4', '#d8e1ec', '#a9b8cb'], driftEdge: 'rgba(0,0,0,0)', driftShade: 'rgba(0,0,0,0)', shadowSoft: 'rgba(0,0,0,.5)' }
    : { wire: '#5a4a3b', star1: '#f6d067', star2: '#a8721a', snow1: '#ffffff', snow2: '#c7d4e4', snowEdge: 'rgba(96,118,150,.55)', shadow: 'rgba(52,72,104,.30)', lip: 'rgba(110,135,170,.32)', drift: ['#ffffff', '#f5f8fc', '#d3deeb'], driftEdge: 'rgba(104,130,166,.5)', driftShade: 'rgba(64,94,136,.32)', shadowSoft: 'rgba(40,62,96,.3)' };

  // Festoons, the way lights are really hung: scallops between hanging points
  // along the top, a shallow strand and a deep one from the same points. Each
  // scallop gets its own sag, so the strands don't mirror each other.
  const lights = useMemo(() => {
    if (w < 900 || sagRoom < 50) return null;
    const r = rng(7);
    const left = gutter > 140 ? corner * 0.72 : 30;
    const right = w - left;
    const depth = Math.min(sagRoom, 104);
    const n = Math.max(2, Math.round((right - left) / 440));
    const step = (right - left) / n;
    type Bulb = { x: number; y: number; a: number; d: string; l: string; big: boolean; c: number; flick: boolean };
    const strands: { d: string; bulbs: Bulb[]; stars: { x: number; y: number; len: number; d: string; l: string }[] }[] = [];
    for (const [k0, k1, phase] of [[0.4, 0.58, 0], [0.84, 1, 0.5]] as const) {
      let d = '';
      const bulbs: Bulb[] = [];
      const stars: (typeof strands)[number]['stars'] = [];
      for (let i = 0; i < n; i++) {
        const xa = left + i * step, xb = xa + step, y0 = 3;
        const sag = depth * (k0 + r() * (k1 - k0));
        const c: [number, number] = [(xa + xb) / 2 + (r() - 0.5) * step * 0.12, y0 + sag * 2];
        d += `M${xa},${y0} Q${c[0]},${c[1]} ${xb},${y0} `;
        const k = Math.floor(step / 36);
        for (let j = 1; j < k; j++) {
          const q = quad([xa, y0], c, [xb, y0], Math.min(0.97, (j + phase) / k));
          bulbs.push({ x: q.x, y: q.y, a: (Math.atan2(q.dy, q.dx) * 180) / Math.PI + 90, d: `${5 + r() * 4}s`, l: `-${r() * 9}s`, big: r() > 0.85, c: pickBulb(r()), flick: r() > 0.88 });
        }
        if (!phase && i > 0) stars.push({ x: xa, y: y0 + 1, len: 16 + r() * 22, d: `${3.5 + r() * 2}s`, l: `-${r() * 4}s` });
      }
      strands.push({ d, bulbs, stars });
    }
    return strands;
  }, [w, sagRoom, gutter, corner]);

  const bough = useMemo(() => (corner < 80 ? null : drawBough(variant)), [corner, variant]);

  // The tree (a painted image, public/holiday/tree.webp, 533×700) stands in
  // the bottom-left gutter with its base sunk into the drift. Only where it fits.
  const tree = (() => {
    const th = Math.min(340, h * 0.42, (gutter - 24) / 0.761);
    if (th < 170) return null;
    const tw = th * 0.761;
    return { x: Math.max(12, (gutter - tw) / 2), y: h - th + Math.min(22, th * 0.07), w: tw, h: th };
  })();

  // Snow piled at the bottom: deep against both corners, a long low wind-shaped
  // bank between (several slow waves, not a row of puffs), glints on top.
  const drift = useMemo(() => {
    if (w < 400) return null;
    const r = rng(11);
    const pile = Math.min(56, h * 0.07);
    // soft clumps along the bank, so its top isn't one clean curve
    const clumps = Array.from({ length: Math.round(w / 90) }, () => ({ x: r() * w, s: 8 + r() * 16, hgt: 2.5 + r() * 4.5 }));
    const surf = (x: number) => 12 + 4.5 * Math.sin(x / 181 + 0.5) + 3 * Math.sin(x / 67 + 1.7) + 1.2 * Math.sin(x / 13 + 0.4) + 0.7 * Math.sin(x / 6.1)
      + clumps.reduce((acc, c) => acc + c.hgt * Math.exp(-(((x - c.x) / c.s) ** 2)), 0)
      + pile * Math.exp(-((x / 150) ** 2)) + pile * 0.85 * Math.exp(-(((w - x) / 150) ** 2));
    const pts: [number, number][] = [];
    for (let x = 0; x <= w; x += 3) pts.push([x, h - surf(x)]);
    if (pts[pts.length - 1][0] < w) pts.push([w, h - surf(w)]);
    const edge = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const glints = Array.from({ length: Math.round(w / 45) }, () => {
      const x = r() * w;
      return { x, y: h - surf(x) + 3 + r() * Math.max(4, surf(x) - 8), s: 1.6 + r() * 2.2, d: `${4 + r() * 5}s`, l: `-${r() * 9}s` };
    });
    return { edge, fill: `${edge} L${w},${h} L0,${h} Z`, glints, surf };
  }, [w, h]);

  return (
    <div ref={box} className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      <style>{CSS}</style>
      {w > 0 && <Snowfall w={w} h={h} dark={isDark} />}
      {w > 0 && (
        <svg width={w} height={h} className="absolute inset-0">
          <defs>
            {(isDark ? BULBS : BULBS_LIGHT).map((b, i) => (
              <g key={i}>
                <radialGradient id={`hd-halo-${i}`}>
                  <stop offset="0" stopColor={`rgba(${b.halo},${isDark ? 0.8 : 0.3})`} />
                  <stop offset=".45" stopColor={`rgba(${b.halo},${isDark ? 0.25 : 0.09})`} />
                  <stop offset="1" stopColor={`rgba(${b.halo},0)`} />
                </radialGradient>
                <radialGradient id={`hd-bulb-${i}`} cx=".4" cy=".35">
                  <stop offset="0" stopColor={b.core} />
                  <stop offset=".6" stopColor={b.mid} />
                  <stop offset="1" stopColor={b.edge} />
                </radialGradient>
              </g>
            ))}
            <linearGradient id="hd-star" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={pal.star1} />
              <stop offset="1" stopColor={pal.star2} />
            </linearGradient>
            <linearGradient id="hd-snow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={pal.snow1} />
              <stop offset="1" stopColor={pal.snow2} />
            </linearGradient>
            <linearGradient id="hd-drift" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={pal.drift[0]} />
              <stop offset=".55" stopColor={pal.drift[1]} />
              <stop offset="1" stopColor={pal.drift[2]} />
            </linearGradient>
            <radialGradient id="hd-treeglow">
              <stop offset="0" stopColor="rgba(255,190,96,.18)" />
              <stop offset="1" stopColor="rgba(255,190,96,0)" />
            </radialGradient>
            <radialGradient id="hd-lanternglow">
              <stop offset="0" stopColor="rgba(255,184,84,.32)" />
              <stop offset="1" stopColor="rgba(255,184,84,0)" />
            </radialGradient>
            <filter id="hd-soft" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="4" /></filter>
          </defs>

          {lights?.map((s, i) => (
            <g key={i}>
              <path d={s.d} fill="none" stroke={pal.wire} strokeWidth={1.3} opacity={0.9} />
              {s.stars.map((st, k) => (
                <g key={k} className="hd-sway-sm" style={{ transformOrigin: `${st.x}px ${st.y}px`, ['--d' as string]: st.d, ['--l' as string]: st.l }}>
                  <line x1={st.x} y1={st.y} x2={st.x} y2={st.y + st.len} stroke={pal.wire} strokeWidth={0.8} opacity={0.7} />
                  <path d={starPath(st.x, st.y + st.len + 6, 6.5, 2.8)} fill="url(#hd-star)" stroke={pal.star2} strokeWidth={0.4} />
                </g>
              ))}
              {s.bulbs.map((b, k) => (
                <g key={k} className={b.flick ? 'hd-flick' : 'hd-glow'} style={{ ['--d' as string]: b.flick ? `${8 + (k % 5)}s` : b.d, ['--l' as string]: b.l }}>
                  <circle cx={b.x} cy={b.y + (isDark ? 5 : 6.5)} r={isDark ? (b.big ? 16 : 12) : (b.big ? 8 : 6.5)} fill={`url(#hd-halo-${b.c})`} />
                  <g transform={`rotate(${b.a} ${b.x} ${b.y})`}>
                    <rect x={b.x - 1.6} y={b.y - 1} width={3.2} height={3.4} rx={0.6} fill={pal.wire} />
                    <ellipse cx={b.x} cy={b.y + 5.4} rx={b.big ? 3 : 2.5} ry={b.big ? 4.3 : 3.5} fill={`url(#hd-bulb-${b.c})`} stroke={isDark ? 'none' : (BULBS_LIGHT[b.c].edge)} strokeWidth={0.5} />
                  </g>
                </g>
              ))}
            </g>
          ))}

          {bough && (
            <>
              <g transform={`translate(${w},0) scale(${corner / 360})`}>{boughSvg(bough, pal, 'r')}</g>
              <g transform={`translate(0,0) scale(${-corner / 360},${corner / 360})`}>{boughSvg(bough, pal, 'l')}</g>
            </>
          )}

          {tree && (
            <>
              {isDark && <ellipse cx={tree.x + tree.w / 2} cy={tree.y + tree.h * 0.55} rx={tree.w * 0.75} ry={tree.h * 0.5} fill="url(#hd-treeglow)" />}
              <image href={holidayUrl('tree')} x={tree.x} y={tree.y} width={tree.w} height={tree.h} preserveAspectRatio="xMidYMax meet" style={{ filter: isDark ? 'saturate(.82) brightness(.94)' : 'saturate(.86) contrast(.96)' }} />
            </>
          )}

          {drift && gutter > 150 && h > 520 && cornerScene(w - gutter / 2, Math.min(1.1, gutter / 330), (x) => h - drift.surf(x), isDark)}

          {drift && (
            <>
              <path d={drift.edge} fill="none" stroke={pal.driftShade} strokeWidth={9} transform="translate(0,-3)" filter="url(#hd-soft)" />
              <path d={drift.fill} fill="url(#hd-drift)" />
              {/* a faint cool shade just under the lip gives the bank volume; on
                  Paper a hairline edge keeps white snow from melting into the page */}
              <path d={drift.edge} fill="none" stroke={pal.lip} strokeWidth={5} transform="translate(0,6)" filter="url(#hd-soft)" opacity={0.7} />
              <path d={drift.edge} fill="none" stroke={pal.driftEdge} strokeWidth={0.9} />
              {tree && <ellipse cx={tree.x + tree.w / 2} cy={tree.y + tree.h - Math.min(22, tree.h * 0.07) + 2} rx={tree.w * 0.46} ry={7} fill={pal.shadowSoft} filter="url(#hd-soft)" opacity={0.8} />}
              {drift.glints.map((g, i) => (
                <path key={i} d={`M${g.x},${g.y - g.s} L${g.x + g.s * 0.3},${g.y} L${g.x},${g.y + g.s} L${g.x - g.s * 0.3},${g.y}Z M${g.x - g.s},${g.y} L${g.x},${g.y + g.s * 0.3} L${g.x + g.s},${g.y} L${g.x},${g.y - g.s * 0.3}Z`}
                  fill={isDark ? '#ffffff' : '#9fb6d4'} className="hd-glint" style={{ ['--d' as string]: g.d, ['--l' as string]: g.l }} />
              ))}
            </>
          )}
        </svg>
      )}
    </div>
  );
}

/**
 * Falling snow across the screen, BEHIND the content (this layer sits under
 * the card), so it passes behind text and boxes, never over them. Soft round flakes in
 * three depths, the near ones bigger and faster, plus a few slowly turning
 * crystals; every flake drifts sideways on its own slow sine. Drawn from
 * pre-rendered sprites on a canvas at ~30fps, paused when the window is hidden,
 * and not at all with reduced motion.
 */
function Snowfall({ w, h, dark }: { w: number; h: number; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const tint = dark ? '255,255,255' : '138,160,192';
    const sprite = (draw: (c: CanvasRenderingContext2D, s: number) => void, s: number) => {
      const c = document.createElement('canvas'); c.width = c.height = s * dpr;
      const g = c.getContext('2d')!; g.scale(dpr, dpr); draw(g, s); return c;
    };
    // Paper: smaller dots and mostly crystals with a hairline shadow (round
    // grey-blue dots on cream read as ink specks).
    const sizes = dark ? [5, 8, 12] : [3, 4.5, 6];
    const dots = sizes.map((s) => sprite((g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, `rgba(${tint},1)`); gr.addColorStop(0.5, `rgba(${tint},.75)`); gr.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }, s));
    const crystal = sprite((g, s) => {
      g.translate(s / 2, s / 2); g.strokeStyle = `rgba(${tint},.95)`; g.lineWidth = 1.1; g.lineCap = 'round';
      if (!dark) { g.shadowColor = 'rgba(40,62,96,.35)'; g.shadowBlur = 1.2; g.shadowOffsetY = 0.6; }
      for (let i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3);
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 0.42);
        g.moveTo(0, -s * 0.22); g.lineTo(-s * 0.1, -s * 0.31); g.moveTo(0, -s * 0.22); g.lineTo(s * 0.1, -s * 0.31);
        g.stroke();
      }
    }, 18);
    const count = Math.min(220, Math.round((w * h) / (dark ? 8500 : 12000)));
    type F = { x: number; y: number; depth: number; vy: number; amp: number; f: number; ph: number; crystal: boolean; rot: number; vr: number; a: number };
    const spawnX = () => Math.random() * w;
    const make = (y: number): F => {
      const depth = Math.random() < 0.5 ? 0 : Math.random() < 0.6 ? 1 : 2;
      return { x: spawnX(), y, depth, vy: [16, 26, 40][depth] * (0.8 + Math.random() * 0.4), amp: 8 + Math.random() * 22, f: 0.25 + Math.random() * 0.5,
        ph: Math.random() * 6.3, crystal: Math.random() < (dark ? 0.12 : 0.6), rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.6, a: [0.45, 0.7, 0.95][depth] };
    };
    const flakes = Array.from({ length: count }, () => make(Math.random() * h));
    let raf = 0, last = performance.now(), acc = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      acc += now - last; last = now;
      if (acc < 33) return;
      const dt = Math.min(0.1, acc / 1000); acc = 0;
      ctx.clearRect(0, 0, w, h);
      const t = now / 1000;
      for (const p of flakes) {
        p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y > h + 10) Object.assign(p, make(-10));
        const x = p.x + Math.sin(t * p.f + p.ph) * p.amp;
        // over the centre column, where the text is, the flakes stay faint
        const centre = Math.abs(x - w / 2) < 430;
        ctx.globalAlpha = p.a * (centre ? (p.depth === 2 ? 0.22 : 0.5) : 1) * (dark ? 1 : 0.75);
        if (p.crystal) {
          const s = 12 + p.depth * 3;
          ctx.save(); ctx.translate(x, p.y); ctx.rotate(p.rot); ctx.drawImage(crystal, -s / 2, -s / 2, s, s); ctx.restore();
        } else {
          const s = sizes[p.depth];
          ctx.drawImage(dots[p.depth], x - s / 2, p.y - s / 2, s, s);
        }
      }
      ctx.globalAlpha = 1;
    };
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
  }, [w, h, dark]);
  return <canvas ref={ref} className="absolute inset-0" style={{ width: w, height: h }} />;
}

/** The bottom-right group, balancing the tree: a lantern glowing behind, the
 *  snowman, three gifts in front, all painted stickers (public/holiday) in the
 *  tree's style, each standing in the drift (`ground(x)` is the snow surface;
 *  the drift drawn afterwards covers their feet). */
const STICKERS = { lantern: [154, 240], snowman: [239, 312], giftRed: [236, 222], giftGreen: [211, 197], giftWhite: [141, 137] } as const;
function cornerScene(cx: number, k: number, ground: (x: number) => number, dark: boolean) {
  const place = (name: keyof typeof STICKERS, x: number, hgt: number, sink: number) => {
    const [sw, sh] = STICKERS[name];
    const ww = (hgt * sw) / sh;
    return { name, x: x - ww / 2, y: ground(x) + sink * k - hgt, w: ww, h: hgt };
  };
  // back to front
  const items = [
    place('lantern', cx - 78 * k, 104 * k, 10),
    place('snowman', cx + 12 * k, 150 * k, 12),
    place('giftRed', cx - 112 * k, 58 * k, 9),
    place('giftGreen', cx - 40 * k, 50 * k, 10),
    place('giftWhite', cx + 92 * k, 38 * k, 8),
  ];
  const lantern = items[0];
  const tone = dark ? 'saturate(.85) brightness(.94)' : 'saturate(.9) contrast(.97)';
  return (
    <g>
      {dark && <circle cx={lantern.x + lantern.w / 2} cy={lantern.y + lantern.h * 0.58} r={95 * k} fill="url(#hd-lanternglow)" />}
      {items.map((it) => (
        <image key={it.name} href={holidayUrl(it.name)} x={it.x} y={it.y} width={it.w} height={it.h} preserveAspectRatio="xMidYMax meet" style={{ filter: tone }} />
      ))}
    </g>
  );
}

/** A holly leaf along +x: a lens with three spikes each side, tip at (30,0). */
function hollyLeaf() {
  const top: string[] = [], bot: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const x = i * 5, w = Math.sin((i / 6.4) * Math.PI) * 9;
    const spike = i % 2 ? 3.2 : 0;
    top.push(`${x},${-w - spike}`); bot.unshift(`${x},${w + spike}`);
  }
  return `M0,0 L${top.join(' L')} L32,0 L${bot.join(' L')} Z`;
}

function starPath(cx: number, cy: number, R: number, r: number) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`;
  }
  return d + 'Z';
}

type Needle = { x1: number; y1: number; x2: number; y2: number; c: string; w: number };
type Bough = { needles: Needle[]; twigs: string[]; snowOnTwigs: string[]; cap: string; icicles: string[]; bauble: { x: number; y: number; len: number; color: [string, string] }; holly: { x: number; y: number }; cone: { x: number; y: number } };

/** One bough in a 330×260 box whose top-right corner is (0,0) and which grows
 *  down and to the left (negative x). Mirrored for the left corner. */
function drawBough(variant: Variant): Bough {
  const r = rng(variant === 'christmas' ? 3 : 5);
  // Back to front: darker layers first, so the front needles catch the light.
  const layers = [['#0b2c1b', '#113a24', '#174a2e'], ['#14432a', '#1b5636', '#236a42'], ['#1e5c38', '#2a7247', '#3b8a59']];
  const needles: Needle[] = [];
  const twigs: string[] = [];
  const snowOnTwigs: string[] = [];
  const needleRow = (sx: number, sy: number, cx: number, cy: number, ex: number, ey: number, len0: number, layer: number, snowy: boolean) => {
    twigs.push(`M${sx},${sy} Q${cx},${cy} ${ex},${ey}`);
    const L = Math.hypot(ex - sx, ey - sy);
    const steps = Math.floor(L / 2.3);
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const q = quad([sx, sy], [cx, cy], [ex, ey], t);
      const dir = Math.atan2(q.dy, q.dx);
      const len = len0 * (1 - t * 0.45) * (0.75 + r() * 0.5);
      for (const side of [-1, 1]) {
        const ang = dir + side * (0.62 + r() * 0.4);
        needles.push({ x1: q.x, y1: q.y, x2: q.x + Math.cos(ang) * len, y2: q.y + Math.sin(ang) * len, c: layers[layer][Math.floor(r() * 3)], w: 1.25 + r() * 0.5 });
      }
      if (snowy && i % 15 === 6 && t < 0.75 && r() > 0.3) {
        const sw = 3.5 + r() * 5, hh = 3 + r() * 3;
        snowOnTwigs.push(`M${q.x - sw},${q.y} c${sw * 0.2},${-hh} ${sw * 0.7},${-hh * 1.4} ${sw},${-hh} c${sw * 0.4},${-hh * 0.5} ${sw},${0} ${sw},${hh} c${-sw * 0.6},${2} ${-sw * 1.4},${2} ${-sw * 2},0Z`);
      }
    }
  };
  // Five branches fan out of the corner, each with side twigs both ways.
  const branches = [
    { a: 196, len: 330, y: 8, layer: 0 }, { a: 214, len: 280, y: 18, layer: 0 },
    { a: 232, len: 220, y: 4, layer: 1 }, { a: 205, len: 250, y: 44, layer: 1 },
    { a: 222, len: 190, y: 62, layer: 2 }, { a: 245, len: 150, y: 24, layer: 2 },
  ];
  for (const b of branches) {
    const a = (b.a * Math.PI) / 180;
    const sx = -2 - r() * 8, sy = b.y;
    const ex = sx + Math.cos(a) * b.len, ey = sy - Math.sin(a) * b.len * 0.55 + b.len * 0.12;
    const cx = (sx + ex) / 2, cy = (sy + ey) / 2 - 10 - r() * 10;
    needleRow(sx, sy, cx, cy, ex, ey, 15, b.layer, b.layer > 0);
    // side twigs every ~30px, alternating, angled toward the tip
    const k = Math.floor(b.len / 30);
    for (let i = 1; i < k; i++) {
      const t = i / k;
      const q = quad([sx, sy], [cx, cy], [ex, ey], t);
      const dir = Math.atan2(q.dy, q.dx);
      const side = i % 2 ? 1 : -1;
      const ang = dir + side * (0.55 + r() * 0.25);
      const tl = (64 - t * 40) * (0.8 + r() * 0.4);
      const tx = q.x + Math.cos(ang) * tl, ty = q.y + Math.sin(ang) * tl;
      needleRow(q.x, q.y, (q.x + tx) / 2 + side * 4, (q.y + ty) / 2 - 3, tx, ty, 11, b.layer, b.layer > 0 && side < 0);
    }
  }
  // The snow cap: a heavy pillow over the corner, thick at the corner and
  // thinning along the top, with a scalloped underside and a few icicles.
  const END = -270;
  const icicles: string[] = [];
  let cap = `M${END},-4 L4,-4 L4,52`;
  let x = 4;
  while (x > END + 30) {
    const nx = Math.max(END + 30, x - 22 - r() * 26);
    const k = 1 - (-nx) / -END;             // 1 at the corner, 0 at the end
    const depth = 8 + 46 * Math.pow(k, 0.8) + (r() - 0.5) * 8 * k;
    cap += ` Q${(x + nx) / 2},${depth + 9 * k + 3} ${nx},${depth}`;
    if (r() > 0.55 && k > 0.25) { const ix = (x + nx) / 2; icicles.push(`M${ix - 2.4},${depth + 5} Q${ix},${depth + 10 + r() * 13} ${ix + 2.4},${depth + 5}Z`); }
    x = nx;
  }
  cap += ` Q${END + 10},6 ${END},-4 Z`;

  const bauble = { x: -136 - r() * 24, y: 84, len: 40 + r() * 20, color: (variant === 'christmas' ? ['#ff5a52', '#8e0b12'] : ['#f8ecc0', '#9c7a24']) as [string, string] };
  return { needles, twigs, snowOnTwigs, cap, icicles, bauble, holly: { x: -78, y: 74 }, cone: { x: -196, y: 80 } };
}

function boughSvg(b: Bough, pal: { snow1: string; snow2: string; snowEdge: string; shadow: string }, key: string) {
  const { bauble: bb, holly: h, cone } = b;
  return (
    <g>
      <path d={b.cap} transform="translate(-4,10)" fill={pal.shadow} filter="url(#hd-soft)" />
      {b.twigs.map((d, i) => <path key={`t${i}`} d={d} fill="none" stroke="#3b2817" strokeWidth={i < 6 ? 2.6 : 1.4} strokeLinecap="round" />)}
      {b.needles.map((n, i) => <line key={i} x1={n.x1} y1={n.y1} x2={n.x2} y2={n.y2} stroke={n.c} strokeWidth={n.w} strokeLinecap="round" />)}
      {b.snowOnTwigs.map((d, i) => <path key={`s${i}`} d={d} fill={pal.snow1} stroke={pal.snowEdge} strokeWidth={0.6} />)}
      {/* pine cone: rows of pointed scales, widest near the top, overlapping downward */}
      <g transform={`translate(${cone.x},${cone.y}) rotate(14)`}>
        <path d="M0,-6 L0,-1" stroke="#4a2c14" strokeWidth={2} />
        {Array.from({ length: 7 }).map((_, row) => {
          const wdt = 7.5 * Math.sin(((row + 1.3) / 8.3) * Math.PI) + 1.5;
          const n = row < 6 ? 3 : 2;
          return Array.from({ length: n }).map((__, col) => {
            const cx = (col - (n - 1) / 2) * wdt * 0.95 + (row % 2 ? 1.4 : -1.4);
            const cy = row * 4.4;
            return <path key={`${row}-${col}`} d={`M${cx - wdt * 0.55},${cy} Q${cx},${cy + 7.5} ${cx + wdt * 0.55},${cy} Q${cx},${cy - 2.5} ${cx - wdt * 0.55},${cy}Z`} fill={row % 2 ? '#8a5a2c' : '#9c6834'} stroke="#4a2c14" strokeWidth={0.7} />;
          });
        })}
      </g>
      {/* holly: two spiky leaves and three berries */}
      <g transform={`translate(${h.x},${h.y})`}>
        <path d={hollyLeaf()} transform="rotate(-160)" fill="#1b5a32" stroke="#0e361e" strokeWidth={0.8} />
        <path d={hollyLeaf()} transform="rotate(-25)" fill="#246b3d" stroke="#0e361e" strokeWidth={0.8} />
        <path d="M2,-1 L24,-8" transform="rotate(-25)" stroke="#5f9c6c" strokeWidth={0.7} opacity={0.8} />
        <path d="M2,-1 L24,-8" transform="rotate(-160)" stroke="#4e8a5c" strokeWidth={0.7} opacity={0.8} />
        {[[-4, 2], [4, 3], [0, 8]].map(([bx, by], i) => (
          <g key={i}><circle cx={bx} cy={by} r={4.4} fill="#c0141c" /><circle cx={bx - 1.3} cy={by - 1.4} r={1.3} fill="#ff9a9a" /></g>
        ))}
      </g>
      {/* bauble on a thread, swinging */}
      <g className="hd-sway" style={{ transformOrigin: `${bb.x}px ${bb.y}px`, ['--d' as string]: '4.2s', ['--l' as string]: key === 'l' ? '-2s' : '0s' }}>
        <line x1={bb.x} y1={bb.y} x2={bb.x} y2={bb.y + bb.len} stroke="#c9a14a" strokeWidth={0.9} />
        <rect x={bb.x - 3.2} y={bb.y + bb.len - 1} width={6.4} height={4.5} rx={1} fill="#d8b45a" />
        <radialGradient id={`hd-bb-${key}`} cx=".35" cy=".3"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".18" stopColor={bb.color[0]} /><stop offset="1" stopColor={bb.color[1]} /></radialGradient>
        <circle cx={bb.x} cy={bb.y + bb.len + 13} r={11} fill={`url(#hd-bb-${key})`} />
      </g>
      {/* the snow cap sits on top of everything */}
      <path d={b.cap} fill="url(#hd-snow)" stroke={pal.snowEdge} strokeWidth={1} />
      {b.icicles.map((d, i) => <path key={`i${i}`} d={d} fill={pal.snow2} opacity={0.9} />)}
    </g>
  );
}

/**
 * Snow settling on top of the welcome screen's boxes and logo ([data-snow]):
 * a lumpy ledge on each top edge that builds up over the first minute, the
 * way snow settles. It lies above the content but only over the top edge,
 * which is padding, so no text is ever covered.
 */
export function SnowLedges() {
  const { isDark } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [rects, setRects] = useState<{ x: number; y: number; w: number; logo: boolean }[]>([]);
  useEffect(() => {
    const el = box.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const measure = () => {
      const o = el.getBoundingClientRect();
      setRects([...root.querySelectorAll<HTMLElement>('[data-snow]')].map((n) => {
        const b = n.getBoundingClientRect();
        const logo = n.dataset.snow === 'logo';
        // The logo is a glyph with air around it: settle on the letter, not the image box.
        return logo
          ? { x: b.left - o.left + b.width * 0.2, y: b.top - o.top + b.height * 0.27, w: b.width * 0.6, logo }
          : { x: b.left - o.left, y: b.top - o.top, w: b.width, logo };
      }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    root.querySelectorAll('[data-snow]').forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  }, []);
  const ledges = useMemo(() => {
    const r = rng(17);
    return rects.flatMap((b) => {
      // Not clones: some boxes stay bare, the rest differ in length and depth.
      if (!b.logo && r() < 0.22) return [];
      const hmax = b.logo ? 6 : Math.min(12, 6 + b.w / 80) * (0.55 + r() * 0.65);
      const from = b.logo ? 0 : r() < 0.5 ? 0 : r() * 0.3, to = b.logo ? 1 : r() < 0.5 ? 1 : 1 - r() * 0.3;
      const inset = b.logo ? 0 : 3;
      const x0 = b.x + inset + (b.w - 2 * inset) * from, x1 = b.x + inset + (b.w - 2 * inset) * to, base = b.y + (b.logo ? 1 : 2.5);
      // Soft, not jagged: a few gentle mounds joined by curves (straight
      // segments between random heights looked like torn paper).
      const n = Math.max(3, Math.round((x1 - x0) / (30 + r() * 26)));
      const pts: [number, number][] = [[x0, base]];
      for (let i = 1; i < n; i++) {
        const t = i / n;
        pts.push([x0 + (x1 - x0) * t, base - hmax * Math.pow(Math.sin(Math.PI * t), 0.4) * (0.6 + r() * 0.5)]);
      }
      pts.push([x1, base]);
      let top = `M${x0},${base}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i], [qx, qy] = pts[i + 1];
        top += ` Q${px.toFixed(1)},${py.toFixed(1)} ${((px + qx) / 2).toFixed(1)},${((py + qy) / 2).toFixed(1)}`;
      }
      top += ` Q${x1 - 1},${base - 1} ${x1},${base}`;
      // underside hugs the edge, with one or two soft sags over the card
      let under = '';
      const sags = b.logo ? [] : [0.2 + r() * 0.25, 0.6 + r() * 0.25].filter(() => r() > 0.35);
      under += ` L${x1},${base + 1}`;
      for (const t of sags.sort((p, q) => q - p)) {
        const sx = x0 + (x1 - x0) * t, sw = 6 + r() * 6, dep = 2 + r() * 2.5;
        under += ` L${(sx + sw).toFixed(1)},${base + 1} Q${sx.toFixed(1)},${(base + 1 + dep * 2).toFixed(1)} ${(sx - sw).toFixed(1)},${base + 1}`;
      }
      under += ` L${x0},${base + 1}`;
      return [{ d: top + under + ' Z', d0: `${35 + r() * 30}s`, l0: `${r() * 6}s` }];
    });
  }, [rects]);
  return (
    <div ref={box} className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }} aria-hidden>
      <style>{`
@keyframes hd-settle { from { transform: scaleY(.08) } to { transform: scaleY(1) } }
.hd-settle { transform-box: fill-box; transform-origin: 50% 100%; animation: hd-settle var(--d) cubic-bezier(.2,.6,.3,1) var(--l) both; }
@media (prefers-reduced-motion: reduce) { .hd-settle { animation: none; } }
`}</style>
      <svg className="absolute inset-0 w-full h-full overflow-visible">
        <defs>
          <linearGradient id="hd-ledge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset=".45" stopColor={isDark ? '#f4f7fb' : '#eef3f9'} /><stop offset="1" stopColor={isDark ? '#d6e1ee' : '#b8c8dc'} />
          </linearGradient>
          <filter id="hd-ledge-shadow" x="-5%" y="-50%" width="110%" height="250%"><feDropShadow dx="0" dy={isDark ? 1.2 : 1.6} stdDeviation={isDark ? 1.2 : 1.5} floodColor={isDark ? '#000' : '#2c4a74'} floodOpacity={isDark ? 0.6 : 0.5} /></filter>
        </defs>
        {ledges.map((l, i) => (
          <path key={i} d={l.d} className="hd-settle" fill="url(#hd-ledge)" stroke={isDark ? 'none' : 'rgba(96,122,160,.6)'} strokeWidth={0.7}
            filter="url(#hd-ledge-shadow)" style={{ ['--d' as string]: l.d0, ['--l' as string]: l.l0 }} />
        ))}
      </svg>
    </div>
  );
}
