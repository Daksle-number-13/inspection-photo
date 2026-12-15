# inspection-photo
검사 사진 자동 등록 시스템 — 현장에서 검사 사진을 촬영/선택해 Cloudike 공유 폴더에 `날짜_태그_제품_공정_불량/` 구조로 바로 업로드하는 PWA입니다. 빌드 없이 GitHub Pages 등 정적 호스팅으로 배포합니다.

## 구조
| 파일 | 역할 |
|---|---|
| `index.html` | 화면 (메인 / 완료 / 설정) |
| `daksle-tokens.css`, `style.css` | 디자인 토큰 · 스타일 |
| `js/main.js` | 진입점: 화면 렌더링, 이벤트, 업로드 흐름 |
| `js/store.js` | localStorage (폴더, 입력 이력, 앱 설정, 백업/복원) |
| `js/camera.js` | 앱 카메라 (최대 해상도, ImageCapture 고해상도 촬영) |
| `js/image.js` | 업로드 전 화질 옵션(리사이즈) |
| `js/util.js` | 공통 유틸 |
| `modules/cloudike-uploader.js` | Cloudike 업로드 모듈 (재사용 가능) |
| `sw.js`, `manifest.json` | PWA (오프라인 캐시, 홈 화면 설치) |
| `proxy/` | 전용 업로드 프록시(Cloudflare Worker) 코드 · 설치 가이드 |

## 버전 올릴 때
`js/main.js` 의 `APP_REV`, `index.html` 푸터 Rev, `sw.js` 의 `CACHE_NAME` 을 함께 갱신합니다.

## 로컬 실행
ES 모듈을 쓰므로 파일을 직접 열지 말고 간단한 서버로 띄웁니다: `python3 -m http.server` → http://localhost:8000
