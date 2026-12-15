// 업로드 전 이미지 리사이즈 (화질 옵션)
const MAX_EDGE = { high: 3000, standard: 1920 };   // 긴 변 기준 px
const JPEG_Q = 0.9;

/**
 * 화질 옵션에 맞춰 이미지 축소. 원본이 이미 작거나 'original'이면 그대로 반환.
 * 축소 결과가 원본보다 크면 원본 유지.
 */
export async function prepareForUpload(file, quality) {
  const maxEdge = MAX_EDGE[quality];
  if (!maxEdge || !file.type.startsWith('image/') || file.type === 'image/gif') return file;

  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (_) {
    return file;   // 디코딩 불가 형식(HEIC 등) → 원본 업로드
  }
  try {
    const scale = maxEdge / Math.max(bmp.width, bmp.height);
    if (scale >= 1) return file;
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', JPEG_Q));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
  } finally {
    bmp.close?.();
  }
}
