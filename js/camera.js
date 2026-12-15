// 앱 내 카메라 (WebRTC) — 고해상도 촬영
let stream = null;
let imageCapture = null;

/** 카메라 시작 → 실제 해상도 {width, height} 반환 */
export async function start(video) {
  // 기기 지원 최대 해상도 요청 (ideal → 미지원 시 가능한 최대값으로 자동 조정)
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 4096 }, height: { ideal: 3072 } },
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  imageCapture = null;
  if ('ImageCapture' in window && track) {
    try { imageCapture = new ImageCapture(track); } catch (_) { imageCapture = null; }
  }
  // 연속 자동초점 (지원 기기)
  try {
    const caps = track.getCapabilities?.() || {};
    if (caps.focusMode?.includes('continuous')) {
      await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
    }
  } catch (_) {}

  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();
  const s = track.getSettings?.() || {};
  return { width: s.width, height: s.height };
}

export function stop(video) {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  imageCapture = null;
  if (video) video.srcObject = null;
}

export const isReady = video => !!(stream && video.videoWidth && video.videoHeight);

/** 센서 최대 해상도 정지 사진 (ImageCapture 지원 기기) */
async function takeHighRes() {
  if (!imageCapture) return null;
  try {
    const caps = await imageCapture.getPhotoCapabilities();
    const opt = {};
    if (caps.imageWidth?.max)  opt.imageWidth  = caps.imageWidth.max;
    if (caps.imageHeight?.max) opt.imageHeight = caps.imageHeight.max;
    const blob = await imageCapture.takePhoto(opt);
    return blob?.size ? blob : null;
  } catch (err) {
    console.warn('takePhoto 실패 → 영상 프레임 캡처로 대체:', err);
    return null;
  }
}

/** 영상 프레임 캡처 (미지원 기기용) */
function captureFrame(video) {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  return new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.95));
}

/** 촬영 → File */
export async function capture(video) {
  const blob = (await takeHighRes()) || (await captureFrame(video));
  if (!blob) throw new Error('이미지 생성 실패');
  return new File([blob], `photo_${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
}
