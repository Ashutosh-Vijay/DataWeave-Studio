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
@keyframes hd-twinkle { 0%, 100% { opacity: .95 } 45% { opacity: .35 } 60% { opacity: 1 } }
@keyframes hd-sway { 0%, 100% { transform: rotate(-5deg) } 50% { transform: rotate(5deg) } }
@keyframes hd-sway-sm { 0%, 100% { transform: rotate(-3deg) } 50% { transform: rotate(3deg) } }
.hd-glow { animation: hd-twinkle var(--d) ease-in-out var(--l) infinite; }
.hd-sway { transform-box: view-box; animation: hd-sway var(--d) ease-in-out var(--l) infinite; }
.hd-sway-sm { transform-box: view-box; animation: hd-sway-sm var(--d) ease-in-out var(--l) infinite; }
@media (prefers-reduced-motion: reduce) { .hd-glow, .hd-sway, .hd-sway-sm { animation: none; } }
`;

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
    ? { wire: '#2b2620', bulb: '#ffd27a', core: '#fff4d6', halo: '255,186,84', star1: '#ffe9a8', star2: '#c8902a', snow1: '#ffffff', snow2: '#cfdcec', snowEdge: 'rgba(0,0,0,0)', shadow: 'rgba(0,0,0,.55)' }
    : { wire: '#5a4a3b', bulb: '#f2a531', core: '#fff1cc', halo: '230,150,40', star1: '#f6d067', star2: '#a8721a', snow1: '#ffffff', snow2: '#c7d4e4', snowEdge: 'rgba(96,118,150,.55)', shadow: 'rgba(52,72,104,.30)' };

  // Festoons, the way lights are really hung: scallops between hanging points
  // along the top, a second strand offset by half a scallop and hung lower.
  const lights = useMemo(() => {
    if (w < 900 || sagRoom < 50) return null;
    const r = rng(7);
    const left = gutter > 140 ? corner * 0.72 : 30;
    const right = w - left;
    const depth = Math.min(sagRoom, 104);
    const span = right - left;
    const n = Math.max(2, Math.round(span / 440));
    const step = span / n;
    const strands: { d: string; bulbs: { x: number; y: number; a: number; d: string; l: string; big: boolean }[]; stars: { x: number; y: number; len: number; d: string; l: string }[] }[] = [];
    for (const [shift, sag, y0] of [[0, depth * 0.5, 3], [0, depth * 0.95, 3]] as const) {
      let d = '';
      const bulbs: (typeof strands)[number]['bulbs'] = [];
      const stars: (typeof strands)[number]['stars'] = [];
      const starts = Array.from({ length: n + (shift ? 1 : 0) }, (_, i) => left + (i - shift) * step);
      for (const x0 of starts) {
        const xa = Math.max(left - (shift ? step / 2 : 0), x0), xb = Math.min(right + (shift ? step / 2 : 0), x0 + step);
        if (xb - xa < 40) continue;
        const p0: [number, number] = [xa, y0], p1: [number, number] = [xb, y0];
        const c: [number, number] = [(xa + xb) / 2, y0 + sag * 2];
        d += `M${xa},${y0} Q${c[0]},${c[1]} ${xb},${y0} `;
        const k = Math.floor((xb - xa) / 36);
        for (let j = 1; j < k; j++) {
          const q = quad(p0, c, p1, j / k);
          bulbs.push({ x: q.x, y: q.y, a: (Math.atan2(q.dy, q.dx) * 180) / Math.PI + 90, d: `${2.4 + r() * 3.4}s`, l: `-${r() * 5}s`, big: r() > 0.85 });
        }
        // A star hangs from each hanging point of the upper strand.
        if (sag < depth * 0.6 && x0 > left) stars.push({ x: x0, y: y0 + 1, len: 16 + r() * 22, d: `${3.5 + r() * 2}s`, l: `-${r() * 4}s` });
      }
      strands.push({ d, bulbs, stars });
    }
    return strands;
  }, [w, sagRoom, gutter, corner]);

  const bough = useMemo(() => (corner < 80 ? null : drawBough(variant)), [corner, variant]);
  const drift = useMemo(() => {
    if (w < 400) return null;
    const r = rng(11);
    let d = `M0,${h} L0,${h - 14}`;
    for (let x = 0; x < w; x += 40 + r() * 60) {
      const nx = Math.min(w, x + 40 + r() * 70);
      d += ` Q${(x + nx) / 2},${h - 20 - r() * 18} ${nx},${h - 10 - r() * 8}`;
    }
    return `${d} L${w},${h} Z`;
  }, [w, h]);

  return (
    <div ref={box} className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      <style>{CSS}</style>
      {w > 0 && (
        <svg width={w} height={h} className="absolute inset-0">
          <defs>
            <radialGradient id="hd-halo">
              <stop offset="0" stopColor={`rgba(${pal.halo},.75)`} />
              <stop offset=".45" stopColor={`rgba(${pal.halo},.22)`} />
              <stop offset="1" stopColor={`rgba(${pal.halo},0)`} />
            </radialGradient>
            <radialGradient id="hd-bulb" cx=".4" cy=".35">
              <stop offset="0" stopColor={pal.core} />
              <stop offset=".6" stopColor={pal.bulb} />
              <stop offset="1" stopColor={pal.star2} />
            </radialGradient>
            <linearGradient id="hd-star" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={pal.star1} />
              <stop offset="1" stopColor={pal.star2} />
            </linearGradient>
            <linearGradient id="hd-snow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={pal.snow1} />
              <stop offset="1" stopColor={pal.snow2} />
            </linearGradient>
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
                <g key={k}>
                  <circle cx={b.x} cy={b.y + 5} r={b.big ? 15 : 11} fill="url(#hd-halo)" className="hd-glow" style={{ ['--d' as string]: b.d, ['--l' as string]: b.l }} />
                  <g transform={`rotate(${b.a} ${b.x} ${b.y})`}>
                    <rect x={b.x - 1.6} y={b.y - 1} width={3.2} height={3.4} rx={0.6} fill={pal.wire} />
                    <ellipse cx={b.x} cy={b.y + 5.4} rx={b.big ? 3 : 2.4} ry={b.big ? 4.2 : 3.4} fill="url(#hd-bulb)" />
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

          {drift && (
            <>
              <path d={drift} transform="translate(0,-3)" fill={pal.shadow} filter="url(#hd-soft)" />
              <path d={drift} fill="url(#hd-snow)" stroke={pal.snowEdge} strokeWidth={1} />
            </>
          )}
        </svg>
      )}
    </div>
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
