# 전용 업로드 프록시 설치 가이드 (Cloudflare Workers, 무료)

## 왜 필요한가
- 앱은 사진을 Cloudike 저장소에 브라우저에서 바로 올립니다. 저장소가 외부 사이트의 직접 전송을 막기 때문에(CORS), 중간에서 전달해 주는 프록시가 필요합니다.
- 기존에 쓰던 무료 프록시 corsproxy.io 는 무료 요금제를 개발용(localhost)으로만 허용합니다. 실제 배포 주소에서는 차단되어 업로드가 `Failed to fetch` 로 실패합니다.
- 회사 전용 프록시를 쓰면 검사 사진이 외부 업체 서버를 거치지 않습니다.

## 설치 (약 5분)
1. https://dash.cloudflare.com 에서 무료 가입 후 로그인합니다.
2. 왼쪽 메뉴 **Workers & Pages** → **Create** → **Create Worker**(Hello World 템플릿)를 선택합니다. 이름은 예: `inspection-photo-proxy` → **Deploy** 를 누릅니다.
3. **Edit code** 를 눌러 기존 코드를 전부 지우고, 이 폴더의 `cloudflare-worker.js` 내용을 붙여넣은 뒤 **Deploy** 를 누릅니다.
4. 화면에 표시되는 주소를 복사합니다. 예: `https://inspection-photo-proxy.<계정>.workers.dev`
5. 앱 → 설정 → 업로드 옵션 → **전송 프록시 주소** 에 아래처럼 `/?url=` 을 붙여 입력합니다.
   ```
   https://inspection-photo-proxy.<계정>.workers.dev/?url=
   ```
6. 현장 폰마다 한 번씩 입력해야 합니다. 한 대에서 입력한 뒤 **설정 내보내기**로 받은 파일을 다른 폰에서 **설정 불러오기** 하면 편합니다.

## 참고
- 앱 주소가 `https://daksle-number-13.github.io` 가 아니면 Worker → Settings → Variables 에 `ALLOWED_ORIGINS` 를 추가하고 앱 주소를 입력합니다. 여러 개는 쉼표로 구분합니다.
- 무료 한도는 하루 100,000 요청입니다(사진 1장 = 1요청). 현장 사용량으로는 충분할 것으로 추정합니다.
- 허용된 앱 주소에서 온 업로드(PUT)만 중계하므로, 외부에서 공개 프록시로 악용할 수 없습니다.
