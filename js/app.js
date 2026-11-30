(function () {
  'use strict';

  const { Scene, loadFonts, LOOP, BACKGROUNDS } = window.StarScene;
  const Enc = window.StarEncoder;
  const $ = (id) => document.getElementById(id);
  const STORE_KEY = 'starWeddingScreen.v11';

  const COLORS = [
    { id: 'lavender', label: '라벤더 핑크', text: '#f3d5f5', glow: '#e3a6ea' },
    { id: 'gold',     label: '샴페인 골드', text: '#f6e6bd', glow: '#d9ab52' },
    { id: 'white',    label: '화이트',      text: '#ffffff', glow: '#a9c4ff' },
    { id: 'rose',     label: '로즈 블러쉬', text: '#ffdbe3', glow: '#ff8fab' },
    { id: 'ice',      label: '아이스 블루', text: '#e4f0ff', glow: '#7fb0ff' },
  ];

  const STAR_COLORS = [
    { id: 'natural',  label: '자연스러운 흰색', c: '#ffffff' },
    { id: 'text',     label: '글자색과 같게',  c: null },
    { id: 'lavender', label: '라벤더',        c: '#e3d2ff' },
    { id: 'pink',     label: '핑크',          c: '#ffd3ea' },
    { id: 'gold',     label: '골드',          c: '#ffe2a8' },
    { id: 'blue',     label: '블루',          c: '#cddfff' },
  ];

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DATE_FORMATS = [
    { id: 'us',      f: (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` },
    { id: 'usDay',   f: (d) => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` },
    { id: 'usUpper', f: (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`.toUpperCase() },
    { id: 'uk',      f: (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` },
    { id: 'dot',     f: (d) => `${d.getFullYear()}. ${pad(d.getMonth() + 1)}. ${pad(d.getDate())}` },
    { id: 'dotDay',  f: (d) => `${d.getFullYear()}. ${pad(d.getMonth() + 1)}. ${pad(d.getDate())} ${DAYS[d.getDay()].slice(0, 3).toUpperCase()}` },
  ];
  function pad(n) { return String(n).padStart(2, '0'); }

  const DEFAULTS = {
    groom: '', bride: '', autoCap: true, date: '', dateFormat: 'us',
    topText: 'The Wedding of', connector: 'and', extraText: '',
    color: 'lavender', customColor: '#f3d5f5', showDate: true,
    starColor: 'natural', customStarColor: '#ffffff',
    scriptFont: 'Parisienne', nameFont: 'Bellefair', dateFont: '',
    textScale: 1, topSize: 1, nameSize: 1, dateSize: 1, connY: 0, textAlpha: 0, letterSpacing: 0.08, textY: 0.37, glow: 0, background: 'plain', density: 1,
    shooting: 2, intro: true, seed: 1,
    duration: '10', customDur: 10, quality: '8000000',
  };

  let state = { ...DEFAULTS };
  let scene = null;
  let sceneKey = '';
  let sampleKey = null;
  let busy = false;
  let cancelFlag = false;
  let sampleUrl = null;
  let exportUrl = null;
  let sampleBps = null;
  let sampleQuality = null; // 샘플로 잰 실제 초당 용량(바이트)
  // 미리보기 재생 상태
  let previewT = 0;        // 처음부터 흐른 시간(초)
  let playing = true;
  let lastNow = null;
  let seeking = false;
  const restartPreview = () => { previewT = 0; lastNow = null; };

  // ---------- 초기 UI 구성 ----------
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function buildStaticOptions() {
    const bg = $('background');
    for (const [id, b] of Object.entries(BACKGROUNDS)) {
      const o = document.createElement('option');
      o.value = id; o.textContent = b.label;
      bg.appendChild(o);
    }
    const sw = $('swatches');
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'swatch'; b.dataset.color = c.id;
      b.innerHTML = `<i style="background:${c.text};box-shadow:0 0 8px ${c.glow}"></i>${c.label}`;
      b.addEventListener('click', () => { state.color = c.id; syncSwatches(); onChange(); });
      sw.appendChild(b);
    }
    const custom = document.createElement('label');
    custom.className = 'swatch'; custom.dataset.color = 'custom';
    custom.innerHTML = '<input type="color" id="customColor" aria-label="직접 고르기"> 직접';
    sw.appendChild(custom);
    custom.querySelector('input').addEventListener('input', (e) => {
      state.customColor = e.target.value; state.color = 'custom'; syncSwatches(); onChange();
    });

    const ss = $('starSwatches');
    for (const c of STAR_COLORS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'swatch'; b.dataset.star = c.id;
      const dot = c.c ? `background:${c.c};box-shadow:0 0 8px ${c.c}` : 'background:linear-gradient(135deg,#f3d5f5,#ffffff)';
      b.innerHTML = `<i style="${dot}"></i>${c.label}`;
      b.addEventListener('click', () => { state.starColor = c.id; syncSwatches(); onChange(); });
      ss.appendChild(b);
    }
    const sc = document.createElement('label');
    sc.className = 'swatch'; sc.dataset.star = 'custom';
    sc.innerHTML = '<input type="color" id="customStarColor" aria-label="별 색 직접 고르기"> 직접';
    ss.appendChild(sc);
    sc.querySelector('input').addEventListener('input', (e) => {
      state.customStarColor = e.target.value; state.starColor = 'custom'; syncSwatches(); onChange();
    });
  }

  function syncSwatches() {
    document.querySelectorAll('#swatches .swatch').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.color === state.color));
    });
    document.querySelectorAll('#starSwatches .swatch').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.star === state.starColor));
    });
  }

  function fillDays() {
    const y = Number($('dateY').value), m = Number($('dateM').value);
    const last = new Date(y, m, 0).getDate();
    const cur = Math.min(Number($('dateD').value) || 1, last);
    $('dateD').innerHTML = Array.from({ length: last }, (_, i) => `<option value="${i + 1}">${i + 1}일</option>`).join('');
    $('dateD').value = String(cur);
  }
  function buildDateSelects() {
    const now = new Date().getFullYear();
    $('dateY').innerHTML = Array.from({ length: 6 }, (_, i) => `<option value="${now - 1 + i}">${now - 1 + i}년</option>`).join('');
    $('dateM').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join('');
  }
  function syncDateSelects() {
    const d = parseDate($('date').value) || new Date();
    const y = String(d.getFullYear());
    if (![...$('dateY').options].some((o) => o.value === y)) {
      $('dateY').insertAdjacentHTML('afterbegin', `<option value="${y}">${y}년</option>`);
    }
    $('dateY').value = y;
    $('dateM').value = String(d.getMonth() + 1);
    $('dateD').value = String(d.getDate());
    fillDays();
    $('dateD').value = String(d.getDate());
  }

  function refreshDateFormats() {
    const sel = $('dateFormat');
    const d = parseDate($('date').value) || new Date();
    const cur = sel.value || state.dateFormat;
    sel.innerHTML = '';
    for (const fm of DATE_FORMATS) {
      const o = document.createElement('option');
      o.value = fm.id; o.textContent = fm.f(d);
      sel.appendChild(o);
    }
    sel.value = cur;
  }

  function parseDate(v) {
    if (!v) return null;
    const [y, m, d] = v.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  // ---------- 상태 <-> 폼 ----------
  const FIELDS = ['groom', 'bride', 'date', 'dateFormat', 'topText', 'connector', 'extraText', 'scriptFont', 'nameFont', 'dateFont',
    'textScale', 'topSize', 'nameSize', 'dateSize', 'connY', 'textAlpha', 'letterSpacing', 'textY', 'glow', 'background', 'density', 'shooting', 'duration', 'customDur', 'quality'];
  const CHECKS = ['autoCap', 'intro', 'showDate'];

  function writeForm() {
    for (const f of FIELDS) $(f).value = state[f];
    if (!$('duration').value) $('duration').value = '10';
    for (const c of CHECKS) $(c).checked = !!state[c];
    $('customColor').value = state.customColor;
    $('customStarColor').value = state.customStarColor;
    syncDateSelects();
    refreshDateFormats();
    $('dateFormat').value = state.dateFormat;
    syncSwatches();
    updateOutputs();
  }

  function readForm() {
    for (const f of FIELDS) state[f] = $(f).value;
    for (const c of CHECKS) state[c] = $(c).checked;
    state.textScale = Number(state.textScale) || 1;
    for (const k of ['topSize', 'nameSize', 'dateSize']) state[k] = Number(state[k]) || 1;
    state.connY = Number(state.connY) || 0;
    state.textAlpha = Number(state.textAlpha) || 0;
    state.letterSpacing = Number(state.letterSpacing);
    state.textY = Number(state.textY);
    state.glow = Number(state.glow);
    state.density = Number(state.density) || 1;
    state.shooting = Number(state.shooting) || 0;
  }

  function updateOutputs() {
    const ta = Number($('textAlpha').value);
    $('textAlphaOut').textContent = ta < 0.01 ? '선명' : `${Math.round(ta * 100)}%`;
    const cy = Number($('connY').value);
    $('connYOut').textContent = Math.abs(cy) < 0.01 ? '가운데' : `${cy > 0 ? '아래' : '위'} ${Math.round(Math.abs(cy) * 10)}`;
    for (const k of ['topSize', 'nameSize', 'dateSize']) $(k + 'Out').textContent = `${Math.round(Number($(k).value) * 100)}%`;
    $('textYOut').textContent = `${Math.round(Number($('textY').value) * 100)}%`;
    $('letterSpacingOut').textContent = `${Math.round(Number($('letterSpacing').value) * 100)}`;
    $('date3').classList.toggle('off', !$('showDate').checked);
    $('densityOut').textContent = `${Math.round(Number($('density').value) * 100)}%`;
    const sh = Number($('shooting').value);
    $('shootingOut').textContent = sh === 0 ? '끔' : `30초에 ${sh}번`;
    document.querySelectorAll('#connectorSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === $('connector').value)));
    document.querySelectorAll('#qualitySeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === $('quality').value)));
    renderSizeTable();
    $('glowOut').textContent = `${Math.round(Number($('glow').value) * 100)}%`;
    $('customDurWrap').hidden = $('duration').value !== 'custom';
    const mins = getMinutes();
    const q = $('quality').value;
    const maxMB = estimateMB(q, mins);
    let info = `선택: ${mins}분 · ${QUALITY_LABEL[q] || ''} → 최대 약 ${fmtMB(maxMB)}`;
    if (sampleBps && sampleQuality === q) {
      // 샘플(글씨 페이드인 포함)은 본 영상보다 2배가량 무거워 0.55 를 곱한다 (실측 기준)
      info += ` · 이 기기에서는 약 ${fmtMB(Math.min(maxMB, (sampleBps * 60 * mins * 0.55) / 1e6))} 예상`;
    } else {
      info += ' · 샘플을 만들면 이 기기 기준 예상 용량도 알려드려요';
    }
    $('exportInfo').textContent = info;
  }

  // 화질별 최대 용량(MB/분) = 비트레이트 × 60초. 실제 파일은 기기 인코더에 따라 이보다 작을 수 있다.
  const BASE_MB_PER_MIN = { '5000000': 37.5, '8000000': 60, '12000000': 90 };
  const QUALITY_LABEL = { '5000000': '가볍게', '8000000': '표준', '12000000': '고화질' };
  const SIZE_MINUTES = [5, 10, 15, 30];

  function estimateMB(q, mins) {
    return BASE_MB_PER_MIN[q] * mins;
  }
  function fmtMB(mb) {
    return mb >= 1000 ? `${(mb / 1000).toFixed(1)}GB` : `${Math.max(1, Math.round(mb))}MB`;
  }
  function renderSizeTable() {
    const t = $('sizeTable');
    if (!t) return;
    const curQ = $('quality').value;
    const curM = getMinutes();
    const qs = ['5000000', '8000000', '12000000'];
    let h = '<tr><th>최대 용량</th>' + qs.map((q) => `<th>${QUALITY_LABEL[q]}</th>`).join('') + '</tr>';
    const mins = SIZE_MINUTES.includes(curM) ? SIZE_MINUTES : [...SIZE_MINUTES, curM].sort((a, b) => a - b);
    for (const m of mins) {
      h += `<tr><td>${m}분</td>` + qs.map((q) => `<td class="${q === curQ && m === curM ? 'sel' : ''}">${fmtMB(estimateMB(q, m))}</td>`).join('') + '</tr>';
    }
    t.innerHTML = h;
  }

  function getMinutes() {
    if ($('duration').value === 'custom') {
      return Math.min(60, Math.max(1, Math.round(Number($('customDur').value) || 1)));
    }
    return Number($('duration').value);
  }

  // 500 굵기가 없는 폰트는 400 으로
  function weightOf(f) {
    return ['Great Vibes', 'Pinyon Script', 'Marcellus', 'Bellefair', 'Gilda Display'].includes(f) ? 400 : 500;
  }

  function capWords(s) {
    return s.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1));
  }

  function sceneOptions() {
    const color = state.color === 'custom'
      ? { text: state.customColor, glow: state.customColor }
      : COLORS.find((c) => c.id === state.color) || COLORS[0];
    const fix = (s) => (state.autoCap ? capWords(s.trim()) : s.trim());
    const d = parseDate(state.date);
    const fmt = DATE_FORMATS.find((f) => f.id === state.dateFormat) || DATE_FORMATS[0];
    return {
      groom: fix(state.groom) || 'Groom',
      bride: fix(state.bride) || 'Bride',
      topText: state.topText.trim(),
      connector: state.connector,
      dateText: state.showDate && d ? fmt.f(d) : '',
      extraText: state.extraText.trim(),
      scriptFont: state.scriptFont,
      topScale: 0.72,
      nameFont: state.nameFont,
      nameWeight: weightOf(state.nameFont),
      dateFont: state.dateFont || state.nameFont,
      dateWeight: weightOf(state.dateFont || state.nameFont),
      textColor: color.text,
      // null = 자연스러운 흰빛 별
      starColor: state.starColor === 'natural' ? null
        : state.starColor === 'text' ? color.text
        : state.starColor === 'custom' ? state.customStarColor
        : (STAR_COLORS.find((c) => c.id === state.starColor) || {}).c || null,
      glowColor: color.glow,
      glow: state.glow,
      textScale: state.textScale,
      topSize: state.topSize,
      nameSize: state.nameSize,
      dateSize: state.dateSize,
      connY: state.connY,
      textOpacity: 1 - state.textAlpha,
      letterSpacing: state.letterSpacing,
      textY: state.textY,
      background: state.background,
      density: Number(state.density) || 1,
      shooting: Number(state.shooting) || 0,
      seed: state.seed,
    };
  }

  function contentKey() {
    const o = sceneOptions();
    return JSON.stringify({ ...o, intro: state.intro });
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 저장 불가 환경 */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) state = { ...DEFAULTS, ...JSON.parse(raw) };
    } catch (e) { /* noop */ }
    if (!state.date) state.date = todayISO();
  }

  // ---------- 장면 빌드 & 미리보기 ----------
  let rebuildTimer = null;
  let buildSeq = 0;
  async function rebuildScene() {
    const o = sceneOptions();
    const key = JSON.stringify(o);
    if (key === sceneKey && scene) return scene;
    const my = ++buildSeq;
    await loadFonts(o);
    if (my !== buildSeq) return scene;
    scene = new Scene(o);
    sceneKey = key;
    return scene;
  }

  function onChange() {
    readForm();
    updateOutputs();
    const nonLatin = /[^\u0000-ɏ -⁯\s]/.test(state.groom + state.bride);
    $('nameWarn').hidden = !nonLatin;
    save();
    updateGate();
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildScene, 120);
  }

  function updateGate() {
    const ready = sampleKey !== null && sampleKey === contentKey();
    const namesOk = state.groom.trim() && state.bride.trim();
    $('btnExport').disabled = busy || !ready || !Enc.isSupported();
    $('btnSample').disabled = busy || !Enc.isSupported();
    const gate = $('exportGate');
    if (!namesOk) {
      gate.innerHTML = '① 이름을 넣고 ② 샘플을 확인해 주세요.';
    } else if (sampleKey === null) {
      gate.innerHTML = '먼저 ② 샘플을 확인해 주세요.';
    } else if (!ready) {
      gate.innerHTML = '내용이 바뀌었어요. ② 샘플을 다시 확인해 주세요.';
    }
    gate.hidden = ready;
  }

  const pctx = $('preview').getContext('2d', { alpha: false });
  function fmtClock(sec) {
    const v = Math.floor(sec);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  }
  function frame(now) {
    if (lastNow !== null && playing && !seeking && !busy) previewT += (now - lastNow) / 1000;
    lastNow = now;
    if (scene && !busy) {
      // 첫 30초 구간에서만 글자 페이드인을 보여준다
      scene.draw(pctx, previewT, state.intro && previewT < LOOP);
    }
    const loopT = previewT % LOOP;
    if (!seeking) $('seek').value = loopT.toFixed(1);
    $('ptime').textContent = `${fmtClock(loopT)} / ${fmtClock(LOOP)}`;
    requestAnimationFrame(frame);
  }
  function setPlaying(v) {
    playing = v;
    $('btnPlay').textContent = v ? '⏸' : '▶';
    $('btnPlay').setAttribute('aria-label', v ? '일시정지' : '재생');
  }

  // ---------- 진행 표시 ----------
  function setProgress(box, p, text) {
    box.hidden = false;
    box.querySelector('.bar').style.width = `${Math.round(p * 100)}%`;
    box.querySelector('.ptext').textContent = text;
  }

  function fmtSec(s) {
    s = Math.max(0, Math.round(s));
    return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
  }

  function setBusy(v) {
    busy = v;
    document.querySelectorAll('.form-col input, .form-col select, .form-col button, #stepExport select, #stepExport input')
      .forEach((el) => { el.disabled = v; });
    updateGate();
  }

  function validate() {
    if (!state.groom.trim() || !state.bride.trim()) {
      alert('신랑과 신부 이름을 영문으로 입력해 주세요.');
      (!state.groom.trim() ? $('groom') : $('bride')).focus();
      return false;
    }
    return true;
  }

  function fileName(ext, suffix) {
    const o = sceneOptions();
    const clean = (s) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'name';
    const d = state.date ? state.date.replace(/-/g, '') : 'date';
    return `wedding_${clean(o.groom)}_${clean(o.bride)}_${d}${suffix ? '_' + suffix : ''}.${ext}`;
  }

  // ---------- 샘플 ----------
  async function makeSample() {
    readForm();
    if (!validate()) return;
    setBusy(true);
    cancelFlag = false;
    $('btnSampleCancel').hidden = false;
    $('sampleBox').hidden = true;
    const box = $('sampleProgress');
    setProgress(box, 0, '준비 중…');
    const key = contentKey();
    try {
      const sc = await rebuildScene();
      const t0 = performance.now();
      const blob = await Enc.renderSample(sc, {
        seconds: 15, intro: state.intro, bitrate: Number(state.quality),
        isCancelled: () => cancelFlag,
        onProgress: (p) => {
          const el = (performance.now() - t0) / 1000;
          const eta = p > 0.05 ? el / p - el : NaN;
          setProgress(box, p, `샘플 만드는 중… ${Math.round(p * 100)}%${isFinite(eta) ? ` · 약 ${fmtSec(eta)} 남음` : ''}`);
        },
      });
      if (sampleUrl) URL.revokeObjectURL(sampleUrl);
      sampleUrl = URL.createObjectURL(blob);
      const v = $('sampleVideo');
      v.src = sampleUrl;
      v.play().catch(() => {});
      $('sampleDownload').href = sampleUrl;
      $('sampleDownload').download = fileName('mp4', 'sample');
      $('sampleBox').hidden = false;
      box.hidden = true;
      sampleKey = key;
      sampleBps = blob.size / 15;
      sampleQuality = state.quality;
      updateOutputs();
    } catch (e) {
      if (e instanceof Enc.CancelledError) {
        box.hidden = true;
      } else {
        console.error(e);
        setProgress(box, 0, '샘플 생성 실패');
        alert(`샘플을 만들지 못했어요.\n${e.message || e}`);
      }
    } finally {
      $('btnSampleCancel').hidden = true;
      setBusy(false);
      restartPreview();
    }
  }

  // ---------- 최종 추출 ----------
  async function makeFull() {
    readForm();
    if (!validate()) return;
    if (sampleKey !== contentKey()) { updateGate(); return; }
    const minutes = getMinutes();
    const name = fileName('mp4', `${minutes}min`);

    // 저장 위치 선택 창은 클릭 직후에 열어야 한다 (브라우저 보안 정책)
    let handle = null;
    const isMobile = (navigator.userAgentData && navigator.userAgentData.mobile)
      || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    if (window.showSaveFilePicker && !isMobile) {
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'MP4 영상', accept: { 'video/mp4': ['.mp4'] } }],
        });
      } catch (e) {
        if (e && e.name === 'AbortError') return; // 사용자가 취소
        handle = null; // 지원 안 되면 다운로드 방식으로
      }
    }

    setBusy(true);
    cancelFlag = false;
    $('btnExportCancel').hidden = false;
    $('exportDone').hidden = true;
    $('exportDownload').hidden = true;
    const box = $('exportProgress');
    setProgress(box, 0, '준비 중…');
    const t0 = performance.now();
    try {
      const sc = await rebuildScene();
      const labels = { encode: '별빛 구간 만드는 중', mux: `${minutes}분 영상으로 이어 붙이는 중`, save: '파일 저장 마무리 중', done: '완료' };
      const blob = await Enc.renderFull(sc, {
        minutes, intro: state.intro, bitrate: Number(state.quality), fileHandle: handle,
        isCancelled: () => cancelFlag,
        onProgress: (p, phase) => {
          const el = (performance.now() - t0) / 1000;
          const eta = p > 0.05 ? el / p - el : NaN;
          setProgress(box, p, `${labels[phase] || ''}… ${Math.round(p * 100)}%${isFinite(eta) && phase !== 'done' ? ` · 약 ${fmtSec(eta)} 남음` : ''}`);
        },
      });
      let savedUrl = null;
      if (blob) {
        savedUrl = URL.createObjectURL(blob);
        if (exportUrl) URL.revokeObjectURL(exportUrl);
        exportUrl = savedUrl;
        try {
          const a = document.createElement('a');
          a.href = savedUrl; a.download = name;
          document.body.appendChild(a); a.click(); a.remove();
        } catch (e) { /* 아래 저장 버튼으로 */ }
      }
      const took = (performance.now() - t0) / 1000;
      setProgress(box, 1, '완료!');
      const done = $('exportDone');
      done.textContent = `✓ ${name} 완성 (${fmtSec(took)} 소요)${blob ? ' · 다운로드 폴더를 확인하세요. 저장이 안 됐다면 아래 버튼을 눌러주세요.' : ''}`;
      done.hidden = false;
      const dl = $('exportDownload');
      if (savedUrl) {
        dl.href = savedUrl; dl.download = name; dl.hidden = false;
      } else {
        dl.hidden = true;
      }
    } catch (e) {
      if (e instanceof Enc.CancelledError) {
        setProgress(box, 0, '취소됨');
      } else {
        console.error(e);
        setProgress(box, 0, '추출 실패');
        alert(`영상을 만들지 못했어요.\n${e.message || e}`);
      }
    } finally {
      $('btnExportCancel').hidden = true;
      setBusy(false);
      restartPreview();
    }
  }

  // ---------- 이벤트 ----------
  function bind() {
    for (const f of [...FIELDS, ...CHECKS]) {
      const el = $(f);
      el.addEventListener('input', onChange);
      el.addEventListener('change', onChange);
    }
    $('btnReplay').addEventListener('click', () => { restartPreview(); setPlaying(true); });
    $('btnPlay').addEventListener('click', () => setPlaying(!playing));
    const seek = $('seek');
    seek.addEventListener('pointerdown', () => { seeking = true; });
    seek.addEventListener('input', () => {
      seeking = true;
      previewT = Number(seek.value); // 첫 구간 기준으로 이동 (페이드인도 확인 가능)
    });
    const endSeek = () => { seeking = false; lastNow = null; };
    seek.addEventListener('change', endSeek);
    seek.addEventListener('pointerup', endSeek);
    document.querySelectorAll('#connectorSeg button').forEach((b) => b.addEventListener('click', () => {
      if (busy) return;
      $('connector').value = b.dataset.v; onChange();
    }));
    $('btnFullscreen').addEventListener('click', () => {
      restartPreview(); setPlaying(true);
      const c = $('preview');
      (c.requestFullscreen || c.webkitRequestFullscreen).call(c);
    });
    $('btnReseed').addEventListener('click', () => { state.seed = (state.seed || 1) + 1; onChange(); });
    $('btnReset').addEventListener('click', () => {
      if (!confirm('입력한 내용과 꾸미기 설정을 처음 상태로 되돌릴까요?')) return;
      state = { ...DEFAULTS, date: todayISO() };
      writeForm();
      onChange();
    });
    document.querySelectorAll('#qualitySeg button').forEach((b) => b.addEventListener('click', () => {
      if (busy) return;
      $('quality').value = b.dataset.v; onChange();
    }));
    // 년/월/일 선택 → 숨은 date 값
    for (const id of ['dateY', 'dateM', 'dateD']) {
      $(id).addEventListener('change', () => {
        fillDays();
        $('date').value = `${$('dateY').value}-${pad($('dateM').value)}-${pad($('dateD').value)}`;
        refreshDateFormats();
        onChange();
      });
    }
    $('btnSample').addEventListener('click', makeSample);
    $('btnExport').addEventListener('click', makeFull);
    $('btnSampleCancel').addEventListener('click', () => { cancelFlag = true; });
    $('btnExportCancel').addEventListener('click', () => { cancelFlag = true; });
    window.addEventListener('beforeunload', (e) => { if (busy) { e.preventDefault(); e.returnValue = ''; } });
  }

  // ---------- 시작 ----------
  async function init() {
    if (!Enc.isSupported()) $('unsupported').hidden = false;
    buildStaticOptions();
    buildDateSelects();
    load();
    writeForm();
    bind();
    onChange();
    await rebuildScene();
    restartPreview();
    requestAnimationFrame(frame);
    // 폰트가 늦게 도착하면 다시 그린다
    document.fonts.addEventListener('loadingdone', () => { sceneKey = ''; rebuildScene(); });
  }

  init();
})();
