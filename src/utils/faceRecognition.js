import * as faceapi from '@vladmandic/face-api';

let modelsLoaded = false;
let modelLoadingPromise = null;

/**
 * Load face-api.js neural network models from /models/face-api
 */
export async function loadFaceApiModels() {
  if (modelsLoaded) return true;
  if (modelLoadingPromise) return modelLoadingPromise;

  modelLoadingPromise = (async () => {
    try {
      const MODEL_URL = '/models/face-api';
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL)
      ]);
      modelsLoaded = true;
      return true;
    } catch (err) {
      console.error('Failed to load face-api models:', err);
      modelLoadingPromise = null;
      throw new Error('Could not load biometric face recognition models. Ensure /models/face-api files are accessible.');
    }
  })();

  return modelLoadingPromise;
}

/**
 * Detect a single face with landmarks, expressions, and 128-d descriptor
 */
export async function detectFace(inputElement) {
  await loadFaceApiModels();
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
  
  const detection = await faceapi
    .detectSingleFace(inputElement, options)
    .withFaceLandmarks()
    .withFaceExpressions()
    .withFaceDescriptor();

  return detection || null;
}

/**
 * Calculate Eye Aspect Ratio (EAR) for blink detection
 * EAR = (||p2 - p6|| + ||p3 - p5||) / (2 * ||p1 - p4||)
 */
function getEyeAspectRatio(eyePoints) {
  const p1 = eyePoints[0];
  const p2 = eyePoints[1];
  const p3 = eyePoints[2];
  const p4 = eyePoints[3];
  const p5 = eyePoints[4];
  const p6 = eyePoints[5];

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const vertical1 = dist(p2, p6);
  const vertical2 = dist(p3, p5);
  const horizontal = dist(p1, p4);

  if (horizontal === 0) return 0.3;
  return (vertical1 + vertical2) / (2.0 * horizontal);
}

/**
 * Check liveness challenge given a detection and challenge type:
 * Challenges: 'blink' | 'smile' | 'turn_left' | 'turn_right' | 'center'
 */
export function evaluateLiveness(detection, challenge) {
  if (!detection || !detection.landmarks) {
    return { passed: false, message: 'No face detected in frame' };
  }

  const landmarks = detection.landmarks;
  const leftEye = landmarks.getLeftEye();
  const rightEye = landmarks.getRightEye();
  const nose = landmarks.getNose();
  const jaw = landmarks.getJawOutline();
  const expressions = detection.expressions || {};

  switch (challenge) {
    case 'blink': {
      const leftEAR = getEyeAspectRatio(leftEye);
      const rightEAR = getEyeAspectRatio(rightEye);
      const avgEAR = (leftEAR + rightEAR) / 2;
      // Closed/blinking eyes EAR typically drops below ~0.27 with face-api 68-point landmarks
      const isBlinking = avgEAR < 0.27;
      return {
        passed: isBlinking,
        ear: avgEAR,
        message: isBlinking ? 'Blink detected!' : 'Please blink both eyes (close briefly)'
      };
    }

    case 'smile': {
      const happiness = expressions.happy || 0;
      const isSmiling = happiness > 0.45;
      return {
        passed: isSmiling,
        score: happiness,
        message: isSmiling ? 'Smile detected!' : 'Please smile for the camera'
      };
    }

    case 'turn_left': {
      // User turning head to their left (video mirrored or standard)
      const noseTip = nose[3];
      const leftCheek = jaw[0];
      const rightCheek = jaw[16];
      const totalWidth = rightCheek.x - leftCheek.x;
      const ratio = totalWidth > 0 ? (noseTip.x - leftCheek.x) / totalWidth : 0.5;
      const isLeft = ratio < 0.38;
      return {
        passed: isLeft,
        ratio,
        message: isLeft ? 'Turn detected!' : 'Slowly turn head slightly left'
      };
    }

    case 'turn_right': {
      const noseTip = nose[3];
      const leftCheek = jaw[0];
      const rightCheek = jaw[16];
      const totalWidth = rightCheek.x - leftCheek.x;
      const ratio = totalWidth > 0 ? (noseTip.x - leftCheek.x) / totalWidth : 0.5;
      const isRight = ratio > 0.62;
      return {
        passed: isRight,
        ratio,
        message: isRight ? 'Turn detected!' : 'Slowly turn head slightly right'
      };
    }

    case 'center':
    default: {
      const noseTip = nose[3];
      const leftCheek = jaw[0];
      const rightCheek = jaw[16];
      const totalWidth = rightCheek.x - leftCheek.x;
      const ratio = totalWidth > 0 ? (noseTip.x - leftCheek.x) / totalWidth : 0.5;
      const isCenter = ratio >= 0.40 && ratio <= 0.60;
      return {
        passed: isCenter,
        message: isCenter ? 'Face centered!' : 'Look directly at the camera'
      };
    }
  }
}

/**
 * Compare two face descriptors using Euclidean distance
 * vladmandic/face-api: distance < 0.55 indicates the same person
 */
export function compareFaceDescriptors(desc1, desc2, threshold = 0.55) {
  if (!desc1 || !desc2) return { match: false, distance: 1.0, confidence: 0 };
  const d1 = Array.isArray(desc1) ? desc1 : Object.values(desc1);
  const d2 = Array.isArray(desc2) ? desc2 : Object.values(desc2);

  if (d1.length !== 128 || d2.length !== 128) {
    return { match: false, distance: 1.0, confidence: 0 };
  }

  let sum = 0;
  for (let i = 0; i < 128; i++) {
    const diff = d1[i] - d2[i];
    sum += diff * diff;
  }
  const distance = Math.sqrt(sum);
  const match = distance <= threshold;
  const confidence = Math.max(0, Math.min(100, Math.round((1 - (distance / threshold) * 0.5) * 100)));

  return { match, distance, confidence };
}

/**
 * Capture video element frame into JPEG DataURL
 */
export function captureFrameSnapshot(videoElement, maxWidth = 320) {
  if (!videoElement || !videoElement.videoWidth) return null;
  const canvas = document.createElement('canvas');
  const scale = maxWidth / videoElement.videoWidth;
  canvas.width = maxWidth;
  canvas.height = videoElement.videoHeight * scale;

  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
