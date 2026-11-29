/* 별빛 웨딩 스크린 렌더러
 * 1920x1080 캔버스에 밤하늘 + 반짝이는 별 + 신랑신부 이름을 그린다.
 * 모든 움직임은 LOOP 초 주기로 정확히 반복되므로, 한 구간을 인코딩해 이어 붙여도 이음매가 보이지 않는다.
 */
(function (global) {
  'use strict';

  const W = 1920;
  const H = 1080;
  const FPS = 30;
  const LOOP = 30; // 초. 모든 반짝임 주기는 이 값의 약수.
  const TAU = Math.PI * 2;

  const BACKGROUNDS = {
    plain:  { label: '블랙 (단색)',    flat: '#000000' },
    navy:   { label: '미드나잇 네이비', center: '#141a36', mid: '#0a0d1f', edge: '#020309', haze: ['#5b4b9a', '#2c4a8a', '#7a4a8f'] },
    black:  { label: '딥 블랙',       center: '#0d0d14', mid: '#06060b', edge: '#000000', haze: ['#3a3a5a', '#2a2f48', '#47374f'] },
    purple: { label: '바이올렛 나이트', center: '#24163d', mid: '#120b24', edge: '#05030b', haze: ['#8a4fa8', '#5a3f9e', '#b0569a'] },
    blue:   { label: '블루 아워',     center: '#0f2547', mid: '#081429', edge: '#01050d', haze: ['#3f6fb0', '#2b4f8f', '#5c5fb0'] },
  };

  const DENSITY = { low: 260, mid: 460, high: 720 };
  const DENSITY_FLAT = { low: 120, mid: 200, high: 320 };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgba(hex, a) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }

  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // 부드러운 원형 빛 점
  function makeGlowSprite(tint) {
    const s = 64, c = makeCanvas(s, s), g = c.getContext('2d');
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.12, rgba(tint, 0.9));
    grd.addColorStop(0.35, rgba(tint, 0.25));
    grd.addColorStop(1, rgba(tint, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    return c;
  }

  // 십자 모양으로 반짝이는 별
  function makeSparkleSprite(tint) {
    const s = 128, c = makeCanvas(s, s), g = c.getContext('2d');
    const m = s / 2;
    g.globalCompositeOperation = 'lighter';
    const core = g.createRadialGradient(m, m, 0, m, m, s * 0.22);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(0.25, rgba(tint, 0.8));
    core.addColorStop(1, rgba(tint, 0));
    g.fillStyle = core;
    g.fillRect(0, 0, s, s);
    const ray = (len, w) => {
      for (const rot of [0, Math.PI / 2]) {
        g.save();
        g.translate(m, m);
        g.rotate(rot);
        const lg = g.createLinearGradient(-len, 0, len, 0);
        lg.addColorStop(0, rgba(tint, 0));
        lg.addColorStop(0.5, 'rgba(255,255,255,0.95)');
        lg.addColorStop(1, rgba(tint, 0));
        g.fillStyle = lg;
        g.beginPath();
        g.moveTo(-len, 0);
        g.quadraticCurveTo(0, -w, len, 0);
        g.quadraticCurveTo(0, w, -len, 0);
        g.fill();
        g.restore();
      }
    };
    ray(m * 0.98, 3.2);
    return c;
  }

  // 번짐 없는 또렷한 점 (LED 스타일)
  function makeDotSprite(tint) {
    const s = 32, c = makeCanvas(s, s), g = c.getContext('2d');
    g.fillStyle = tint;
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 1, 0, TAU);
    g.fill();
    return c;
  }

  // 번짐 없는 작은 ✦ 모양 별
  function makeTwinkleSprite(tint) {
    const s = 64, c = makeCanvas(s, s), g = c.getContext('2d');
    const m = s / 2, r = s / 2 - 1, k = r * 0.16;
    g.fillStyle = tint;
    g.beginPath();
    g.moveTo(m, m - r);
    g.quadraticCurveTo(m + k, m - k, m + r, m);
    g.quadraticCurveTo(m + k, m + k, m, m + r);
    g.quadraticCurveTo(m - k, m + k, m - r, m);
    g.quadraticCurveTo(m - k, m - k, m, m - r);
    g.fill();
    return c;
  }

  class Scene {
    /**
     * @param {object} o 설정값
     *  groom, bride, topText, connector, dateText, extraText,
     *  scriptFont, nameFont, nameWeight, textColor, glowColor, glow (0~2),
     *  textScale, textY (0~1), background, density, sparkles(bool), shooting(bool), seed
     */
    constructor(o) {
      this.o = o;
      this.bg = BACKGROUNDS[o.background] || BACKGROUNDS.plain;
      this.flat = o.starStyle !== 'glow';
      this._buildBackground();
      this._buildText();
      this._buildStars();
    }

    _buildBackground() {
      const c = makeCanvas(W, H), g = c.getContext('2d');
      const bg = this.bg;
      if (bg.flat) {
        g.fillStyle = bg.flat;
        g.fillRect(0, 0, W, H);
        this.bgCanvas = c;
        return;
      }
      const grd = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.5, W * 0.72);
      grd.addColorStop(0, bg.center);
      grd.addColorStop(0.55, bg.mid);
      grd.addColorStop(1, bg.edge);
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);
      // 은은한 은하수 느낌의 안개
      const rnd = mulberry32((this.o.seed || 1) * 7919 + 13);
      for (let i = 0; i < 6; i++) {
        const x = W * (0.1 + 0.8 * rnd());
        const y = H * (0.1 + 0.8 * rnd());
        const r = 300 + 500 * rnd();
        const col = bg.haze[i % bg.haze.length];
        const hz = g.createRadialGradient(x, y, 0, x, y, r);
        hz.addColorStop(0, rgba(col, 0.07 + 0.05 * rnd()));
        hz.addColorStop(1, rgba(col, 0));
        g.fillStyle = hz;
        g.fillRect(0, 0, W, H);
      }
      // 가장자리 비네팅
      const vg = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);
      this.bgCanvas = c;
    }

    _font(size, family, weight) {
      return `${weight || 400} ${Math.round(size)}px "${family}"`;
    }

    _glowText(g, text, x, y, font, align) {
      const o = this.o;
      const strength = o.glow == null ? 1 : o.glow;
      g.font = font;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      g.fillStyle = o.textColor;
      if (strength > 0) {
        g.shadowColor = rgba(o.glowColor, Math.min(1, 0.9 * strength));
        g.shadowBlur = 34 * strength;
        g.fillText(text, x, y);
        g.shadowBlur = 10 * strength;
        g.fillText(text, x, y);
      }
      g.shadowBlur = 0;
      g.shadowColor = 'transparent';
      g.fillText(text, x, y);
    }

    _buildText() {
      const o = this.o;
      const c = makeCanvas(W, H), g = c.getContext('2d');
      const s = o.textScale || 1;
      const cx = W / 2;
      const nameWeight = o.nameWeight || 500;

      const lines = [];
      if (o.topText) lines.push({ kind: 'top', h: 0 });
      const ts = o.topScale || 1;
      lines.push({ kind: 'names', h: (o.topText ? 150 * (0.35 + 0.65 * ts) : 0) * s });
      if (o.dateText) lines.push({ kind: 'date', h: 108 * s });
      if (o.extraText) lines.push({ kind: 'extra', h: (o.dateText ? 80 : 90) * s });

      // 기준선 위치 계산 (블록 전체를 textY에 맞춰 세로 정렬)
      let y = 0;
      const baselines = [];
      lines.forEach((ln, i) => {
        if (i > 0) y += ln.h;
        baselines.push(y);
      });
      const blockTop = (o.topText ? -95 : -75) * s;
      const blockBottom = y + 22 * s;
      const center = H * (o.textY == null ? 0.45 : o.textY);
      const offset = center - (blockTop + blockBottom) / 2;

      let minY = Infinity, maxY = -Infinity;
      lines.forEach((ln, i) => {
        const by = baselines[i] + offset;
        minY = Math.min(minY, by - 110 * s);
        maxY = Math.max(maxY, by + 30 * s);
        if (ln.kind === 'top') {
          this._glowText(g, o.topText, cx, by, this._font(118 * s * (o.topScale || 1), o.scriptFont, 400), 'center');
        } else if (ln.kind === 'names') {
          let nameSize = 100 * s;
          let connSize = 58 * s;
          const conn = o.connector || '';
          const ls = o.letterSpacing == null ? 0.08 : o.letterSpacing; // em 단위 자간
          const setLS = () => { g.letterSpacing = `${(ls * nameSize).toFixed(1)}px`; };
          const measure = () => {
            setLS();
            g.font = this._font(nameSize, o.nameFont, nameWeight);
            const gw = g.measureText(o.groom).width;
            const bw = g.measureText(o.bride).width;
            g.letterSpacing = '0px';
            g.font = this._font(connSize, o.scriptFont, 400);
            const cw = conn ? g.measureText(conn).width : 0;
            const gap = conn ? nameSize * 1.1 : nameSize * 0.7;
            // 'and' 를 화면 가운데 두고 두 이름을 양옆으로 벌린다 (원본 배치)
            return { gw, bw, cw, gap, total: 2 * Math.max(gw, bw) + cw + gap * 2 };
          };
          let m = measure();
          const maxW = W * 0.92;
          if (m.total > maxW) {
            const k = maxW / m.total;
            nameSize *= k; connSize *= k;
            m = measure();
          }
          const half = m.cw / 2 + m.gap;
          const trail = ls * nameSize; // 마지막 글자 뒤에 붙는 자간 보정
          setLS();
          this._glowText(g, o.groom, cx - half + trail, by, this._font(nameSize, o.nameFont, nameWeight), 'right');
          this._glowText(g, o.bride, cx + half, by, this._font(nameSize, o.nameFont, nameWeight), 'left');
          g.letterSpacing = '0px';
          if (conn) {
            this._glowText(g, conn, cx, by + nameSize * 0.2, this._font(connSize, o.scriptFont, 400), 'center');
          }
        } else if (ln.kind === 'date') {
          const dls = 2 * s + (o.letterSpacing == null ? 0.08 : o.letterSpacing) * 62 * s;
          g.letterSpacing = `${dls.toFixed(1)}px`;
          this._glowText(g, o.dateText, cx + dls / 2, by, this._font(62 * s, o.dateFont || o.nameFont, o.dateWeight || nameWeight), 'center');
          g.letterSpacing = '0px';
        } else if (ln.kind === 'extra') {
          g.letterSpacing = `${Math.round(5 * s)}px`;
          g.globalAlpha = 0.85;
          this._glowText(g, o.extraText, cx, by, this._font(42 * s, o.dateFont || o.nameFont, o.dateWeight || nameWeight), 'center');
          g.globalAlpha = 1;
          g.letterSpacing = '0px';
        }
      });
      this.textCanvas = c;
      this.textBox = { x0: W * 0.1, x1: W * 0.9, y0: minY, y1: maxY };
    }

    // 글자 획 근처(pad px)에 별이 겹치는지 검사
    _onGlyph(x, y, pad) {
      if (!this._textAlpha) {
        this._textAlpha = this.textCanvas.getContext('2d').getImageData(0, 0, W, H).data;
      }
      const a = this._textAlpha;
      for (let dy = -pad; dy <= pad; dy += 3) {
        for (let dx = -pad; dx <= pad; dx += 3) {
          const px = Math.round(x + dx), py = Math.round(y + dy);
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          if (a[(py * W + px) * 4 + 3] > 10) return true;
        }
      }
      return false;
    }

    _inText(x, y, pad) {
      const b = this.textBox;
      return x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad;
    }

    _buildStars() {
      const o = this.o;
      const rnd = mulberry32((o.seed || 1) * 104729 + 7);
      const flat = this.flat;
      const mix = (a, b, k) => {
        const A = hexToRgb(a), B = hexToRgb(b);
        const h = (v) => Math.round(v).toString(16).padStart(2, '0');
        return '#' + h(A.r + (B.r - A.r) * k) + h(A.g + (B.g - A.g) * k) + h(A.b + (B.b - A.b) * k);
      };
      const tc = o.textColor || '#f3d5f5';
      const tints = flat
        ? [tc, tc, mix(tc, '#ffffff', 0.45), mix(tc, '#cdb8ff', 0.35)]
        : ['#ffffff', '#ffffff', '#f3e8ff', '#ffe9f4', '#e3ecff', o.glowColor || '#ffffff'];
      this.glowSprites = {};
      this.sparkleSprites = {};
      for (const t of [...tints, '#ffffff']) {
        if (!this.glowSprites[t]) {
          this.glowSprites[t] = flat ? makeDotSprite(t) : makeGlowSprite(t);
          this.sparkleSprites[t] = flat ? makeTwinkleSprite(t) : makeSparkleSprite(t);
        }
      }
      const pick = () => tints[Math.floor(rnd() * tints.length)];
      const harmonic = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1)); // LOOP 동안 몇 번 반짝일지 (정수)

      const n = (flat ? DENSITY_FLAT : DENSITY)[o.density] || (flat ? DENSITY_FLAT.mid : DENSITY.mid);
      this.dust = [];
      for (let i = 0; i < n; i++) {
        const x = rnd() * W, y = rnd() * H;
        if (this._inText(x, y, 0) && (rnd() < 0.6 || this._onGlyph(x, y, 12))) continue; // 글자 위에는 별을 줄인다
        const big = rnd() < 0.12;
        this.dust.push({
          x, y,
          size: flat ? (big ? 7 + rnd() * 2 : 4.5 + rnd() * 2) : (big ? 8 + rnd() * 7 : 4 + rnd() * 4.5),
          base: flat ? 0.85 + rnd() * 0.15 : 0.45 + rnd() * 0.55,
          amp: flat ? (rnd() < 0.15 ? 0.2 : 0.8 + rnd() * 0.2) : 0.45 + rnd() * 0.55,
          k: flat ? harmonic(2, 15) : harmonic(1, 12),
          ph: rnd() * TAU,
          tint: pick(),
        });
      }

      this.sparkles = [];
      if (o.sparkles !== false) {
        const m = Math.round(n / (flat ? 2.2 : 11));
        let tries = 0;
        while (this.sparkles.length < m && tries < m * 20) {
          tries++;
          const x = 40 + rnd() * (W - 80), y = 40 + rnd() * (H - 80);
          if (this._inText(x, y, flat ? 10 : 30) && (!flat || this._onGlyph(x, y, 24))) continue;
          this.sparkles.push({
            x, y,
            size: flat ? 14 + rnd() * 8 : 26 + rnd() * 34,
            k: flat ? harmonic(3, 10) : harmonic(1, 6),
            ph: rnd() * TAU,
            sharp: flat ? 1.6 + rnd() * 1.6 : 3 + rnd() * 4,
            tint: pick(),
          });
        }
      }

      this.shooting = [];
      if (o.shooting) {
        const count = 3;
        for (let i = 0; i < count; i++) {
          const dur = 1.1 + rnd() * 0.6;
          const slot = LOOP / count;
          const t0 = i * slot + 2 + rnd() * (slot - dur - 3);
          const fromLeft = rnd() < 0.5;
          const ang = (fromLeft ? 0.42 : Math.PI - 0.42) + (rnd() - 0.5) * 0.25;
          // 글자를 가로지르지 않도록 위쪽 하늘에서 출발
          const y = H * (0.04 + rnd() * 0.16);
          const x = fromLeft ? W * (0.05 + rnd() * 0.35) : W * (0.6 + rnd() * 0.35);
          this.shooting.push({ t0, dur, x, y, ang, len: 330 + rnd() * 180, dist: 520 + rnd() * 260 });
        }
      }
    }

    /**
     * @param {CanvasRenderingContext2D} g
     * @param {number} t   현재 시각(초). 0~LOOP 범위로 다뤄진다.
     * @param {boolean} intro 첫 구간에서 화면이 서서히 밝아지는 효과
     */
    draw(g, t, intro) {
      const lt = ((t % LOOP) + LOOP) % LOOP;
      const starFade = intro ? smoothstep(0, 2.2, t) : 1;
      const textFade = intro ? smoothstep(1.2, 4.2, t) : 1;

      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.drawImage(this.bgCanvas, 0, 0);

      g.globalCompositeOperation = this.flat ? 'source-over' : 'lighter';
      const pulse = this.flat ? 0.12 : 0.3;
      const w = TAU / LOOP;
      for (const s of this.dust) {
        const tw = 0.5 + 0.5 * Math.sin(w * s.k * lt + s.ph);
        const a = s.base * (1 - s.amp + s.amp * tw) * starFade;
        if (a < 0.02) continue;
        g.globalAlpha = a;
        const sz = s.size * (1 - pulse / 2 + pulse * tw);
        g.drawImage(this.glowSprites[s.tint], s.x - sz / 2, s.y - sz / 2, sz, sz);
      }
      for (const s of this.sparkles) {
        const v = 0.5 + 0.5 * Math.sin(w * s.k * lt + s.ph);
        const a = Math.pow(v, s.sharp) * starFade;
        if (a < 0.02) continue;
        g.globalAlpha = a;
        const sz = this.flat ? s.size * (0.45 + 0.75 * v) : s.size * (0.55 + 0.6 * v);
        g.drawImage(this.sparkleSprites[s.tint], s.x - sz / 2, s.y - sz / 2, sz, sz);
      }
      for (const m of this.shooting) {
        const p = (lt - m.t0) / m.dur;
        if (p < 0 || p > 1) continue;
        const env = Math.sin(Math.PI * p) * starFade;
        const hx = m.x + Math.cos(m.ang) * m.dist * p;
        const hy = m.y + Math.sin(m.ang) * m.dist * p;
        const tl = m.len * (0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, p * 1.4)));
        const tx = hx - Math.cos(m.ang) * tl;
        const ty = hy - Math.sin(m.ang) * tl;
        const lg = g.createLinearGradient(tx, ty, hx, hy);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, 'rgba(255,255,255,0.9)');
        g.globalAlpha = env;
        g.strokeStyle = lg;
        g.lineWidth = 2.4;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(hx, hy);
        g.stroke();
        g.drawImage(this.glowSprites['#ffffff'], hx - 14, hy - 14, 28, 28);
      }

      g.globalCompositeOperation = 'source-over';
      if (textFade > 0) {
        g.globalAlpha = textFade;
        g.drawImage(this.textCanvas, 0, 0);
      }
      g.globalAlpha = 1;
    }
  }

  // 캔버스에서 쓰기 전에 웹폰트를 확실히 내려받는다
  async function loadFonts(o) {
    const sample = `${o.topText || ''}${o.groom}${o.bride}${o.connector || ''}${o.dateText || ''}${o.extraText || ''}AaBb0123`;
    const reqs = [
      `400 100px "${o.scriptFont}"`,
      `${o.nameWeight || 500} 100px "${o.nameFont}"`,
      `${o.dateWeight || 500} 100px "${o.dateFont || o.nameFont}"`,
    ];
    await Promise.all(reqs.map((f) => document.fonts.load(f, sample).catch(() => null)));
    await document.fonts.ready;
  }

  global.StarScene = { Scene, loadFonts, W, H, FPS, LOOP, BACKGROUNDS, DENSITY };
})(window);
