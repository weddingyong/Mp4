/* WebCodecs(H.264) + mp4-muxer 로 MP4 를 만든다.
 * 30초짜리 이음매 없는 구간을 한 번만 인코딩하고, 그 압축 데이터를 반복해서 붙여 긴 영상을 빠르게 만든다.
 */
(function (global) {
  'use strict';

  const { W, H, FPS, LOOP } = global.StarScene;
  const FRAME_US = 1e6 / FPS;

  class CancelledError extends Error {
    constructor() { super('cancelled'); this.name = 'CancelledError'; }
  }

  function isSupported() {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  }

  async function pickConfig(bitrate) {
    const codecs = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640032'];
    const prefs = ['no-preference', 'prefer-software'];
    // 고정 비트레이트를 우선: 검은 배경이 많아도 비트를 충분히 써서 희미한 별이 뭉개지지 않는다
    for (const bitrateMode of ['constant', 'variable']) for (const hardwareAcceleration of prefs) {
      for (const codec of codecs) {
        const cfg = {
          codec, width: W, height: H, bitrate, framerate: FPS,
          bitrateMode, latencyMode: 'quality', hardwareAcceleration,
          avc: { format: 'avc' },
        };
        try {
          const r = await VideoEncoder.isConfigSupported(cfg);
          if (r.supported) return r.config;
        } catch (e) { /* 다음 후보 */ }
      }
    }
    throw new Error('이 브라우저에서는 H.264(MP4) 인코딩을 지원하지 않습니다. 최신 크롬 또는 엣지를 사용해 주세요.');
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));

  /**
   * 구간별로 프레임을 그려 인코딩한다.
   * @param scene StarScene.Scene
   * @param segments [{ intro: bool, frames: number }]
   * @returns { meta, segments: [[{data,type}]] }
   */
  async function encodeSegments(scene, segments, bitrate, onProgress, isCancelled) {
    const config = await pickConfig(bitrate);
    const canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(W, H)
      : Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = canvas.getContext('2d', { alpha: false });

    let meta = null;
    let current = null;
    let encError = null;
    const out = [];

    const encoder = new VideoEncoder({
      output: (chunk, m) => {
        if (!meta && m && m.decoderConfig) meta = m;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        current.push({ data, type: chunk.type, ts: chunk.timestamp });
      },
      error: (e) => { encError = e; },
    });
    encoder.configure(config);

    const totalFrames = segments.reduce((a, s) => a + s.frames, 0);
    let done = 0;
    let globalTs = 0;

    try {
      for (const seg of segments) {
        current = [];
        out.push(current);
        for (let i = 0; i < seg.frames; i++) {
          if (encError) throw encError;
          if (isCancelled && isCancelled()) throw new CancelledError();
          scene.draw(ctx, i / FPS, seg.intro);
          const frame = new VideoFrame(canvas, { timestamp: Math.round(globalTs), duration: Math.round(FRAME_US) });
          // 구간 첫 프레임은 반드시 키프레임이어야 이어 붙일 수 있다. 2초마다 키프레임(탐색용).
          encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
          frame.close();
          globalTs += FRAME_US;
          done++;
          while (encoder.encodeQueueSize > 6) {
            await new Promise((r) => {
              const t = setTimeout(r, 30);
              encoder.addEventListener('dequeue', () => { clearTimeout(t); r(); }, { once: true });
            });
          }
          if (i % 15 === 0) {
            onProgress && onProgress(done / totalFrames);
            await tick();
          }
        }
        await encoder.flush();
        if (encError) throw encError;
        if (current.length !== seg.frames) {
          throw new Error(`인코더가 프레임을 누락했습니다 (${current.length}/${seg.frames}). 다시 시도해 주세요.`);
        }
        for (let j = 1; j < current.length; j++) {
          if (current[j].ts < current[j - 1].ts) {
            throw new Error('지원하지 않는 인코더 설정입니다 (프레임 순서 불일치). 크롬/엣지를 최신 버전으로 업데이트해 주세요.');
          }
        }
        if (current[0].type !== 'key') throw new Error('구간 시작 키프레임 생성에 실패했습니다.');
      }
    } finally {
      try { encoder.close(); } catch (e) { /* noop */ }
    }
    onProgress && onProgress(1);
    return { meta, segments: out };
  }

  /**
   * 인코딩된 구간들을 순서대로 이어 MP4 로 묶는다.
   * order: 구간 번호를 차례로 돌려주는 함수 (무한 반복 가능), totalFrames 만큼만 사용.
   */
  async function mux(target, fastStart, encoded, order, totalFrames, onProgress, isCancelled) {
    const muxer = new Mp4Muxer.Muxer({
      target,
      fastStart,
      video: { codec: 'avc', width: W, height: H, frameRate: FPS },
    });
    let n = 0;
    let first = true;
    let k = 0;
    while (n < totalFrames) {
      const seg = encoded.segments[order(k++)];
      for (const ch of seg) {
        if (n >= totalFrames) break;
        const ts = Math.round(n * FRAME_US);
        const dur = Math.round((n + 1) * FRAME_US) - ts;
        muxer.addVideoChunkRaw(ch.data, ch.type, ts, dur, first ? encoded.meta : undefined);
        first = false;
        n++;
        if (n % 600 === 0) {
          if (isCancelled && isCancelled()) throw new CancelledError();
          onProgress && onProgress(n / totalFrames);
          await tick();
        }
      }
    }
    muxer.finalize();
    onProgress && onProgress(1);
  }

  /** 짧은 샘플: 처음부터 seconds 초를 그대로 인코딩해 Blob 으로 돌려준다. */
  async function renderSample(scene, opts) {
    const { seconds, intro, bitrate, onProgress, isCancelled } = opts;
    const frames = Math.round(seconds * FPS);
    const encoded = await encodeSegments(scene, [{ intro, frames }], bitrate,
      (p) => onProgress && onProgress(p * 0.95, 'encode'), isCancelled);
    const target = new Mp4Muxer.ArrayBufferTarget();
    await mux(target, 'in-memory', encoded, () => 0, frames, null, isCancelled);
    onProgress && onProgress(1, 'done');
    return new Blob([target.buffer], { type: 'video/mp4' });
  }

  /**
   * 최종 영상.
   * fileHandle 이 있으면 디스크에 바로 기록(대용량 안전), 없으면 메모리에 만든 뒤 Blob 반환.
   */
  async function renderFull(scene, opts) {
    const { minutes, intro, bitrate, fileHandle, onProgress, isCancelled } = opts;
    const totalFrames = Math.round(minutes * 60 * FPS);
    const loopFrames = LOOP * FPS;

    const segs = intro ? [{ intro: true, frames: loopFrames }, { intro: false, frames: loopFrames }]
                       : [{ intro: false, frames: loopFrames }];
    const encoded = await encodeSegments(scene, segs, bitrate,
      (p) => onProgress && onProgress(p * 0.6, 'encode'), isCancelled);
    const order = intro ? (k) => (k === 0 ? 0 : 1) : () => 0;
    const fastStart = { expectedVideoChunks: totalFrames + 10 };
    const muxProg = (p) => onProgress && onProgress(0.6 + p * 0.38, 'mux');

    // 저장 위치 스트림을 먼저 열어 본다. 휴대폰 등에서 막히면 메모리 방식으로 전환.
    let stream = null;
    if (fileHandle) {
      try { stream = await fileHandle.createWritable(); } catch (e) { stream = null; }
    }
    if (stream) {
      try {
        const target = new Mp4Muxer.FileSystemWritableFileStreamTarget(stream);
        await mux(target, fastStart, encoded, order, totalFrames, muxProg, isCancelled);
        onProgress && onProgress(0.99, 'save');
        await stream.close();
      } catch (e) {
        try { await stream.abort(); } catch (e2) { /* noop */ }
        throw e;
      }
      onProgress && onProgress(1, 'done');
      return null;
    }
    const target = new Mp4Muxer.ArrayBufferTarget();
    await mux(target, fastStart, encoded, order, totalFrames, muxProg, isCancelled);
    onProgress && onProgress(1, 'done');
    return new Blob([target.buffer], { type: 'video/mp4' });
  }

  global.StarEncoder = { isSupported, renderSample, renderFull, CancelledError };
})(window);
