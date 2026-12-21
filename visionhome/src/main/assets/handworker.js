// Seguimiento de manos en un hilo aparte (MediaPipe Tasks): asi la camara y el dibujo no se frenan mientras detecta.
let lm = null;
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    let why = '';
    try {
      importScripts(m.base + 'vision_bundle.js');
      const files = { wasmLoaderPath: m.base + 'wasm/vision_wasm_internal.js', wasmBinaryPath: m.base + 'wasm/vision_wasm_internal.wasm' };
      for (const delegate of ['GPU', 'CPU']) {
        try {
          lm = await Vision.HandLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: m.base + 'hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2,
            minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
          });
          self.postMessage({ type: 'ready', how: delegate });
          return;
        } catch (err) { why = String(err && err.message || err).slice(0, 80); }
      }
    } catch (err) { why = String(err && err.message || err).slice(0, 80); }
    self.postMessage({ type: 'fail', why });
  } else if (m.type === 'frame') {
    try {
      const r = lm.detectForVideo(m.bmp, m.ts);
      self.postMessage({ type: 'res', lm: r.landmarks || [] });
    } catch (err) { self.postMessage({ type: 'err', why: String(err && err.message || err).slice(0, 80) }); }
    finally { try { m.bmp.close(); } catch (e2) { /* nada */ } }
  }
};
