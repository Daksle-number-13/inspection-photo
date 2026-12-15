# 모듈 라이브러리

## CloudikeUploader (`cloudike-uploader.js`)

Cloudike 공유 폴더(공개 링크)에 파일을 업로드하는 ESM 모듈입니다. 앱(`js/main.js`)이 실제로 이 모듈을 사용합니다.

```javascript
import CloudikeUploader from './modules/cloudike-uploader.js';

const uploader = new CloudikeUploader({
  proxyUrl: 'https://corsproxy.io/?'   // CORS 프록시 접두어, '' = 미사용
});

// 단일 업로드
await uploader.uploadFile(file, 'https://app.cloudike.kr/public/QcO1RAb6o', '2026-12-15_라인A_P001', 'a.jpg');

// 다중 업로드 (동시 5개)
const r = await uploader.uploadMultiple(files, shareUrl, folderPath, {
  concurrency: 5,
  prepare: async f => f,                    // 전송 직전 변환(리사이즈 등)
  nameOf: (f, i) => `${i + 1}.jpg`,         // 저장 파일명 (기본: 타임스탬프_순번.확장자)
  onProgress: (done, total) => {}
});
// r = { succeeded, failed, total, errors: [{ index, file, error }] }
```

### 업로드 흐름
1. `apollo.cloudike.kr/graphql` `CreatePublicFile` 로 서명 URL 발급
2. 서명 URL로 `PUT` — 브라우저 CORS로 막히면 `proxyUrl + encodeURIComponent(서명URL)` 로 재시도
3. `confirmUrl` 호출로 업로드 확정

### 주의
- 공유 URL 끝 경로가 hash 로 쓰입니다 (`.../public/<hash>`).
- 프록시를 거치면 사진이 프록시 운영자 서버를 통과합니다. 사내 자료는 회사가 관리하는 프록시 사용을 권장합니다.
