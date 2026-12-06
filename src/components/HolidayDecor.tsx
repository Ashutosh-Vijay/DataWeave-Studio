/**
 * Festival dressing for the welcome screen (Christmas, New Year, Diwali), built
 * from painted stickers (public/holiday/*.webp, cut from ChatGPT image sheets).
 * Christmas: a lantern garland and lights, snowy pine corners, a tree and a
 * snowman in a bank of snow, snow falling and settling on the cards and logo.
 * Diwali: marigold torans, paper lanterns, lamps on a rangoli, flowers falling.
 * Holi: silk drapes and bunting, colour thrown on the walls, pots of gulal, a dhol.
 * Halloween: a moon and pumpkin strings, bare branches, a haunted house in the fog.
 * Vampire: velvet drapes, mirrors, a coffin and a castle, rose petals falling.
 * Thanksgiving: maple garlands, a cornucopia, pumpkins and wheat, the dinner, leaves.
 * Chinese New Year: plum blossom and lanterns, a dragon, a lion, a drum and a gate.
 * Valentine's Day: rose garlands, hearts, a bear, chocolates, a bouquet, petals.
 *
 * The images are the art; the code only places, sizes, flips and varies them
 * to fit the window, and moves them (twinkle, sway, fall, settle). Everything
 * stays out of the card: the top pieces only use the gap above it (measured
 * from [data-empty-card]), the rest live in the gutters, and nothing takes
 * clicks. Per theme only the treatment changes: a warm glow on Dusk, a soft
 * shadow on Paper (a glow, or white snow, does nothing on a light page).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../ThemeContext';
import { holidayUrl } from '../assets';

export type Variant = 'christmas' | 'newyear' | 'diwali' | 'holi' | 'halloween' | 'vampire' | 'thanksgiving' | 'cny' | 'valentine';

/** Natural size of each sticker in public/holiday. */
const SZ = {
  tree: [533, 700], garland: [1400, 403], lightsWarm: [327, 100], lightsColor: [340, 87], branch: [396, 181],
  bauble: [139, 170], bow: [216, 179], holly: [204, 164], cone: [131, 155], strip: [290, 61], mound: [295, 99],
  flakeA: [106, 114], flakeB: [92, 103], flakeC: [40, 44], sparkle: [160, 120],
  slamp: [233, 320], snowman: [239, 312], santa: [346, 420], sgiftRed: [260, 226], sgiftGreen: [260, 251], sgiftWhiteS: [217, 220],
  // New Year, navy and gold
  nyCornerL: [258, 300], nyCornerR: [273, 300], nyGarland: [832, 198], nyClock: [300, 267], nyBalloons: [213, 330], nyBucket: [234, 280],
  nyPoppers: [208, 260], nyGifts: [320, 147], nyHat: [146, 170], nyBanner: [460, 181], nyStar: [90, 85], nyFlakeGold: [85, 90],
  nyStreamGold: [65, 90], nyStreamBlue: [73, 90], nySwagA: [700, 258], nySwagB: [685, 300], nySnowman: [256, 340],
  // Diwali: marigolds, brass and lamps
  dwDiyas: [380, 207], dwRangoli: [594, 412], dwKandil: [216, 440], dwToran: [640, 316], dwSweets: [340, 240], dwKalash: [320, 311],
  dwLamp: [358, 460], dwLotus: [420, 230], dwDiyasB: [380, 179], dwMandala: [520, 416], dwKandilB: [278, 440], dwToranB: [560, 247],
  dwMariO: [90, 90], dwMariY: [78, 84], dwFlower: [76, 72],
  // Holi: silk, gulal and a drum
  hlBowls: [380, 217], hlPichkari: [340, 245], hlPot: [360, 288], hlDhol: [380, 249], hlDrape: [560, 355], hlGujiya: [320, 217],
  hlBucket: [325, 360], hlToran: [480, 242], hlDrapeB: [480, 190], hlPiles: [300, 126], hlHand: [187, 194], hlSplat: [220, 177],
  hlBunting: [460, 162], hlSwoosh: [340, 160], hlHibiscus: [240, 165], hlLaddoo: [200, 143], hlPetalA: [59, 33], hlPetalB: [61, 33],
  // Halloween: pumpkins, a haunted house, fog
  hwBranchL: [439, 298], hwString: [453, 166], hwBanner: [203, 262], hwBranchR: [356, 300], hwMoon: [480, 288], hwBat: [200, 94], hwBatS: [126, 53],
  hwLeafA: [84, 61], hwLeafB: [51, 54], hwLeafC: [92, 74], hwFly: [36, 36], hwLantern: [110, 224], hwSkull: [113, 120],
  hwGround: [503, 120], hwFog: [1072, 91], hwFence: [332, 100], hwTomb: [195, 148], hwWeb: [400, 377], hwRip: [340, 304],
  hwCat: [318, 360], hwBasket: [340, 300], hwPumpkin: [400, 301], hwHouse: [560, 396], hwCauldron: [380, 293],
  // Vampire: velvet, silver and roses
  vpCandles: [347, 400], vpCoffin: [402, 420], vpGoblet: [174, 300], vpRoses: [420, 265], vpPetal: [83, 44],
  vpCastle: [560, 403], vpMirror: [360, 400], vpDrape: [560, 331], vpBook: [260, 259],
  // Thanksgiving: the harvest
  tgHorn: [460, 315], tgLantern: [265, 420], tgGarland: [900, 290], tgPumpkins: [440, 288], tgTurkey: [320, 209], tgWheat: [316, 440], tgPie: [280, 204],
  tgLeafA: [120, 106], tgLeafB: [110, 103], tgLeafC: [110, 94], tgLeafD: [120, 99], tgLeafE: [110, 100],
  // Chinese New Year: red and gold
  cnTop: [1500, 258], cnPetalA: [50, 29], cnPetalB: [47, 43], cnDragon: [502, 394], cnLantern: [308, 440], cnLion: [380, 331], cnBranch: [420, 265],
  cnLanternHex: [192, 397], cnLanternFu: [123, 360], cnGate: [476, 386], cnScroll: [226, 334], cnKnot: [181, 355],
  cnEnvelopes: [225, 240], cnIngots: [260, 208], cnFan: [340, 253], cnDrum: [320, 300],
  // Valentine's Day: roses and ribbon
  vdBear: [359, 420], vdChocs: [380, 269], vdHeartBox: [340, 308], vdGarland: [900, 291], vdHearts: [420, 332], vdBouquet: [430, 440], vdLetters: [320, 258],
  vdPetalA: [90, 78], vdPetalB: [90, 68], vdPetalC: [90, 52], vdPetalD: [90, 59], vdPetalE: [80, 51],
} as const;
type Name = keyof typeof SZ;

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A sticker at (x, y) with width w (height from its aspect), optionally mirrored. */
type Piece = { n: Name; x: number; y: number; w: number; flip?: boolean; cls?: string; d?: string; l?: string; o?: string; fx?: string };
const hOf = (n: Name, w: number) => (w * SZ[n][1]) / SZ[n][0];
function Sticker({ p }: { p: Piece }) {
  const h = hOf(p.n, p.w);
  const img = <image href={holidayUrl(p.n)} x={0} y={0} width={p.w} height={h} preserveAspectRatio="none" style={p.fx ? { filter: p.fx } : undefined} />;
  return (
    <g transform={`translate(${p.x},${p.y})`}>
      <g className={p.cls} style={p.cls ? { transformOrigin: p.o ?? `${p.w / 2}px 0px`, ['--d' as string]: p.d, ['--l' as string]: p.l } : undefined}>
        {p.flip ? <g transform={`translate(${p.w},0) scale(-1,1)`}>{img}</g> : img}
      </g>
    </g>
  );
}

function MovingSticker({ p }: { p: Piece }) {
  return (
    <div className={p.cls} style={{ position: 'absolute', left: p.x, top: p.y, width: p.w, height: hOf(p.n, p.w), transformOrigin: p.o ?? '50% 0%',
      willChange: 'opacity, transform', ['--d' as string]: p.d, ['--l' as string]: p.l }}>
      <img src={holidayUrl(p.n)} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block', transform: p.flip ? 'scaleX(-1)' : undefined, filter: p.fx }} />
    </div>
  );
}

const CSS = `
@keyframes hd-twinkle { 0%, 100% { opacity: 1 } 40% { opacity: .78 } 60% { opacity: 1 } 75% { opacity: .88 } }
@keyframes hd-sway { 0%, 100% { transform: rotate(-4deg) } 50% { transform: rotate(4deg) } }
@keyframes hd-sway-sm { 0%, 100% { transform: rotate(-1.6deg) } 50% { transform: rotate(1.6deg) } }
@keyframes hd-bob { 0%, 100% { transform: translateY(0) rotate(-1.5deg) } 50% { transform: translateY(-7px) rotate(1.5deg) } }
@keyframes hd-glint { 0%, 70%, 100% { opacity: 0; transform: scale(.4) } 80% { opacity: 1; transform: scale(1) } 90% { opacity: .25; transform: scale(.65) } }
@keyframes hd-settle { from { transform: scaleY(.1) } to { transform: scaleY(1) } }
.hd-twinkle { animation: hd-twinkle var(--d) ease-in-out var(--l) infinite; }
.hd-sway { animation: hd-sway var(--d) ease-in-out var(--l) infinite; }
.hd-sway-sm { animation: hd-sway-sm var(--d) ease-in-out var(--l) infinite; }
.hd-bob { animation: hd-bob var(--d) ease-in-out var(--l) infinite; }
.hd-glint { animation: hd-glint var(--d) ease-in-out var(--l) infinite; }
.hd-settle { transform-box: fill-box; transform-origin: 50% 100%; animation: hd-settle var(--d) cubic-bezier(.2,.6,.3,1) var(--l) both; }
@media (prefers-reduced-motion: reduce) { .hd-twinkle, .hd-sway, .hd-sway-sm, .hd-bob, .hd-glint, .hd-settle { animation: none; } }
`;

/** Per-theme treatment of the same images. */
function fx(dark: boolean) {
  return dark
    ? { rim: 'drop-shadow(0 0 6px rgba(176,124,255,.55))', shade: 'brightness(2.1) drop-shadow(0 0 5px rgba(176,124,255,.7))', snow: 'brightness(.9)', light: 'drop-shadow(0 0 5px rgba(255,186,90,.6))', obj: 'saturate(.86) brightness(.95)' }
    : { rim: 'drop-shadow(0 2px 3px rgba(40,30,70,.22))', shade: 'drop-shadow(0 2px 3px rgba(40,30,70,.22))', snow: 'drop-shadow(0 1.5px 1.5px rgba(40,62,96,.38))', light: 'saturate(1.15) drop-shadow(0 1px 1px rgba(70,44,10,.35))', obj: 'saturate(.9) contrast(.97) drop-shadow(0 2px 3px rgba(40,62,96,.18))' };
}

export function HolidayDecor({ variant }: { variant: Variant }) {
  const { isDark } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, top: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const card = el.parentElement?.querySelector('[data-empty-card]') as HTMLElement | null;
      // no card (the splash): leave the same kind of gap a centred card would
      const top = card ? card.getBoundingClientRect().top - el.getBoundingClientRect().top : el.clientHeight * 0.14;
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
  const corner = Math.max(0, Math.min(380, gutter * 0.72));
  const F = fx(isDark);

  const scene = useMemo(() => {
    if (!w || !h) return null;
    const r = rng(variant === 'christmas' ? 7 : variant === 'newyear' ? 9 : variant === 'diwali' ? 11 : variant === 'holi' ? 13 : variant === 'halloween' ? 15 : variant === 'vampire' ? 17 : variant === 'thanksgiving' ? 19 : variant === 'cny' ? 21 : 23);
    // the vampire's things are dark silver and deep red: on Dusk a crimson rim keeps them off the page
    const blood = isDark ? 'drop-shadow(0 0 6px rgba(255,64,88,.5))' : F.rim;
    const snowy = variant === 'christmas' || variant === 'newyear';
    const pieces: Piece[] = [];
    const front: Piece[] = [];

    const room = top - 28;
    if (variant === 'christmas') {
    // ── Top: the lantern garland in the middle, light strings either side ──
    if (w >= 900 && room >= 60) {
      const gh = Math.min(room + 8, 165), gw = (gh * SZ.garland[0]) / SZ.garland[1];
      const gx = (w - gw) / 2;
      pieces.push({ n: 'garland', x: gx, y: -gh * 0.06, w: gw, fx: F.light });
      const sh = Math.min(48, room * 0.46);
      const fill = (from: number, to: number, side: number) => {
        const span = to - from;
        if (span < 90) return;
        const avg = sh * 3.6;
        const n = Math.max(1, Math.round(span / (avg * 0.9)));
        const sw = span / (n * 0.9 + 0.1);
        for (let i = 0; i < n; i++) {
          const kind: Name = (i + side) % 2 ? 'lightsWarm' : 'lightsColor';
          const ww = sw * (0.94 + r() * 0.12);
          // every other string twinkles: enough to feel alive, half the animated layers
          pieces.push({ n: kind, x: from + i * sw * 0.9, y: 1 + r() * 7, w: ww, flip: r() > 0.5, fx: F.light, ...(i % 2 ? {} : { cls: 'hd-twinkle', d: `${4 + r() * 4}s`, l: `-${r() * 6}s` }) });
        }
      };
      const edge = corner >= 90 ? corner * 0.62 : 20;
      fill(edge, gx + 14, 0);
      fill(gx + gw - 14, w - edge, 1);
    }

    // ── Corners: a snowy pine branch, with a bow, holly, a cone and a bauble ──
    if (corner >= 90) {
      const bw = corner * 1.05, bh = hOf('branch', bw);
      const right: Piece[] = [
        { n: 'branch', x: w - bw * 0.97, y: -bh * 0.18, w: bw },
        { n: 'cone', x: w - bw * 0.74, y: bh * 0.3, w: corner * 0.15 },
        { n: 'holly', x: w - bw * 0.36, y: bh * 0.14, w: corner * 0.25 },
        { n: 'bauble', x: w - bw * 0.56, y: bh * 0.42, w: corner * 0.17, cls: 'hd-sway', d: '4.6s', l: '0s' },
        { n: 'bow', x: w - corner * 0.36, y: -corner * 0.06, w: corner * 0.34 },
      ];
      for (const p of right) {
        pieces.push({ ...p, fx: p.n === 'branch' ? F.snow : F.obj });
        // the left corner is the mirror image
        pieces.push({ ...p, x: w - p.x - p.w, flip: true, fx: p.n === 'branch' ? F.snow : F.obj, l: p.cls ? '-2.3s' : undefined });
      }
    }
    } else if (variant === 'newyear') {
      // ── New Year, top: the bell garland in the middle, star swags either side ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 4, 118), gw = (gh * SZ.nyGarland[0]) / SZ.nyGarland[1];
        const gx = (w - gw) / 2;
        pieces.push({ n: 'nyGarland', x: gx, y: -gh * 0.04, w: gw, fx: F.light });
        const sh = Math.min(96, room * 0.78);
        const fill = (from: number, to: number, side: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sh * 2.5 * 0.88)));
          const sw = span / (n * 0.88 + 0.12);
          for (let i = 0; i < n; i++) {
            const kind: Name = (i + side) % 2 ? 'nySwagA' : 'nySwagB';
            pieces.push({ n: kind, x: from + i * sw * 0.88, y: -2 + r() * 5, w: sw * (0.96 + r() * 0.08), flip: r() > 0.5, fx: F.light, ...(i % 2 ? {} : { cls: 'hd-twinkle', d: `${5 + r() * 4}s`, l: `-${r() * 6}s` }) });
          }
        };
        const edge = corner >= 90 ? corner * 0.55 : 20;
        fill(edge, gx + 10, 0);
        fill(gx + gw - 10, w - edge, 1);
      }
      // corners: pine sprigs with navy bows and a hanging star
      if (corner >= 90) {
        const cw = corner * 0.68;
        pieces.push({ n: 'nyCornerL', x: -cw * 0.04, y: -cw * 0.08, w: cw, fx: F.obj });
        const rw = (cw * SZ.nyCornerR[0]) / SZ.nyCornerL[0];
        pieces.push({ n: 'nyCornerR', x: w - rw * 0.96, y: -cw * 0.08, w: rw, fx: F.obj });
      }
      // in the gutters: the banner swaying on the left, balloons bobbing on the right
      if (gutter > 170 && h > 600) {
        const bw = Math.min(gutter * 0.82, 320);
        pieces.push({ n: 'nyBanner', x: gutter / 2 - bw / 2, y: h * 0.27, w: bw, fx: F.obj, cls: 'hd-sway-sm', d: '6s', l: '-1s', o: '50% 0%' });
        const lw = Math.min(gutter * 0.42, 150);
        pieces.push({ n: 'nyBalloons', x: w - gutter / 2 - lw / 2, y: h * 0.2, w: lw, fx: F.obj, cls: 'hd-bob', d: '5.2s', l: '-2s', o: '50% 100%' });
      }
    } else if (variant === 'diwali') {
      // ── Diwali, top: marigold torans from edge to edge, the big one in the middle ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 6, 132), gw = (gh * SZ.dwToran[0]) / SZ.dwToran[1];
        const gx = (w - gw) / 2;
        const sh = Math.min(92, room * 0.72);
        const fill = (from: number, to: number, side: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sh * 2.27 * 0.9)));
          const sw = span / (n * 0.9 + 0.1);
          for (let i = 0; i < n; i++) pieces.push({ n: (i + side) % 2 ? 'dwToran' : 'dwToranB', x: from + i * sw * 0.9, y: -3 + r() * 4, w: sw, flip: r() > 0.5, fx: F.light });
        };
        fill(-10, gx + 14, 0);
        fill(gx + gw - 14, w + 10, 1);
        pieces.push({ n: 'dwToran', x: gx, y: -gh * 0.05, w: gw, fx: F.light });
      }
      // paper lanterns hanging in the gutters, turning a little in the air
      if (gutter > 170 && h > 600) {
        const kh = Math.min(230, h * 0.28, gutter * 0.62), y0 = Math.max(24, Math.min(room, 92) * 0.5);
        const hang = (n: Name, cx: number, hgt: number, y: number, d: string, l: string) => {
          const ww = (hgt * SZ[n][0]) / SZ[n][1];
          pieces.push({ n, x: cx - ww / 2, y, w: ww, fx: F.light, cls: 'hd-sway-sm', d, l, o: '50% 0%' });
        };
        hang('dwKandil', gutter * 0.36, kh, y0, '5.4s', '-1s');
        hang('dwKandilB', gutter * 0.78, kh * 0.6, y0 + 4, '4.6s', '-3s');
        hang('dwKandilB', w - gutter * 0.36, kh, y0, '5.8s', '-2.4s');
        hang('dwKandil', w - gutter * 0.78, kh * 0.6, y0 + 4, '4.8s', '-0.6s');
      }
      // a mandala rising from the bottom edge under the card
      if (top > 80) {
        const mw = Math.min(340, w * 0.24), show = Math.min(top * 0.62, hOf('dwMandala', mw) * 0.36);
        pieces.push({ n: 'dwMandala', x: (w - mw) / 2, y: h - show, w: mw, fx: F.obj });
      }
    } else if (variant === 'holi') {
      // ── Holi, top: a silk drape in the middle; drapes, bunting and flower strings either side ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 14, 150), gw = (gh * SZ.hlDrape[0]) / SZ.hlDrape[1];
        const gx = (w - gw) / 2;
        const sw0 = Math.min(250, room * 2.1);
        const kinds: Name[] = ['hlDrapeB', 'hlBunting', 'hlToran'];
        const fill = (from: number, to: number, side: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sw0 * 0.92)));
          const sw = span / (n * 0.92 + 0.08);
          // counted from the middle outwards, so both sides mirror each other
          for (let i = 0; i < n; i++) pieces.push({ n: kinds[(side ? i : n - 1 - i) % 3], x: from + i * sw * 0.92, y: -4 + r() * 4, w: sw, flip: side === 0, fx: F.obj });
        };
        fill(-8, gx + 16, 0);
        fill(gx + gw - 16, w + 8, 1);
        pieces.push({ n: 'hlDrape', x: gx, y: -gh * 0.06, w: gw, fx: F.obj });
      }
      // colour thrown at the walls: splashes, handprints and a sweep of powder in the gutters
      if (gutter > 170 && h > 600) {
        const u = Math.min(1.2, gutter / 320);
        const wall = (n: Name, fx0: number, fy: number, ww: number, side: number, flip = false) =>
          pieces.push({ n, x: (side ? w - gutter : 0) + gutter * fx0 - (ww * u) / 2, y: h * fy, w: ww * u, flip, fx: F.obj });
        wall('hlSplat', 0.3, 0.22, 120, 0); wall('hlHand', 0.72, 0.36, 74, 0); wall('hlSwoosh', 0.36, 0.5, 170, 0);
        wall('hlHand', 0.3, 0.24, 78, 1, true); wall('hlSplat', 0.7, 0.4, 104, 1, true); wall('hlSwoosh', 0.6, 0.55, 160, 1, true);
      }
    } else if (variant === 'halloween') {
      // ── Halloween, top: the moon over a castle, strings of pumpkins either side, a banner in each ──
      // Most of these stickers are near black: on Dusk a violet rim keeps them off the page.
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 18, 140), gw = (gh * SZ.hwMoon[0]) / SZ.hwMoon[1];
        const gx = (w - gw) / 2;
        const sw0 = Math.min(72, room * 0.62) * 2.73;
        const edge = corner >= 90 ? corner * 0.5 : 10;
        const fill = (from: number, to: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sw0 * 0.95)));
          const sw = span / (n * 0.95 + 0.05);
          for (let i = 0; i < n; i++) pieces.push({ n: 'hwString', x: from + i * sw * 0.95, y: -2 + r() * 5, w: sw, flip: r() > 0.5, fx: F.rim });
          const bh = Math.min(room * 0.95, 112), bw = (bh * SZ.hwBanner[0]) / SZ.hwBanner[1];
          pieces.push({ n: 'hwBanner', x: (from + to) / 2 - bw / 2, y: -4, w: bw, flip: from > w / 2, fx: F.rim });
        };
        fill(edge, gx + 20);
        fill(gx + gw - 20, w - edge);
        pieces.push({ n: 'hwMoon', x: gx, y: -gh * 0.1, w: gw, fx: F.rim });
      }
      // corners: bare autumn branches, a cobweb in the right one
      if (corner >= 90) {
        const bw = corner * 0.92, rw = bw * 0.84;
        pieces.push({ n: 'hwBranchL', x: -bw * 0.05, y: -bw * 0.05, w: bw, fx: F.rim }, { n: 'hwBranchR', x: w - rw * 0.96, y: -rw * 0.05, w: rw, fx: F.rim });
      }
      // in the gutters: a spider on its web by the left edge, bats in the air
      if (gutter > 170 && h > 600) {
        const ww = Math.min(gutter * 0.5, 190);
        pieces.push({ n: 'hwWeb', x: -6, y: Math.max(h * 0.27, corner * 0.6), w: ww, flip: true, fx: F.shade, cls: 'hd-sway-sm', d: '7s', l: '-2s', o: '0% 0%' });
        const bat = (n: Name, x: number, fy: number, bw: number, flip: boolean, d: string, l: string) =>
          pieces.push({ n, x, y: h * fy, w: bw, flip, fx: F.shade, cls: 'hd-bob', d, l, o: '50% 50%' });
        bat('hwBat', w - gutter * 0.66, 0.3, 104, false, '3.4s', '-1s'); bat('hwBatS', w - gutter * 0.28, 0.43, 58, false, '2.8s', '-2s');
        bat('hwBatS', gutter * 0.62, 0.22, 62, true, '3s', '-0.4s'); bat('hwBat', gutter * 0.52, 0.52, 84, true, '3.8s', '-2.6s');
      }
    } else if (variant === 'vampire') {
      // ── Vampire, top: velvet drapes on silver chains from edge to edge ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 18, 150), gw = (gh * SZ.vpDrape[0]) / SZ.vpDrape[1];
        const gx = (w - gw) / 2;
        const sw0 = Math.min(240, room * 2.1);
        const fill = (from: number, to: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sw0 * 0.9)));
          const sw = span / (n * 0.9 + 0.1);
          for (let i = 0; i < n; i++) pieces.push({ n: 'vpDrape', x: from + i * sw * 0.9, y: -5 + r() * 3, w: sw, fx: blood });
        };
        fill(-12, gx + 18);
        fill(gx + gw - 18, w + 12);
        pieces.push({ n: 'vpDrape', x: gx, y: -gh * 0.05, w: gw, fx: blood });
      }
      // on the walls: a cracked mirror either side, bats in the air
      if (gutter > 170 && h > 600) {
        const mh = Math.min(200, h * 0.26, gutter * 0.6), mw = (mh * SZ.vpMirror[0]) / SZ.vpMirror[1];
        pieces.push({ n: 'vpMirror', x: gutter * 0.5 - mw / 2, y: h * 0.21, w: mw, fx: blood }, { n: 'vpMirror', x: w - gutter * 0.5 - mw / 2, y: h * 0.21, w: mw, flip: true, fx: blood });
        const bat = (n: Name, x: number, fy: number, bw: number, flip: boolean, d: string, l: string) =>
          pieces.push({ n, x, y: h * fy, w: bw, flip, fx: F.shade, cls: 'hd-bob', d, l, o: '50% 50%' });
        bat('hwBat', w - gutter * 0.9, 0.16, 92, false, '3.4s', '-1s'); bat('hwBatS', w - gutter * 0.24, 0.5, 56, false, '2.8s', '-2s');
        bat('hwBatS', gutter * 0.14, 0.52, 58, true, '3s', '-0.4s'); bat('hwBat', gutter * 0.72, 0.15, 80, true, '3.8s', '-2.6s');
      }
    } else if (variant === 'thanksgiving') {
      // ── Thanksgiving, top: maple garlands from edge to edge, the bow in the middle ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 10, 128), gw = (gh * SZ.tgGarland[0]) / SZ.tgGarland[1];
        const gx = (w - gw) / 2;
        const sw0 = Math.min(96, room * 0.8) * 3.1;
        const fill = (from: number, to: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sw0 * 0.86)));
          const sw = span / (n * 0.86 + 0.14);
          for (let i = 0; i < n; i++) pieces.push({ n: 'tgGarland', x: from + i * sw * 0.86, y: -6 + r() * 5, w: sw, flip: i % 2 === 1, fx: F.obj });
        };
        fill(-14, gx + 30);
        fill(gx + gw - 30, w + 14);
        pieces.push({ n: 'tgGarland', x: gx, y: -gh * 0.06, w: gw, fx: F.obj });
      }
    } else if (variant === 'cny') {
      // ── Chinese New Year, top: the plum-blossom border with its lanterns, laid end to end ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 32, 124), n = Math.max(1, Math.round(w / ((gh * SZ.cnTop[0]) / SZ.cnTop[1])));
        const sw = (w + 8) / n;
        for (let i = 0; i < n; i++) pieces.push({ n: 'cnTop', x: -4 + i * sw, y: -2, w: sw, fx: F.obj }); // never mirrored: it carries writing
      }
      // in the gutters: paper lanterns swaying, a good-luck knot and scroll, the dragon riding its cloud
      if (gutter > 170 && h > 600) {
        const kh = Math.min(220, h * 0.27, gutter * 0.6), y0 = Math.max(30, Math.min(room, 92) * 0.7);
        const hang = (n: Name, cx: number, hgt: number, y: number, d: string, l: string) => {
          const ww = (hgt * SZ[n][0]) / SZ[n][1];
          pieces.push({ n, x: cx - ww / 2, y, w: ww, fx: F.light, cls: 'hd-sway-sm', d, l, o: '50% 0%' });
        };
        hang('cnLantern', gutter * 0.34, kh, y0 + 22, '5.4s', '-1s');
        hang('cnLanternFu', gutter * 0.74, kh * 0.66, y0 + 6, '4.6s', '-3s');
        hang('cnScroll', gutter * 0.6, kh * 0.62, h * 0.42, '6.4s', '-2s');
        hang('cnLanternHex', w - gutter * 0.16, kh * 0.74, y0 + 4, '5s', '-0.6s');
        hang('cnKnot', w - gutter * 0.84, kh * 0.6, y0 + 8, '4.4s', '-2.2s');
        const dw = Math.min(gutter * 0.74, 250);
        pieces.push({ n: 'cnDragon', x: w - gutter * 0.52 - dw / 2, y: h * 0.27, w: dw, fx: F.obj, cls: 'hd-bob', d: '6.5s', l: '-2s', o: '50% 50%' });
      }
    } else {
      // ── Valentine's Day, top: swags of roses from edge to edge, a bigger one in the middle ──
      if (w >= 900 && room >= 60) {
        const gh = Math.min(room + 12, 128), gw = (gh * SZ.vdGarland[0]) / SZ.vdGarland[1];
        const gx = (w - gw) / 2;
        const sw0 = Math.min(92, room * 0.78) * 3.1;
        const fill = (from: number, to: number) => {
          const span = to - from;
          if (span < 120) return;
          const n = Math.max(1, Math.round(span / (sw0 * 0.9)));
          const sw = span / (n * 0.9 + 0.1);
          for (let i = 0; i < n; i++) pieces.push({ n: 'vdGarland', x: from + i * sw * 0.9, y: -6 + r() * 4, w: sw, flip: i % 2 === 1, fx: F.obj });
        };
        fill(-14, gx + 26);
        fill(gx + gw - 26, w + 14);
        pieces.push({ n: 'vdGarland', x: gx, y: -gh * 0.04, w: gw, fx: F.obj });
      }
      // in the gutters: hearts on ribbons, drifting a little
      if (gutter > 170 && h > 600) {
        const hw = Math.min(gutter * 0.62, 210);
        pieces.push({ n: 'vdHearts', x: gutter * 0.46 - hw / 2, y: h * 0.25, w: hw, fx: F.obj, cls: 'hd-bob', d: '6s', l: '-1s', o: '50% 50%' },
          { n: 'vdHearts', x: w - gutter * 0.46 - hw / 2, y: h * 0.21, w: hw * 0.86, flip: true, fx: F.obj, cls: 'hd-bob', d: '6.8s', l: '-3.4s', o: '50% 50%' });
      }
    }

    // ── Bottom: a bank of snow mounds, deep in the corners ──
    const H = (x: number) => 40 + 58 * Math.exp(-((x / 190) ** 2)) + 50 * Math.exp(-(((w - x) / 190) ** 2));
    const ground = (x: number) => (snowy ? h - H(x) * 0.55 : h - 30);
    // Two rows, so it reads as one bank and not a row of clouds: big mounds
    // behind, sunk low so their round bottoms never show, smaller ones in front
    // at uneven spacing and sizes.
    const bank: Piece[] = [];
    if (snowy) for (const [k, sink, stepK] of [[1.45, 0.62, 0.5], [1, 0.74, 0.38]] as const) {
      for (let x = -90 - r() * 60; x < w + 90;) {
        const mh = H(x) * k * (0.75 + r() * 0.5), mw = (mh * SZ.mound[0]) / SZ.mound[1];
        bank.push({ n: 'mound', x: x - mw * 0.25, y: h - mh * sink, w: mw, flip: r() > 0.5, fx: F.snow });
        x += mw * (stepK + r() * 0.3);
      }
    }
    // Thanksgiving's ground is leaf litter: maple leaves lying along the bottom edge, thicker in the corners
    if (variant === 'thanksgiving') {
      const leaves: Name[] = ['tgLeafA', 'tgLeafB', 'tgLeafC', 'tgLeafD', 'tgLeafE'];
      for (let x = -10; x < w;) {
        const edge = Math.min(x, w - x) < gutter, sz = (edge ? 30 : 20) + r() * (edge ? 26 : 14);
        bank.push({ n: leaves[Math.floor(r() * 5)], x, y: h - sz * (0.55 + r() * 0.5), w: sz, flip: r() > 0.5, fx: F.obj });
        x += sz * (edge ? 0.5 + r() * 0.5 : 1.2 + r() * 1.6);
      }
    }
    // Valentine's: rose petals lying along the bottom edge, thicker in the corners
    if (variant === 'valentine') {
      const petals: Name[] = ['vdPetalA', 'vdPetalB', 'vdPetalC', 'vdPetalD', 'vdPetalE'];
      for (let x = -6; x < w;) {
        const edge = Math.min(x, w - x) < gutter, sz = (edge ? 22 : 16) + r() * (edge ? 20 : 12);
        bank.push({ n: petals[Math.floor(r() * 5)], x, y: h - sz * (0.5 + r() * 0.5), w: sz, flip: r() > 0.5, fx: F.obj });
        x += sz * (edge ? 0.7 + r() * 0.8 : 1.6 + r() * 2.2);
      }
    }
    // Halloween's ground is fog: long wisps laid over each other along the bottom
    if (variant === 'halloween') for (let x = -160 - r() * 120; x < w + 100;) {
      const fw = 560 + r() * 260;
      bank.push({ n: 'hwFog', x, y: h - hOf('hwFog', fw) * (0.78 + r() * 0.2), w: fw, flip: r() > 0.5, fx: F.rim });
      x += fw * (0.5 + r() * 0.2);
    }
    const glints: Piece[] = Array.from({ length: variant === 'holi' || variant === 'vampire' || variant === 'thanksgiving' || variant === 'cny' || variant === 'valentine' ? 0 : Math.round(w / 230) }, () => {
      // fireflies in the gutters
      if (variant === 'halloween') {
        const x = r() * Math.max(60, gutter - 30) + (r() > 0.5 ? w - gutter + 15 : 15);
        return { n: 'hwFly' as Name, x, y: h * 0.3 + r() * (h * 0.7 - 90), w: 7 + r() * 7, cls: 'hd-glint', d: `${3 + r() * 4}s`, l: `-${r() * 9}s`, o: '50% 50%' };
      }
      // Diwali has no snow to glint on: the sparkles hang in the air above the lamps
      if (variant === 'diwali') {
        const x = r() * Math.max(60, gutter - 30) + (r() > 0.5 ? w - gutter + 15 : 15);
        return { n: 'sparkle' as Name, x, y: h - 70 - r() * 230, w: 12 + r() * 12, cls: 'hd-glint', d: `${3.5 + r() * 5}s`, l: `-${r() * 9}s`, o: '50% 50%' };
      }
      const x = r() * w;
      return { n: 'sparkle' as Name, x, y: ground(x) + 6 + r() * 14, w: 14 + r() * 10, cls: 'hd-glint', d: `${4 + r() * 5}s`, l: `-${r() * 9}s`, o: '50% 50%' };
    });

    // ── Standing in the snow: the tree on the left, the snowman's corner on the right ──
    const stand = (n: Name, cx: number, hgt: number, sink: number): Piece => {
      const ww = (hgt * SZ[n][0]) / SZ[n][1];
      return { n, x: cx - ww / 2, y: ground(cx) + sink - hgt, w: ww, fx: F.obj };
    };
    if (gutter > 140 && variant === 'newyear') {
      const k = Math.min(1.15, gutter / 320);
      const lx = gutter / 2, rx = w - gutter / 2;
      // left: the midnight clock with gifts and a party hat
      // small things stand a little proud of the snow, or the bank swallows them
      front.push(stand('nyClock', lx - 22 * k, 150 * k, 8 * k), stand('nyHat', lx + 104 * k, 64 * k, -10 * k), stand('nyGifts', lx + 26 * k, 74 * k, -14 * k));
      // right: the snowman in his top hat, champagne on ice, party poppers
      if (h > 520) front.push(stand('nyBucket', rx - 92 * k, 100 * k, 10 * k), stand('nySnowman', rx + 10 * k, 160 * k, 12 * k), stand('nyPoppers', rx + 104 * k, 66 * k, -8 * k));
    }
    if (gutter > 140 && variant === 'diwali') {
      const k = Math.min(1.15, gutter / 320);
      const lx = gutter / 2, rx = w - gutter / 2;
      // a flower rangoli on the floor either side, the lamps and offerings standing on it
      const rw = Math.min(gutter * 0.9, 320 * k), rh = hOf('dwRangoli', rw);
      front.push({ n: 'dwRangoli', x: lx - rw / 2, y: h - rh * 0.62, w: rw, fx: F.obj }, { n: 'dwRangoli', x: rx - rw / 2, y: h - rh * 0.62, w: rw, flip: true, fx: F.obj });
      // left: the tall brass lamp, the kalash, a row of diyas in front
      front.push(stand('dwLamp', lx - 96 * k, 200 * k, -2 * k), stand('dwKalash', lx + 78 * k, 118 * k, -2 * k), stand('dwDiyas', lx - 6 * k, 60 * k, 20 * k));
      // right: the lotus bowl, a plate of sweets, more diyas
      if (h > 520) front.push(stand('dwLotus', rx - 74 * k, 92 * k, -6 * k), stand('dwSweets', rx + 92 * k, 80 * k, -4 * k), stand('dwDiyasB', rx + 4 * k, 50 * k, 20 * k));
    }
    if (gutter > 140 && variant === 'holi') {
      const k = Math.min(1.15, gutter / 320);
      const lx = gutter / 2, rx = w - gutter / 2;
      // spilled colour on the floor under each group
      const fw = Math.min(gutter * 0.95, 330 * k), fh = hOf('hlSwoosh', fw);
      front.push({ n: 'hlSwoosh', x: lx - fw / 2, y: h - fh * 0.62, w: fw, fx: F.obj }, { n: 'hlSwoosh', x: rx - fw / 2, y: h - fh * 0.62, w: fw, flip: true, fx: F.obj });
      // left: the painted pot, a water gun leaning on it, bowls of gulal, a hibiscus
      front.push(stand('hlPot', lx - 70 * k, 150 * k, -4 * k), stand('hlPichkari', lx + 62 * k, 118 * k, -34 * k), stand('hlBowls', lx + 44 * k, 78 * k, 14 * k), stand('hlHibiscus', lx - 118 * k, 50 * k, 16 * k));
      // right: the dhol, a bucket of colour, sweets and piles of powder
      if (h > 520) front.push(stand('hlBucket', rx + 92 * k, 150 * k, -4 * k), stand('hlDhol', rx - 50 * k, 132 * k, 0), stand('hlGujiya', rx + 20 * k, 62 * k, 20 * k), stand('hlPiles', rx - 112 * k, 46 * k, 18 * k), stand('hlLaddoo', rx + 124 * k, 50 * k, 20 * k));
    }
    if (variant === 'halloween') {
      const tag = (p: Piece): Piece => ({ ...p, fx: F.rim });
      // a little graveyard on the horizon under the card
      if (top > 80 && w >= 900) front.push(tag(stand('hwFence', w / 2 - 150, 50, -2)), tag(stand('hwTomb', w / 2 - 6, 48, -4)), tag(stand('hwRip', w / 2 + 140, 70, 0)));
      if (gutter > 140) {
        const k = Math.min(1.15, gutter / 320);
        const lx = gutter / 2, rx = w - gutter / 2;
        const fw = Math.min(gutter * 0.98, 350 * k), fh = hOf('hwGround', fw);
        front.push(tag({ n: 'hwGround', x: lx - fw / 2, y: h - fh * 0.8, w: fw }), tag({ n: 'hwGround', x: rx - fw / 2, y: h - fh * 0.8, w: fw, flip: true }));
        // left: the caped cat, the big jack-o'-lantern, a lantern and a skull
        front.push(tag(stand('hwCat', lx - 106 * k, 168 * k, 6 * k)), tag(stand('hwLantern', lx + 142 * k, 100 * k, 4 * k)), tag(stand('hwPumpkin', lx + 30 * k, 134 * k, 10 * k)), tag(stand('hwSkull', lx + 112 * k, 40 * k, 16 * k)));
        // right: the haunted house behind, the bubbling cauldron and a basket of sweets in front
        if (h > 520) front.push(tag(stand('hwHouse', rx + 6 * k, 214 * k, 8 * k)), tag(stand('hwCauldron', rx - 98 * k, 118 * k, 16 * k)), tag(stand('hwBasket', rx + 104 * k, 106 * k, 16 * k)));
      }
    }
    if (gutter > 140 && variant === 'vampire') {
      const k = Math.min(1.15, gutter / 320);
      const lx = gutter / 2, rx = w - gutter / 2;
      const tag = (p: Piece, flip = false): Piece => ({ ...p, flip, fx: blood });
      // left: the coffin with its velvet, a candelabra, roses on the floor
      front.push(tag(stand('vpCoffin', lx - 66 * k, 206 * k, 6 * k)), tag(stand('vpCandles', lx + 92 * k, 156 * k, 6 * k)), tag(stand('vpRoses', lx + 4 * k, 84 * k, 24 * k)));
      // right: the castle on its rock, a goblet, the old book, more roses
      if (h > 520) front.push(tag(stand('vpCastle', rx + 4 * k, 216 * k, 8 * k)), tag(stand('vpGoblet', rx - 128 * k, 120 * k, 8 * k)), tag(stand('vpBook', rx + 124 * k, 78 * k, 12 * k)), tag(stand('vpRoses', rx - 8 * k, 78 * k, 26 * k), true));
    }
    if (variant === 'thanksgiving') {
      // the dinner on the sill under the card: the turkey and the pie
      if (top > 80 && w >= 900) front.push(stand('tgTurkey', w / 2 - 96, 74, 6), stand('tgPie', w / 2 + 104, 62, 8));
      if (gutter > 140) {
        const k = Math.min(1.15, gutter / 320);
        const lx = gutter / 2, rx = w - gutter / 2;
        // left: the candle lantern and the cornucopia spilling out
        front.push(stand('tgLantern', lx - 112 * k, 196 * k, 4 * k), stand('tgHorn', lx + 42 * k, 150 * k, 10 * k));
        // right: a sheaf of wheat behind the pumpkins
        if (h > 520) front.push(stand('tgWheat', rx + 104 * k, 206 * k, 4 * k), stand('tgPumpkins', rx - 44 * k, 142 * k, 10 * k));
      }
    }
    if (gutter > 140 && variant === 'cny') {
      const k = Math.min(1.15, gutter / 320);
      const lx = gutter / 2, rx = w - gutter / 2;
      // left: the lion dancer, the drum, red envelopes and gold
      front.push(stand('cnBranch', lx - 30 * k, 110 * k, -52 * k), stand('cnDrum', lx + 98 * k, 124 * k, 4 * k), stand('cnLion', lx - 62 * k, 156 * k, 6 * k), stand('cnEnvelopes', lx + 34 * k, 62 * k, 14 * k));
      // right: the gate, a fan, a pile of ingots
      if (h > 520) front.push(stand('cnGate', rx + 22 * k, 186 * k, 6 * k), stand('cnFan', rx - 112 * k, 96 * k, 8 * k), stand('cnIngots', rx + 110 * k, 62 * k, 14 * k));
    }
    if (variant === 'valentine') {
      // love letters on the sill under the card
      if (top > 80 && w >= 900) front.push(stand('vdLetters', w / 2, 72, 6));
      if (gutter > 140) {
        const k = Math.min(1.15, gutter / 320);
        const lx = gutter / 2, rx = w - gutter / 2;
        // left: the bear with its heart, a heart-shaped box
        front.push(stand('vdHeartBox', lx + 86 * k, 112 * k, 8 * k), stand('vdBear', lx - 64 * k, 186 * k, 6 * k));
        // right: the bouquet, a box of chocolates
        if (h > 520) front.push(stand('vdBouquet', rx + 52 * k, 204 * k, 6 * k), stand('vdChocs', rx - 92 * k, 110 * k, 10 * k));
      }
    }
    if (gutter > 140 && variant === 'christmas') {
      const th = Math.min(340, h * 0.42, (gutter - 24) / 0.76);
      if (th >= 170) {
        front.push(stand('tree', gutter / 2, th, th * 0.06));
        // Santa waving, in front of the tree's right side
        const sh = Math.min(156, th * 0.5), sx = Math.min(gutter / 2 + th * 0.31, gutter - 10 - (sh * SZ.santa[0]) / SZ.santa[1] / 2);
        front.push(stand('santa', sx, sh, -sh * 0.14)); // lifted: the corner snow is deep and would bury him to the belt
      }
      if (h > 520) {
        const k = Math.min(1.1, gutter / 330), cx = w - gutter / 2;
        front.push(
          stand('slamp', cx - 82 * k, 150 * k, 10 * k),
          stand('snowman', cx + 14 * k, 150 * k, 12 * k),
          stand('sgiftRed', cx - 112 * k, 58 * k, 9 * k),
          stand('sgiftGreen', cx - 38 * k, 54 * k, 10 * k),
          stand('sgiftWhiteS', cx + 96 * k, 42 * k, 8 * k),
        );
      }
    }
    return { pieces, front, bank, glints };
  }, [w, h, top, corner, gutter, variant, F.light, F.snow, F.obj, F.rim, F.shade, isDark]);

  // what gives off light: a warm pool behind each, on Dusk only
  const lamps = scene?.front.filter((p) => p.n === 'slamp' || p.n === 'dwLamp' || p.n === 'dwDiyas' || p.n === 'dwDiyasB' || p.n === 'dwLotus' || p.n === 'hwPumpkin' || p.n === 'hwLantern' || p.n === 'hwBasket' || p.n === 'vpCandles' || p.n === 'tgLantern') ?? [];
  return (
    <div ref={box} className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
      <style>{CSS}</style>
      {w > 0 && <Snowfall w={w} h={h} dark={isDark} kind={variant} />}
      {scene && (
        // Two layers, each its own compositor layer: the big static scene is
        // painted once; only the few moving stickers repaint. With one SVG,
        // every twinkle (and every snowfall frame underneath) repainted ~60
        // filtered images: 36% of the main thread, measured.
        <>
        <svg width={w} height={h} className="absolute inset-0" style={{ willChange: 'transform' }}>
          <defs>
            <radialGradient id="hd-warm"><stop offset="0" stopColor="rgba(255,184,84,.3)" /><stop offset="1" stopColor="rgba(255,184,84,0)" /></radialGradient>
          </defs>
          {scene.pieces.filter((p) => !p.cls).map((p, i) => <Sticker key={`p${i}`} p={p} />)}
          {isDark && lamps.map((p, i) => <circle key={`g${i}`} cx={p.x + p.w / 2} cy={p.y + hOf(p.n, p.w) * 0.2} r={Math.max(p.w * 0.62, hOf(p.n, p.w) * 0.6)} fill="url(#hd-warm)" />)}
          {scene.front.map((p, i) => <Sticker key={`f${i}`} p={p} />)}
          {/* the bank is drawn last, so feet and the tree's base sink into it */}
          {scene.bank.map((p, i) => <Sticker key={`b${i}`} p={p} />)}
        </svg>
        {/* The moving stickers are plain images on their own layers, so a
            twinkle or a sway is an opacity / transform the GPU does, with no
            repaint. Inside the SVG each frame re-ran every filter (~18% CPU). */}
        {[...scene.pieces.filter((p) => p.cls), ...scene.glints].map((p, i) => <MovingSticker key={`m${i}`} p={p} />)}
        </>
      )}
    </div>
  );
}

/**
 * Snowflake stickers falling across the screen, BEHIND the content (this layer
 * sits under the card), so they pass behind text and boxes, never over them.
 * Three depths, the near ones bigger and faster, each turning and drifting on
 * its own slow sine. Faint over the centre column. 24fps on a canvas (15 on
 * battery, with half the flakes), paused
 * while the window is hidden, and not at all with reduced motion.
 */
function Snowfall({ w, h, dark, kind }: { w: number; h: number; dark: boolean; kind: Variant }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, alive = true;
    // Soft flakes don't need high-DPI pixels; 1x is half the work on a 2x screen.
    const dpr = 1;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const load = (n: Name) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = holidayUrl(n); });
    let frame: (now: number) => void = () => {};
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && alive) raf = requestAnimationFrame(frame); };
    // On battery (not charging), half the flakes at 15fps.
    const battery = (navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean }> }).getBattery?.().then((b) => !b.charging).catch(() => false) ?? Promise.resolve(false);
    const extra: Name[] = kind === 'newyear' ? ['nyStar', 'nyFlakeGold', 'nyStreamGold', 'nyStreamBlue'] : kind === 'holi' ? ['hlSplat'] : kind === 'thanksgiving' ? ['tgLeafD', 'tgLeafE'] : kind === 'valentine' ? ['vdPetalB', 'vdPetalD'] : [];
    // Diwali: marigolds and white flowers drift down where snow would
    const base: Name[] = kind === 'diwali' ? ['dwFlower', 'dwMariY', 'dwMariO'] : kind === 'holi' ? ['hlPetalA', 'hlPetalB', 'hlPetalA'] : kind === 'halloween' ? ['hwLeafB', 'hwLeafA', 'hwLeafC'] : kind === 'vampire' ? ['vpPetal', 'vpPetal', 'vpPetal'] : kind === 'thanksgiving' ? ['tgLeafC', 'tgLeafB', 'tgLeafA'] : kind === 'cny' ? ['cnPetalA', 'cnPetalB', 'cnPetalA'] : kind === 'valentine' ? ['vdPetalE', 'vdPetalC', 'vdPetalA'] : ['flakeC', 'flakeB', 'flakeA'];
    Promise.all([load(base[0]), load(base[1]), load(base[2]), battery, ...extra.map(load)]).then(([s0, s1, s2, onBattery, ...gold]) => {
      if (!alive) return;
      const sprites = [s0, s1, s2];
      const golds = gold as HTMLImageElement[];
      const frameMs = onBattery ? 66 : 41;
      // [sprite, min size, max size, speed, opacity] per depth
      const depths = [[sprites[0], 6, 10, 16, 0.55], [sprites[1], 11, 15, 26, 0.75], [sprites[2], 17, 23, 40, 0.92]] as const;
      // a small box (the Settings preview) still gets a handful
      const count = Math.round(Math.max(h < 200 ? 20 : 0, Math.min(120, (w * h) / 15000)) * (onBattery ? 0.5 : 1) * (kind === 'diwali' ? 0.45 : kind === 'holi' ? 0.6 : kind === 'halloween' ? 0.35 : kind === 'vampire' || kind === 'thanksgiving' || kind === 'cny' || kind === 'valentine' ? 0.4 : 1));
      type Fl = { x: number; y: number; d: number; s: number; vy: number; amp: number; f: number; ph: number; rot: number; vr: number; g?: HTMLImageElement };
      const make = (y: number): Fl => {
        const d = Math.random() < 0.55 ? 0 : Math.random() < 0.7 ? 1 : 2;
        const [, s0, s1, v] = depths[d];
        // New Year: about one in five is a gold star or a ribbon streamer, turning faster
        const g = golds.length && Math.random() < 0.2 ? golds[Math.floor(Math.random() * golds.length)] : undefined;
        return { x: Math.random() * w, y, d, s: g ? 10 + Math.random() * 8 : (s0 + Math.random() * (s1 - s0)) * (kind === 'diwali' ? 1.25 : kind === 'halloween' || kind === 'vampire' || kind === 'thanksgiving' || kind === 'cny' || kind === 'valentine' ? 1.4 : 1), vy: v * (0.8 + Math.random() * 0.4), amp: 8 + Math.random() * 22,
          f: 0.25 + Math.random() * 0.5, ph: Math.random() * 6.3, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * (g ? 2.4 : 0.7), g };
      };
      const flakes = Array.from({ length: count }, () => make(Math.random() * h));
      let last = performance.now(), acc = 0;
      frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        acc += now - last; last = now;
        if (acc < frameMs) return;
        const dt = Math.min(0.1, acc / 1000); acc = 0;
        ctx.clearRect(0, 0, w, h);
        const t = now / 1000;
        for (const p of flakes) {
          p.y += p.vy * dt; p.rot += p.vr * dt;
          if (p.y > h + 20) Object.assign(p, make(-20));
          const x = p.x + Math.sin(t * p.f + p.ph) * p.amp;
          const centre = w > 1000 && Math.abs(x - w / 2) < 430;
          ctx.globalAlpha = depths[p.d][4] * (centre ? (p.d === 2 ? 0.25 : 0.55) : 1) * (dark ? 1 : 0.85);
          ctx.save(); ctx.translate(x, p.y); ctx.rotate(p.rot); const im = p.g ?? depths[p.d][0], ih = (p.s * im.naturalHeight) / im.naturalWidth; ctx.drawImage(im, -p.s / 2, -ih / 2, p.s, ih); ctx.restore();
        }
        ctx.globalAlpha = 1;
      };
      raf = requestAnimationFrame(frame);
    });
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
  }, [w, h, dark, kind]);
  return <canvas ref={ref} className="absolute inset-0" style={{ width: w, height: h, willChange: 'transform' }} />;
}

/** A few small stickers per theme, for a row in a thin space. */
export const ROW: Record<Variant, Name[]> = {
  christmas: ['santa', 'sgiftRed', 'bauble', 'holly', 'cone', 'sgiftGreen', 'bow'],
  newyear: ['nyStar', 'nyHat', 'nyGifts', 'nyPoppers', 'nyFlakeGold'],
  diwali: ['dwDiyas', 'dwMariO', 'dwDiyasB', 'dwMariY'],
  holi: ['hlBowls', 'hlSplat', 'hlPiles', 'hlHand', 'hlHibiscus'],
  halloween: ['hwPumpkin', 'hwBatS', 'hwSkull', 'hwLeafA', 'hwTomb'],
  vampire: ['vpRoses', 'vpGoblet', 'hwBatS', 'vpBook', 'vpPetal'],
  thanksgiving: ['tgPumpkins', 'tgLeafA', 'tgPie', 'tgLeafD', 'tgTurkey'],
  cny: ['cnIngots', 'cnEnvelopes', 'cnFan', 'cnDrum'],
  valentine: ['vdHeartBox', 'vdPetalA', 'vdLetters', 'vdPetalB', 'vdChocs'],
};

/**
 * The same stickers for a thin space: a spaced row of small ones standing on
 * the bottom edge, between `from` and `to` (fractions of the width, so text at
 * either end stays clear). The status bar gets the row alone, still, costing
 * nothing; the Settings preview adds the falling pieces.
 */
export function HolidayStrip({ variant, from, to, fall }: { variant: Variant; from: number; to: number; fall?: boolean }) {
  const { isDark } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = size;
  const bar = h < 40;
  const ih = h * (bar ? 0.76 : 0.72), step = bar ? Math.max(96, ih * 5) : ih * 1.7;
  const n = Math.max(0, Math.floor((w * (to - from)) / step));
  const row = ROW[variant];
  // near-black stickers need lifting on Dusk
  const lift = isDark && (variant === 'halloween' || variant === 'vampire') ? 'brightness(1.5)' : undefined;
  return (
    <div ref={box} className="absolute inset-0 pointer-events-none overflow-hidden" style={{ zIndex: bar ? -1 : undefined }} aria-hidden>
      {fall && w > 0 && <Snowfall w={w} h={h} dark={isDark} kind={variant} />}
      {Array.from({ length: n }, (_, i) => {
        const name = row[i % row.length], iw = (ih * SZ[name][0]) / SZ[name][1];
        return <img key={i} src={holidayUrl(name)} alt="" draggable={false}
          style={{ position: 'absolute', left: w * from + (i + 0.5) * step - iw / 2, bottom: bar ? 2 : 3, width: iw, height: ih, filter: lift }} />;
      })}
    </div>
  );
}

/**
 * Snow settling on top of the welcome screen's boxes and logo ([data-snow]):
 * snow-strip stickers laid along each top edge, varied in length and size,
 * mirrored at random, some boxes left bare, building up over the first minute.
 * Above the content, but only over the top edge (padding), so no text is covered.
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
        // the logo is a glyph with air around it: settle on the letter, not the image box
        return logo
          ? { x: b.left - o.left + b.width * 0.2, y: b.top - o.top + b.height * 0.3, w: b.width * 0.6, logo }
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
      if (!b.logo && r() < 0.22) return [];
      const from = b.logo ? 0 : r() < 0.5 ? 0 : r() * 0.3, to = b.logo ? 1 : r() < 0.5 ? 1 : 1 - r() * 0.3;
      const x0 = b.x + 2 + (b.w - 4) * from, span = (b.w - 4) * (to - from);
      const ph = b.logo ? 13 : Math.min(21, Math.max(13, b.w / 24)) * (0.8 + r() * 0.35);
      const pw = (ph * SZ.strip[0]) / SZ.strip[1];
      // Uneven on purpose: pieces of different sizes at irregular spacing,
      // mirrored at random, so no two edges repeat the same rhythm.
      const pieces: Piece[] = [];
      if (span <= pw) pieces.push({ n: 'strip', x: x0, y: b.y + 4 - hOf('strip', span), w: span, flip: r() > 0.5 });
      else for (let x = x0; x < x0 + span - pw * 0.35;) {
        const ww = Math.min(pw * (0.7 + r() * 0.6), x0 + span - x);
        if (ww < pw * 0.4) break;
        pieces.push({ n: 'strip', x, y: b.y + 4 - hOf('strip', ww) + (r() - 0.5) * 3, w: ww, flip: r() > 0.5 });
        x += ww * (0.55 + r() * 0.3);
      }
      return [{ pieces, d: `${35 + r() * 30}s`, l: `${r() * 6}s` }];
    });
  }, [rects]);
  const snowFx = fx(isDark).snow;
  return (
    <div ref={box} className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }} aria-hidden>
      <style>{CSS}</style>
      <svg className="absolute inset-0 w-full h-full overflow-visible" style={{ willChange: 'transform' }}>
        {ledges.map((l, i) => (
          <g key={i} className="hd-settle" style={{ ['--d' as string]: l.d, ['--l' as string]: l.l, filter: snowFx }}>
            {l.pieces.map((p, k) => <Sticker key={k} p={p} />)}
          </g>
        ))}
      </svg>
    </div>
  );
}
