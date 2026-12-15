import { LIVENESS_CHECKIN_PLUGIN } from './config';

export interface LivenessPhotoStampMeta {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  branchName?: string;
}

/**
 * Generates the self-contained HTML/JS page run inside WebView for real-time
 * face detection and eye-blink liveness verification using MediaPipe FaceLandmarker.
 *
 * Photo capture ONLY fires after:
 *   1. A single human face is actively tracked in frame, AND
 *   2. Eyes are observed open -> closed (blink) -> reopened.
 */
export function buildLivenessDetectorHtml(
  meta: LivenessPhotoStampMeta = {}
): string {
  const openThresh = LIVENESS_CHECKIN_PLUGIN.eyeOpenThreshold;
  const closedThresh = LIVENESS_CHECKIN_PLUGIN.eyeClosedThreshold;
  const minOpenFrames = LIVENESS_CHECKIN_PLUGIN.minOpenFramesBeforeBlink;
  const quality = LIVENESS_CHECKIN_PLUGIN.captureQuality;
  const serializedMeta = JSON.stringify({
    latitude: typeof meta.latitude === 'number' ? meta.latitude : null,
    longitude: typeof meta.longitude === 'number' ? meta.longitude : null,
    accuracyMeters:
      typeof meta.accuracyMeters === 'number' ? meta.accuracyMeters : null,
    branchName: meta.branchName || null,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000000;
    }
    video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform: scaleX(-1);
    }
    canvas { display: none; }
  </style>
</head>
<body>
  <video id="video" autoplay playsinline muted></video>
  <canvas id="canvas"></canvas>

  <script type="module">
    import {
      FaceLandmarker,
      FilesetResolver,
    } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');

    const OPEN_THRESHOLD = ${openThresh};
    const CLOSED_THRESHOLD = ${closedThresh};
    const MIN_OPEN_FRAMES = ${minOpenFrames};
    const JPEG_QUALITY = ${quality};
    const STAMP_META = ${serializedMeta};

    let faceLandmarker = null;
    let stream = null;
    let running = true;
    let lastVideoTime = -1;

    // Liveness state machine: WAIT_OPEN -> WAIT_BLINK -> WAIT_REOPEN -> DONE
    let blinkState = 'WAIT_OPEN';
    let openFrames = 0;
    let closedFrames = 0;
    let lastStatusKey = '';

    function send(payload) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }

    function sendStatus(key, faceDetected, state, message, leftScore, rightScore) {
      if (key === lastStatusKey && state !== 'WAIT_BLINK') return;
      lastStatusKey = key;
      send({
        type: 'status',
        faceDetected,
        blinkState: state,
        message,
        leftScore: typeof leftScore === 'number' ? Number(leftScore.toFixed(2)) : null,
        rightScore: typeof rightScore === 'number' ? Number(rightScore.toFixed(2)) : null,
      });
    }

    function resetState() {
      blinkState = 'WAIT_OPEN';
      openFrames = 0;
      closedFrames = 0;
    }

    function formatCaptureTimestamp(date) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(date.getDate()).padStart(2, '0');
      const month = months[date.getMonth()];
      const year = date.getFullYear();
      const hours = String(date.getHours()).padStart(2, '0');
      const mins = String(date.getMinutes()).padStart(2, '0');
      const secs = String(date.getSeconds()).padStart(2, '0');

      const offsetMinutes = -date.getTimezoneOffset();
      const sign = offsetMinutes >= 0 ? '+' : '-';
      const absOffset = Math.abs(offsetMinutes);
      const offH = String(Math.floor(absOffset / 60)).padStart(2, '0');
      const offM = String(absOffset % 60).padStart(2, '0');

      return day + ' ' + month + ' ' + year + ', ' + hours + ':' + mins + ':' + secs + ' (UTC' + sign + offH + ':' + offM + ')';
    }

    function drawCaptureStamp(context, vw, vh) {
      const lines = [];
      lines.push('Date/Time: ' + formatCaptureTimestamp(new Date()));

      if (typeof STAMP_META.latitude === 'number' && typeof STAMP_META.longitude === 'number') {
        const latStr = STAMP_META.latitude.toFixed(6);
        const lngStr = STAMP_META.longitude.toFixed(6);
        const accStr =
          typeof STAMP_META.accuracyMeters === 'number'
            ? ' (±' + Math.round(STAMP_META.accuracyMeters) + ' m)'
            : '';
        lines.push('GPS: ' + latStr + ', ' + lngStr + accStr);
      } else {
        lines.push('GPS: Unavailable');
      }

      if (STAMP_META.branchName) {
        lines.push('Site: ' + STAMP_META.branchName);
      }

      const fontSize = Math.max(12, Math.round(vw * 0.025));
      const padX = Math.max(12, Math.round(vw * 0.025));
      const padY = Math.max(8, Math.round(vh * 0.018));
      const lineHeight = Math.round(fontSize * 1.4);
      const bannerHeight = padY * 2 + lines.length * lineHeight;
      const bannerY = vh - bannerHeight;

      context.save();
      context.fillStyle = 'rgba(0, 0, 0, 0.68)';
      context.fillRect(0, bannerY, vw, bannerHeight);

      context.fillStyle = '#eb0505';
      context.fillRect(0, bannerY, vw, Math.max(2, Math.round(vh * 0.005)));

      context.font = '600 ' + fontSize + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      context.fillStyle = '#ffffff';
      context.textBaseline = 'top';

      const maxTextWidth = vw - padX * 2;
      for (let i = 0; i < lines.length; i++) {
        const textY = bannerY + padY + i * lineHeight;
        context.fillText(lines[i], padX, textY, maxTextWidth);
      }
      context.restore();
    }

    function captureFrame() {
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      canvas.width = vw;
      canvas.height = vh;
      ctx.save();
      ctx.translate(vw, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, vw, vh);
      ctx.restore();
      drawCaptureStamp(ctx, vw, vh);
      const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      running = false;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      send({ type: 'verified', dataUrl });
    }

    function getCategoryScore(categories, name) {
      for (let i = 0; i < categories.length; i++) {
        if (categories[i].categoryName === name) {
          return categories[i].score;
        }
      }
      return 0;
    }

    function detectLoop() {
      if (!running) return;

      if (faceLandmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const result = faceLandmarker.detectForVideo(video, performance.now());

        const hasFace =
          Array.isArray(result.faceLandmarks) &&
          result.faceLandmarks.length === 1 &&
          Array.isArray(result.faceBlendshapes) &&
          result.faceBlendshapes.length > 0;

        if (!hasFace) {
          resetState();
          sendStatus(
            'no_face',
            false,
            'NO_FACE',
            'No face detected — position your face in the oval'
          );
        } else {
          const landmarks = result.faceLandmarks[0];
          const nose = landmarks[1];
          const centered =
            nose &&
            nose.x > 0.2 &&
            nose.x < 0.8 &&
            nose.y > 0.15 &&
            nose.y < 0.85;

          if (!centered) {
            resetState();
            sendStatus(
              'off_center',
              false,
              'NO_FACE',
              'Center your face inside the oval frame'
            );
          } else {
            const categories = result.faceBlendshapes[0].categories;
            const leftBlink = getCategoryScore(categories, 'eyeBlinkLeft');
            const rightBlink = getCategoryScore(categories, 'eyeBlinkRight');
            const bothOpen = leftBlink < OPEN_THRESHOLD && rightBlink < OPEN_THRESHOLD;
            const bothClosed = leftBlink > CLOSED_THRESHOLD && rightBlink > CLOSED_THRESHOLD;

            if (blinkState === 'WAIT_OPEN') {
              if (bothOpen) {
                openFrames += 1;
                if (openFrames >= MIN_OPEN_FRAMES) {
                  blinkState = 'WAIT_BLINK';
                  sendStatus(
                    'wait_blink',
                    true,
                    'WAIT_BLINK',
                    'Face detected — Blink both eyes now!',
                    leftBlink,
                    rightBlink
                  );
                } else {
                  sendStatus(
                    'hold_open',
                    true,
                    'WAIT_OPEN',
                    'Face detected — Look at the camera...',
                    leftBlink,
                    rightBlink
                  );
                }
              } else {
                openFrames = 0;
                sendStatus(
                  'open_eyes',
                  true,
                  'WAIT_OPEN',
                  'Open both eyes to start verification',
                  leftBlink,
                  rightBlink
                );
              }
            } else if (blinkState === 'WAIT_BLINK') {
              if (bothClosed) {
                closedFrames += 1;
                blinkState = 'WAIT_REOPEN';
                sendStatus(
                  'blink_closed',
                  true,
                  'WAIT_REOPEN',
                  'Blink detected — Open eyes to capture...',
                  leftBlink,
                  rightBlink
                );
              } else {
                sendStatus(
                  'wait_blink',
                  true,
                  'WAIT_BLINK',
                  'Face detected — Blink both eyes now!',
                  leftBlink,
                  rightBlink
                );
              }
            } else if (blinkState === 'WAIT_REOPEN') {
              if (bothOpen) {
                blinkState = 'DONE';
                sendStatus(
                  'done',
                  true,
                  'DONE',
                  'Blink verified! Capturing photo...',
                  leftBlink,
                  rightBlink
                );
                captureFrame();
                return;
              }
            }
          }
        }
      }

      requestAnimationFrame(detectLoop);
    }

    async function init() {
      try {
        sendStatus('init_cam', false, 'LOADING', 'Starting front camera...');
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        video.srcObject = stream;
        await video.play();

        sendStatus('init_model', false, 'LOADING', 'Loading face & blink AI model...');
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
        );
        faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'GPU',
          },
          outputFaceBlendshapes: true,
          runningMode: 'VIDEO',
          numFaces: 1,
        });

        sendStatus('ready', false, 'NO_FACE', 'Look into the oval frame');
        requestAnimationFrame(detectLoop);
      } catch (err) {
        send({
          type: 'error',
          message:
            (err && err.message) ||
            'Failed to start live face & blink detection.',
        });
      }
    }

    init();
  </script>
</body>
</html>`;
}
