/**
 * 검사 사진 등록 시스템 전용 업로드 프록시 (Cloudflare Workers)
 *
 * 앱 → (이 Worker) → Cloudike 저장소 서명 URL 로 PUT 을 중계합니다.
 * 브라우저가 저장소에 직접 PUT 하면 CORS 로 차단되기 때문에 필요합니다.
 *
 * 앱 설정 > 전송 프록시 주소:  https://<워커 이름>.<계정>.workers.dev/?url=
 *
 * 환경변수 (Worker > Settings > Variables, 선택):
 *   ALLOWED_ORIGINS  허용할 앱 주소(쉼표 구분). 기본값: https://daksle-number-13.github.io
 *
 * 보안: 허용된 앱 주소에서 온 PUT 요청만, 서명 URL(https)로만 중계합니다. (공개 프록시로 악용 방지)
 */
const DEFAULT_ORIGINS = 'https://daksle-number-13.github.io';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map(s => s.trim()).filter(Boolean);
    const originOk = allowed.includes(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin);

    const cors = {
      'Access-Control-Allow-Origin': originOk ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!originOk) return new Response('origin not allowed', { status: 403, headers: cors });
    if (request.method !== 'PUT') return new Response('method not allowed', { status: 405, headers: cors });

    let target;
    try {
      target = new URL(new URL(request.url).searchParams.get('url') || '');
    } catch (_) {
      return new Response('invalid url', { status: 400, headers: cors });
    }
    if (target.protocol !== 'https:' || !target.search) {
      return new Response('invalid target', { status: 400, headers: cors });
    }

    // 저장소(S3 호환)는 chunked 전송을 거부하므로 본문을 버퍼링해 Content-Length 를 붙여 전송
    const body = await request.arrayBuffer();
    const res = await fetch(target.toString(), {
      method: 'PUT',
      headers: { 'Content-Type': request.headers.get('Content-Type') || 'application/octet-stream' },
      body,
    });
    const text = res.ok ? null : (await res.text()).slice(0, 500);
    return new Response(text, { status: res.status, headers: cors });
  },
};
