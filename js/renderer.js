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

  // "Family|italic" 형식이면 이탤릭으로
  function fontStr(size, family, weight) {
    const [fam, style] = String(family).split('|');
    return `${style === 'italic' ? 'italic ' : ''}${weight || 400} ${Math.round(size)}px "${fam}"`;
  }

  class Scene {
    /**
     * @param {object} o 설정값
     *  groom, bride, topText, connector, dateText, extraText,
     *  scriptFont, nameFont, nameWeight, textColor, glowColor, glow (0~2),
     *  textScale, letterSpacing, textY (0~1), background, density(배율), shooting(bool), seed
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
      return fontStr(size, family, weight);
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
      const ls = o.letterSpacing == null ? 0.08 : o.letterSpacing; // em 단위 자간
      const conn = o.connector || '';

      // 줄별 글자 크기(px): 윗줄 / 이름 / 날짜 각각 따로 조절
      const topPx = 118 * s * (o.topScale || 1) * (o.topSize || 1);
      let namePx = 100 * s * (o.nameSize || 1);
      const datePx = 62 * s * (o.dateSize || 1);
      const extraPx = 42 * s * (o.dateSize || 1);
      // '&' 같은 기호는 글자보다 작아 보여서 크게
      const connRatio = conn === '&' ? 0.9 : 0.58;

      // 이름 줄 폭 측정 (이름 + 연결어 + 이름 묶음 전체를 가운데 정렬, 넘치면 축소)
      const measure = () => {
        g.letterSpacing = `${(ls * namePx).toFixed(1)}px`;
        g.font = this._font(namePx, o.nameFont, nameWeight);
        const gw = g.measureText(o.groom).width;
        const bw = g.measureText(o.bride).width;
        const capH = g.measureText('H').actualBoundingBoxAscent;
        g.letterSpacing = '0px';
        g.font = this._font(namePx * connRatio, o.scriptFont, 400);
        const cm = conn ? g.measureText(conn) : null;
        const cw = cm ? cm.width : 0;
        const gap = conn ? namePx * 1.1 : namePx * 0.7;
        return { gw, bw, cw, gap, capH, cm, total: gw + bw + cw + gap * 2 };
      };
      let m = measure();
      const maxW = W * 0.92;
      if (m.total > maxW) {
        namePx *= maxW / m.total;
        m = measure();
      }

      // 줄 간격은 앞뒤 줄 크기에 맞춰 자동 계산
      const lines = [];
      if (o.topText) lines.push({ kind: 'top', h: 0 });
      lines.push({ kind: 'names', h: o.topText ? 0.35 * topPx + 0.92 * namePx : 0 });
      if (o.dateText) lines.push({ kind: 'date', h: 0.62 * namePx + 0.75 * datePx });
      if (o.extraText) lines.push({ kind: 'extra', h: o.dateText ? 0.7 * datePx + 0.85 * extraPx : 0.62 * namePx + 0.85 * extraPx });

      // 기준선 위치 계산 (블록 전체를 textY에 맞춰 세로 정렬)
      let y = 0;
      const baselines = [];
      lines.forEach((ln, i) => {
        if (i > 0) y += ln.h;
        baselines.push(y);
      });
      const blockTop = o.topText ? -0.8 * topPx : -0.75 * namePx;
      const lastPx = o.extraText ? extraPx : o.dateText ? datePx : namePx;
      const blockBottom = y + 0.25 * lastPx;
      const center = H * (o.textY == null ? 0.45 : o.textY);
      const offset = center - (blockTop + blockBottom) / 2;

      let minY = Infinity, maxY = -Infinity;
      lines.forEach((ln, i) => {
        const by = baselines[i] + offset;
        const px = { top: topPx, names: namePx, date: datePx, extra: extraPx }[ln.kind];
        minY = Math.min(minY, by - 1.1 * px);
        maxY = Math.max(maxY, by + 0.35 * px);
        if (ln.kind === 'top') {
          this._glowText(g, o.topText, cx, by, this._font(topPx, o.scriptFont, 400), 'center');
        } else if (ln.kind === 'names') {
          const trail = ls * namePx; // 마지막 글자 뒤에 붙는 자간 보정
          const left = cx - (m.total - trail * 2) / 2;
          const connX = left + m.gw - trail + m.gap + m.cw / 2;
          g.letterSpacing = `${(ls * namePx).toFixed(1)}px`;
          this._glowText(g, o.groom, left, by, this._font(namePx, o.nameFont, nameWeight), 'left');
          this._glowText(g, o.bride, connX + m.cw / 2 + m.gap, by, this._font(namePx, o.nameFont, nameWeight), 'left');
          g.letterSpacing = '0px';
          if (conn) {
            // 연결어의 실제 글자 높이 중심을 이름 대문자 높이의 중심에 맞춘다
            // connY: 0 = 이름 높이 중앙, 1 = 이름과 같은 바닥선, 1 초과 = 더 아래
            const nameMid = by - m.capH / 2;
            const connMid = (m.cm.actualBoundingBoxAscent - m.cm.actualBoundingBoxDescent) / 2;
            const centerBase = nameMid + connMid;
            const t = o.connY == null ? 0 : o.connY;
            this._glowText(g, conn, connX, centerBase + (by - centerBase) * t, this._font(namePx * connRatio, o.scriptFont, 400), 'center');
          }
        } else if (ln.kind === 'date') {
          const dls = 2 * s + ls * datePx;
          g.letterSpacing = `${dls.toFixed(1)}px`;
          this._glowText(g, o.dateText, cx + dls / 2, by, this._font(datePx, o.dateFont || o.nameFont, o.dateWeight || nameWeight), 'center');
          g.letterSpacing = '0px';
        } else if (ln.kind === 'extra') {
          g.letterSpacing = `${(extraPx * 0.12).toFixed(1)}px`;
          g.globalAlpha = 0.85;
          this._glowText(g, o.extraText, cx, by, this._font(extraPx, o.dateFont || o.nameFont, o.dateWeight || nameWeight), 'center');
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
      // 실제 별빛 색: 대부분 흰색, 일부 푸른빛/따뜻한빛
      const mix = (x, y, k) => {
        const A = hexToRgb(x), B = hexToRgb(y);
        const h = (v) => Math.round(v).toString(16).padStart(2, '0');
        return '#' + h(A.r + (B.r - A.r) * k) + h(A.g + (B.g - A.g) * k) + h(A.b + (B.b - A.b) * k);
      };
      const sc = o.starColor;
      const tints = sc
        ? [sc, sc, mix(sc, '#ffffff', 0.25), mix(sc, '#ffffff', 0.5), '#ffffff']
        : ['#ffffff', '#ffffff', '#ffffff', '#eef3ff', '#dfe8ff', '#fff4e6', '#f6ecff'];
      this.glowSprites = {};
      for (const t of [...tints, '#ffffff']) {
        if (!this.glowSprites[t]) this.glowSprites[t] = makeGlowSprite(t);
      }
      const pick = () => tints[Math.floor(rnd() * tints.length)];
      const harmonic = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1)); // LOOP 동안 반짝이는 횟수(정수)
      const free = (x, y, pad) => !(this._inText(x, y, 0) && this._onGlyph(x, y, pad));

      // 별 양: 숫자(0.3~2 배율) 또는 예전 값(low/mid/high)
      const dens = typeof o.density === 'number' ? o.density : ({ low: 0.6, mid: 1, high: 1.6 }[o.density] || 1);
      const n = Math.round(DENSITY.mid * dens);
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

      // 별똥별: 가늘고 짧고 흐리게, 글자 영역은 피해서
      this.shooting = [];
      const count = o.shooting === true ? 2 : Math.max(0, Math.min(6, Math.round(Number(o.shooting) || 0)));
      if (count > 0) {
        const b = this.textBox, pad = 50;
        const hits = (x, y) => x < 0 || y < 0 || x > W || y > H ||
          (x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad);
        for (let i = 0; i < count; i++) {
          const dur = 0.6 + rnd() * 0.35;
          const slot = LOOP / count;
          const t0 = i * slot + 0.8 + rnd() * Math.max(0, slot - dur - 1.6);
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
      const textAlpha = textFade * (this.o.textOpacity == null ? 1 : this.o.textOpacity);
      if (textAlpha > 0) {
        g.globalAlpha = textAlpha;
        g.drawImage(this.textCanvas, 0, 0);
      }
      g.globalAlpha = 1;
    }
  }

  // 캔버스에서 쓰기 전에 웹폰트를 확실히 내려받는다
  async function loadFonts(o) {
    const sample = `${o.topText || ''}${o.groom}${o.bride}${o.connector || ''}${o.dateText || ''}${o.extraText || ''}AaBb0123`;
    const reqs = [
      fontStr(100, o.scriptFont, 400),
      fontStr(100, o.nameFont, o.nameWeight || 500),
      fontStr(100, o.dateFont || o.nameFont, o.dateWeight || 500),
    ];
    await Promise.all(reqs.map((f) => document.fonts.load(f, sample).catch(() => null)));
    await document.fonts.ready;
  }

  global.StarScene = { Scene, loadFonts, W, H, FPS, LOOP, BACKGROUNDS, DENSITY };
})(window);
