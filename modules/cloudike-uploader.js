/**
 * Cloudike Uploader Module
 * Cloudike 공유 폴더(공개 링크)에 파일을 업로드하는 재사용 모듈 (ESM)
 *
 *   import CloudikeUploader from './modules/cloudike-uploader.js';
 *   const uploader = new CloudikeUploader({ proxyUrl: 'https://my-proxy.example/?url=' });
 *   await uploader.uploadFile(file, shareUrl, folderPath, fileName);
 *   const r = await uploader.uploadMultiple(files, shareUrl, folderPath, { concurrency: 5, onProgress });
 *
 * 업로드 흐름: GraphQL CreatePublicFile → 서명 URL PUT (CORS 차단 시 프록시 경유) → confirmUrl
 */

const DEFAULT_APOLLO = 'https://apollo.cloudike.kr/graphql';

/** 네트워크 오류(TypeError: Failed to fetch)는 1회 재시도 후 단계 설명이 붙은 오류로 변환 */
async function withRetry(fn, label) {
  try {
    return await fn();
  } catch (_) {
    await new Promise(r => setTimeout(r, 800));
    try {
      return await fn();
    } catch (err) {
      throw new Error(`${label} (${err.message})`);
    }
  }
}

export default class CloudikeUploader {
  /**
   * @param {Object}  [options]
   * @param {string}  [options.apolloUrl]  GraphQL 엔드포인트
   * @param {string}  [options.proxyUrl]   CORS 프록시 접두어. 뒤에 encodeURIComponent(서명URL)이 붙음.
   *                                       빈 문자열이면 프록시 미사용(직접 전송만).
   */
  constructor(options = {}) {
    this.apolloUrl = options.apolloUrl || DEFAULT_APOLLO;
    this.proxyUrl = options.proxyUrl ?? '';
  }

  /** 공유 URL에서 hash 추출 (https://app.cloudike.kr/public/QcO1RAb6o → QcO1RAb6o) */
  static extractHash(shareUrl) {
    const url = new URL(String(shareUrl).trim());
    return url.pathname.split('/').filter(Boolean).pop();
  }

  /** 서명 URL 파라미터의 content-type (불일치 시 403이므로 그대로 맞춤) */
  static extractContentType(uploadUrl, fallback = 'image/jpeg') {
    try {
      const p = new URL(uploadUrl).searchParams;
      const t = p.get('content-type') || p.get('Content-Type');
      return t ? decodeURIComponent(t) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  /** 업로드 URL 발급 */
  async createPublicFile(hash, filePath, size) {
    const res = await withRetry(() => fetch(this.apolloUrl + '?o=CreatePublicFile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operationName: 'CreatePublicFile',
        variables: { input: { hash, path: filePath, size, overwrite: true, multipart: false } },
        query: `mutation CreatePublicFile($input: CreateFileInput!) {
          createPublicFile(input: $input) { url confirmUrl }
        }`
      })
    }), '업로드 URL 발급(Cloudike 연결) 실패');
    const data = await res.json().catch(() => ({}));
    const out = data?.data?.createPublicFile;
    if (!out?.url) {
      const msg = data?.errors?.[0]?.message || `HTTP ${res.status}`;
      throw new Error(`업로드 URL 생성 실패: ${msg}`);
    }
    return { uploadUrl: out.url, confirmUrl: out.confirmUrl };
  }

  /** 서명 URL로 PUT (직접 → CORS 등 네트워크 오류 시 프록시) */
  async put(uploadUrl, file) {
    const init = {
      method: 'PUT',
      headers: { 'Content-Type': CloudikeUploader.extractContentType(uploadUrl, file.type || 'image/jpeg') },
      body: file
    };
    try {
      return await fetch(uploadUrl, init);
    } catch (_) {
      // 브라우저 직접 전송이 CORS로 차단됨 → 프록시 경유
    }
    if (!this.proxyUrl) {
      throw new Error('파일 전송 실패: 저장소가 직접 전송을 차단(CORS)했습니다. 설정 > 전송 프록시 주소를 지정하세요');
    }
    let host = this.proxyUrl;
    try { host = new URL(this.proxyUrl).host; } catch (_) {}
    const res = await withRetry(
      () => fetch(this.proxyUrl + encodeURIComponent(uploadUrl), init),
      `파일 전송 실패: 직접 전송 차단(CORS) 후 프록시(${host}) 연결도 실패 — 프록시가 요청을 거부했을 수 있습니다`
    );
    if (!res.ok) throw new Error(`파일 전송 실패: 프록시(${host}) 응답 HTTP ${res.status}`);
    return res;
  }

  /** 단일 파일 업로드 → 저장 경로 반환 */
  async uploadFile(file, shareUrl, folderPath, fileName) {
    const hash = CloudikeUploader.extractHash(shareUrl);
    const filePath = `/${folderPath}/${fileName}`;
    const { uploadUrl, confirmUrl } = await this.createPublicFile(hash, filePath, file.size);

    const res = await this.put(uploadUrl, file);
    if (!res.ok) throw new Error(`파일 전송 실패: HTTP ${res.status}`);

    // 업로드 확정 (실패해도 파일 자체는 저장되어 있는 경우가 많아 오류로 보지 않음 — 확인 필요)
    if (confirmUrl) await fetch(confirmUrl).catch(() => {});
    return filePath;
  }

  /**
   * 다중 업로드 (동시 실행 수 제한)
   * @param {File[]} files
   * @param {Object} [opt]
   * @param {number} [opt.concurrency=5]
   * @param {(file: File, index: number) => string} [opt.nameOf]  저장 파일명 생성
   * @param {(file: File) => Promise<File>|File} [opt.prepare]  전송 직전 변환(리사이즈 등). 1장씩 처리해 메모리 절약
   * @param {(done: number, total: number) => void} [opt.onProgress]
   * @returns {Promise<{succeeded:number, failed:number, total:number, errors:{index:number,file:File,error:Error}[]}>}
   */
  async uploadMultiple(files, shareUrl, folderPath, opt = {}) {
    const { concurrency = 5, onProgress, prepare } = opt;
    const ts = Date.now();
    const nameOf = opt.nameOf || ((f, i) =>
      `${ts}_${String(i + 1).padStart(3, '0')}.${(f.name.split('.').pop() || 'jpg').toLowerCase()}`);

    const list = Array.from(files);
    const total = list.length;
    const errors = [];
    let next = 0, done = 0;

    const worker = async () => {
      while (next < total) {
        const i = next++;
        try {
          const f = prepare ? await prepare(list[i]) : list[i];
          await this.uploadFile(f, shareUrl, folderPath, nameOf(f, i));
        } catch (error) {
          errors.push({ index: i, file: list[i], error });
        }
        onProgress?.(++done, total);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
    errors.sort((a, b) => a.index - b.index);
    return { succeeded: total - errors.length, failed: errors.length, total, errors };
  }
}
