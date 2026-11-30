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

  const DENSITY = { low: 220, mid: 380, high: 600 };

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

  class Scene {
    /**
     * @param {object} o 설정값
     *  groom, bride, topText, connector, dateText, extraText,
     *  scriptFont, nameFont, nameWeight, textColor, glowColor, glow (0~2),
     *  textScale, letterSpacing, textY (0~1), background, density, milkyway(bool), shooting(bool), seed
     */
    constructor(o) {
      this.o = o;
      this.bg = BACKGROUNDS[o.background] || BACKGROUNDS.plain;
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
      // 가우시안 난수 (은하수 띠 폭 분포용)
      const gauss = () => {
        let u = 0, v = 0;
        while (u === 0) u = rnd();
        while (v === 0) v = rnd();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
      };
      // 실제 별빛 색: 대부분 흰색, 일부 푸른빛/따뜻한빛
      const tints = ['#ffffff', '#ffffff', '#ffffff', '#eef3ff', '#dfe8ff', '#fff4e6', '#f6ecff'];
      this.glowSprites = {};
      for (const t of tints) {
        if (!this.glowSprites[t]) this.glowSprites[t] = makeGlowSprite(t);
      }
      const pick = () => tints[Math.floor(rnd() * tints.length)];
      const harmonic = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1)); // LOOP 동안 반짝이는 횟수(정수)
      const free = (x, y, pad) => !(this._inText(x, y, 0) && this._onGlyph(x, y, pad));

      const n = DENSITY[o.density] || DENSITY.mid;
      this.dust = [];
      const add = (x, y, kind) => {
        if (x < 0 || y < 0 || x > W || y > H) return;
        if (!free(x, y, kind === 'bright' ? 26 : 12)) return;
        if (kind === 'faint') {
          this.dust.push({ x, y, size: 3.4 + rnd() * 2.4, base: 0.3 + rnd() * 0.4, amp: 0.3 + rnd() * 0.4, k: harmonic(2, 14), ph: rnd() * TAU, tint: pick() });
        } else if (kind === 'mid') {
          this.dust.push({ x, y, size: 5 + rnd() * 4, base: 0.55 + rnd() * 0.35, amp: 0.4 + rnd() * 0.45, k: harmonic(2, 12), ph: rnd() * TAU, tint: pick() });
        } else {
          this.dust.push({ x, y, size: 13 + rnd() * 11, base: 0.8 + rnd() * 0.2, amp: 0.35 + rnd() * 0.4, k: harmonic(1, 7), ph: rnd() * TAU, tint: pick() });
        }
      };
      // 하늘 전체에 고르게
      for (let i = 0; i < n; i++) add(rnd() * W, rnd() * H, 'faint');
      for (let i = 0; i < n * 0.28; i++) add(rnd() * W, rnd() * H, 'mid');
      for (let i = 0; i < n * 0.045; i++) add(rnd() * W, rnd() * H, 'bright');

      // 은하수: 글자 아래쪽을 비스듬히 지나가는 띠
      if (o.milkyway !== false) {
        const x0 = -W * 0.05, y0 = H * 1.05, x1 = W * 1.05, y1 = H * 0.6;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const ux = (x1 - x0) / len, uy = (y1 - y0) / len; // 띠 방향
        const nx = -uy, ny = ux;                          // 띠 수직 방향
        const bandW = H * 0.11;
        const at = (t, off) => [x0 + ux * len * t + nx * off, y0 + uy * len * t + ny * off];
        const bg = this.bgCanvas.getContext('2d');
        bg.globalCompositeOperation = 'lighter';
        // 은은한 빛 구름
        const cloudCols = ['#8f86c9', '#6f7fc4', '#a98bc4', '#c8c2e8'];
        for (let i = 0; i < 70; i++) {
          const [x, y] = at(rnd(), gauss() * bandW * 0.6);
          const r = bandW * (0.6 + rnd() * 1.4);
          const hz = bg.createRadialGradient(x, y, 0, x, y, r);
          hz.addColorStop(0, rgba(cloudCols[i % cloudCols.length], 0.035 + rnd() * 0.03));
          hz.addColorStop(1, rgba(cloudCols[i % cloudCols.length], 0));
          bg.fillStyle = hz;
          bg.fillRect(x - r, y - r, r * 2, r * 2);
        }
        // 띠 속의 아주 작은 별 가루 (고정)
        for (let i = 0; i < n * 4.5; i++) {
          const [x, y] = at(rnd(), gauss() * bandW * 0.7);
          if (!free(x, y, 6)) continue;
          bg.globalAlpha = 0.16 + rnd() * 0.34;
          bg.fillStyle = tints[Math.floor(rnd() * tints.length)];
          const r = 0.85 + rnd() * 0.8;
          bg.beginPath(); bg.arc(x, y, r, 0, TAU); bg.fill();
        }
        bg.globalAlpha = 1;
        // 어두운 먼지 띠 (은하수 특유의 갈라진 느낌)
        bg.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 26; i++) {
          const [x, y] = at(0.1 + rnd() * 0.85, gauss() * bandW * 0.18);
          const r = bandW * (0.25 + rnd() * 0.45);
          const dk = bg.createRadialGradient(x, y, 0, x, y, r);
          dk.addColorStop(0, 'rgba(0,0,0,0.18)');
          dk.addColorStop(1, 'rgba(0,0,0,0)');
          bg.fillStyle = dk;
          bg.fillRect(x - r, y - r, r * 2, r * 2);
        }
        // 띠를 따라 반짝이는 별 추가
        for (let i = 0; i < n * 0.6; i++) {
          const [x, y] = at(rnd(), gauss() * bandW * 0.6);
          add(x, y, rnd() < 0.85 ? 'faint' : 'mid');
        }
      }

      // 별똥별: 가늘고 짧고 흐리게, 글자 영역은 피해서
      this.shooting = [];
      if (o.shooting) {
        const b = this.textBox, pad = 50;
        const hits = (x, y) => x < 0 || y < 0 || x > W || y > H ||
          (x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad);
        const count = 2;
        for (let i = 0; i < count; i++) {
          const dur = 0.6 + rnd() * 0.35;
          const slot = LOOP / count;
          const t0 = i * slot + 3 + rnd() * (slot - dur - 5);
          for (let tries = 0; tries < 80; tries++) {
            const fromLeft = rnd() < 0.5;
            const ang = (fromLeft ? 0.35 : Math.PI - 0.35) + (rnd() - 0.5) * 0.3;
            const x = W * (0.05 + rnd() * 0.9), y = H * (0.03 + rnd() * 0.94);
            const dist = 180 + rnd() * 140, len = 80 + rnd() * 70;
            let ok = true;
            for (let k = 0; k <= 10 && ok; k++) {
              const d = (dist * k) / 10;
              const hx = x + Math.cos(ang) * d, hy = y + Math.sin(ang) * d;
              if (hits(hx, hy) || hits(hx - Math.cos(ang) * len, hy - Math.sin(ang) * len)) ok = false;
            }
            if (ok) { this.shooting.push({ t0, dur, x, y, ang, len, dist }); break; }
          }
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
      g.globalAlpha = starFade;
      if (starFade < 1) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
      g.drawImage(this.bgCanvas, 0, 0);

      g.globalCompositeOperation = 'lighter';
      const w = TAU / LOOP;
      for (const s of this.dust) {
        // 두 파형을 섞어 실제 별처럼 불규칙하게 깜빡임
        const tw = 0.5 + 0.35 * Math.sin(w * s.k * lt + s.ph) + 0.15 * Math.sin(w * (s.k * 3 + 1) * lt + s.ph * 1.7);
        const a = s.base * (1 - s.amp + s.amp * tw) * starFade;
        if (a < 0.02) continue;
        g.globalAlpha = Math.min(1, a);
        const sz = s.size * (0.85 + 0.3 * tw);
        g.drawImage(this.glowSprites[s.tint], s.x - sz / 2, s.y - sz / 2, sz, sz);
      }
      for (const m of this.shooting) {
        const p = (lt - m.t0) / m.dur;
        if (p < 0 || p > 1) continue;
        const env = Math.sin(Math.PI * p) * starFade * 0.6;
        const hx = m.x + Math.cos(m.ang) * m.dist * p;
        const hy = m.y + Math.sin(m.ang) * m.dist * p;
        const tl = m.len * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, p * 1.3)));
        const tx = hx - Math.cos(m.ang) * tl;
        const ty = hy - Math.sin(m.ang) * tl;
        const lg = g.createLinearGradient(tx, ty, hx, hy);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, 'rgba(255,255,255,0.8)');
        g.globalAlpha = env;
        g.strokeStyle = lg;
        g.lineWidth = 1.3;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(hx, hy);
        g.stroke();
        g.drawImage(this.glowSprites['#ffffff'], hx - 4, hy - 4, 8, 8);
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
