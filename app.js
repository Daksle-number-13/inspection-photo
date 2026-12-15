'use strict';

const APP_REV = 'r1.3'; // ← 빌드 배포 시 r2, r3... 순으로 올릴 것

// ═══════════════════════════════════════
// 상수 & localStorage 키
// ═══════════════════════════════════════
const LS_FOLDERS  = 'ip_folders';   // [{tag, url}, ...]
const LS_HIST_PRODUCT = 'ip_hist_product'; // [string, ...]
const LS_HIST_PROCESS = 'ip_hist_process';
const LS_HIST_DEFECT  = 'ip_hist_defect';

// ═══════════════════════════════════════
// 유틸
// ═══════════════════════════════════════
const $ = id => document.getElementById(id);

function loadJSON(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function saveJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

/** 오늘 날짜 YYYY-MM-DD (기기 로컬 시간 기준 — UTC 변환 시 00~09시에 전날로 찍히는 문제 방지) */
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 파일명에 쓸 수 없는 문자 제거 */
function safe(str) {
  return (str || '').replace(/[\/\\:*?"<>|]/g, '_').trim() || '미입력';
}

// ═══════════════════════════════════════
// 화면 전환
// ═══════════════════════════════════════
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
}

// ═══════════════════════════════════════
// 업로드 폴더 (설정)
// ═══════════════════════════════════════
function getFolders() { return loadJSON(LS_FOLDERS); }

/** 폴더 식별 키 (index 대신 사용 — 폴더 삭제 시 선택이 다른 폴더로 바뀌는 문제 방지) */
function folderKey(f) { return `${f.tag}\u0001${f.url}`; }
function saveFolders(list) { saveJSON(LS_FOLDERS, list); }

// ── 설정 내보내기 ──
function exportSettings() {
  const settings = {
    folders: getFolders(),
    histProduct: loadJSON(LS_HIST_PRODUCT),
    histProcess: loadJSON(LS_HIST_PROCESS),
    histDefect: loadJSON(LS_HIST_DEFECT),
    exportDate: new Date().toISOString()
  };

  const json = JSON.stringify(settings, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `inspection-photo-settings_${todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showStatus('✓ 설정이 다운로드되었습니다', 'success');
}

// ── 설정 가져오기 ──
function importSettings(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const settings = JSON.parse(e.target.result);

      saveFolders(settings.folders || []);
      saveJSON(LS_HIST_PRODUCT, settings.histProduct || []);
      saveJSON(LS_HIST_PROCESS, settings.histProcess || []);
      saveJSON(LS_HIST_DEFECT, settings.histDefect || []);

      renderFolderList();
      renderFolderDropdown();
      renderAllHist();

      showStatus('✓ 설정이 복원되었습니다', 'success');
    } catch (err) {
      showStatus('✕ 설정 파일 읽기 실패: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

function renderFolderList() {
  const list = getFolders();
  const ul = $('folder-list');
  if (list.length === 0) {
    ul.innerHTML = '<li class="empty-msg">등록된 폴더가 없습니다</li>';
    return;
  }
  ul.innerHTML = list.map((f, i) => `
    <li class="folder-item">
      <div class="folder-item-info">
        <div class="folder-tag">🏷️ ${escHtml(f.tag)}</div>
        <div class="folder-url">${escHtml(f.url)}</div>
      </div>
      <button class="btn-del-folder" data-index="${i}" aria-label="삭제">🗑️</button>
    </li>
  `).join('');
  ul.querySelectorAll('.btn-del-folder').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.index, 10);
      const folders = getFolders();
      folders.splice(idx, 1);
      saveFolders(folders);
      renderFolderList();
      renderFolderDropdown();
    });
  });
}

function renderFolderDropdown() {
  const sel = $('select-folder');
  const prev = sel.value;
  const list = getFolders();
  sel.innerHTML = '<option value="">— 폴더 선택 —</option>' +
    list.map(f => `<option value="${escHtml(folderKey(f))}">${escHtml(f.tag)}</option>`).join('');
  // 이전 선택 유지 (삭제된 폴더였으면 미선택으로)
  sel.value = list.some(f => folderKey(f) === prev) ? prev : '';
}

// ═══════════════════════════════════════
// 이력 드롭다운
// ═══════════════════════════════════════
const HIST_CONFIG = [
  { key: LS_HIST_PRODUCT, inputId: 'input-product', histId: 'hist-product', tagsId: 'hist-product-tags' },
  { key: LS_HIST_PROCESS, inputId: 'input-process', histId: 'hist-process', tagsId: 'hist-process-tags' },
  { key: LS_HIST_DEFECT,  inputId: 'input-defect',  histId: 'hist-defect',  tagsId: 'hist-defect-tags'  },
];

function renderHistDropdown(cfg) {
  const hist = loadJSON(cfg.key);
  const sel = $(cfg.histId);
  sel.innerHTML = '<option value="">이력</option>' +
    hist.map(v => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join('');
}

function renderHistTags(cfg) {
  const hist = loadJSON(cfg.key);
  const container = $(cfg.tagsId);
  container.innerHTML = hist.map(v => `
    <span class="tag-item" data-val="${escHtml(v)}">
      ${escHtml(v)}
      <button class="tag-del" data-key="${cfg.key}" data-val="${escHtml(v)}" title="삭제">×</button>
    </span>
  `).join('');

  // 태그 클릭 → 입력창에 값 입력
  container.querySelectorAll('.tag-item').forEach(tag => {
    tag.addEventListener('click', e => {
      if (e.target.classList.contains('tag-del')) return;
      $(cfg.inputId).value = tag.dataset.val;
    });
  });

  // 삭제 버튼
  container.querySelectorAll('.tag-del').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const key = btn.dataset.key;
      const val = btn.dataset.val;
      const hist = loadJSON(key);
      saveJSON(key, hist.filter(v => v !== val));
      renderAllHist();
    });
  });
}

function renderAllHist() {
  HIST_CONFIG.forEach(cfg => {
    renderHistDropdown(cfg);
    renderHistTags(cfg);
  });
}

/** 입력값을 이력에 추가 (중복 제거, 최신 순 최대 20개) */
function addToHist(key, value) {
  if (!value) return;
  let hist = loadJSON(key);
  hist = [value, ...hist.filter(v => v !== value)].slice(0, 20);
  saveJSON(key, hist);
}

// ═══════════════════════════════════════
// 사진 선택 & 미리보기 (다중)
// ═══════════════════════════════════════
let selectedFiles = [];
let isCameraMode = false;
let mediaStream = null;
let imageCapture = null;   // ImageCapture API (지원 기기: 센서 최대 해상도 정지 사진)

function addFiles(fileList) {
  Array.from(fileList).forEach(f => selectedFiles.push(f));
  renderPreviews();
}

// ── WebRTC 카메라 시작 ──
async function startCamera() {
  try {
    // 기기가 지원하는 최대 해상도로 요청 (ideal → 미지원 시 브라우저가 가능한 최대값으로 낮춤)
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 4096 }, height: { ideal: 3072 } },
      audio: false
    });
    const track = mediaStream.getVideoTracks()[0];
    imageCapture = null;
    if ('ImageCapture' in window && track) {
      try { imageCapture = new ImageCapture(track); } catch (_) { imageCapture = null; }
    }
    // 연속 초점 지원 기기는 자동 초점 활성화
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.focusMode && caps.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      }
    } catch (_) {}

    const video = $('preview-video');
    video.srcObject = mediaStream;
    video.setAttribute('playsinline', '');   // iOS 전체화면 전환 방지
    video.muted = true;
    await video.play();
    isCameraMode = true;
    updatePhotoMode();
    const st = track.getSettings ? track.getSettings() : {};
    const res = st.width && st.height ? ` (${st.width}×${st.height})` : '';
    showStatus(`카메라가 준비되었습니다${res}`, 'success');
  } catch (err) {
    showStatus('카메라 접근 실패: ' + err.message, 'error');
    console.error('Camera error:', err);
  }
}

// ── 카메라 종료 ──
function stopCamera() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  imageCapture = null;
}

// ── 고해상도 정지 사진 (ImageCapture.takePhoto) ──
async function takeHighResPhoto() {
  if (!imageCapture) return null;
  try {
    const caps = await imageCapture.getPhotoCapabilities();
    const settings = {};
    if (caps.imageWidth && caps.imageWidth.max)  settings.imageWidth  = caps.imageWidth.max;
    if (caps.imageHeight && caps.imageHeight.max) settings.imageHeight = caps.imageHeight.max;
    const blob = await imageCapture.takePhoto(settings);
    return blob && blob.size ? blob : null;
  } catch (err) {
    console.warn('takePhoto 실패 → 영상 프레임 캡처로 대체:', err);
    return null;
  }
}

// ── 영상 프레임 캡처 (Canvas, takePhoto 미지원 기기용) ──
function captureFrame(video) {
  return new Promise(resolve => {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(resolve, 'image/jpeg', 0.95);
  });
}

// ── 사진 촬영 ──
let capturing = false;
async function capturePhoto() {
  const video = $('preview-video');
  if (!video.videoWidth || !video.videoHeight) {
    showStatus('카메라 준비 중입니다. 잠시 기다려주세요.', 'error');
    return;
  }
  if (capturing) return;
  capturing = true;
  const btn = $('btn-capture');
  btn.disabled = true;
  showStatus('촬영 중...', 'loading');

  try {
    const blob = (await takeHighResPhoto()) || (await captureFrame(video));
    if (!blob) throw new Error('이미지 생성 실패');

    const fileName = `photo_${Date.now()}.jpg`;
    const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
    selectedFiles.push(file);
    renderPreviews();

    // 갤러리에 다운로드로 저장
    downloadPhoto(blob, fileName);

    showStatus(`${selectedFiles.length}장 촬영됨 (${(blob.size / 1024 / 1024).toFixed(1)}MB)`, 'success');
  } catch (err) {
    showStatus('촬영 실패: ' + err.message, 'error');
  } finally {
    capturing = false;
    btn.disabled = false;
  }
}

// ── 갤러리에 저장 (다운로드) ──
function downloadPhoto(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function updatePhotoMode() {
  const normalMode = $('photo-mode-normal');
  const cameraMode = $('photo-mode-camera');
  if (isCameraMode) {
    normalMode.style.display = 'none';
    cameraMode.style.display = 'flex';
  } else {
    normalMode.style.display = 'flex';
    cameraMode.style.display = 'none';
  }
}

function renderPreviews() {
  const area = $('preview-area');
  if (selectedFiles.length === 0) {
    area.innerHTML = '<span class="preview-placeholder">💡 사진을 촬영하거나 갤러리에서 선택하세요<br><span style="font-size: 12px; color: #999; margin-top: 8px; display: block;">JPG, PNG 지원 | 다중 선택 가능</span></span>';
    return;
  }
  area.innerHTML = `
    <div class="preview-header">
      <span>${selectedFiles.length}장 선택됨</span>
      <button class="btn-clear-all" id="btn-clear-all">전체 삭제</button>
    </div>
    <div class="preview-grid" id="preview-grid"></div>
  `;
  $('btn-clear-all').addEventListener('click', () => {
    selectedFiles = [];
    renderPreviews();
  });
  selectedFiles.forEach((f, i) => {
    const thumb = document.createElement('div');
    thumb.className = 'preview-thumb';
    thumb.innerHTML = `<button class="thumb-del" type="button">×</button>`;
    $('preview-grid').appendChild(thumb);
    thumb.querySelector('.thumb-del').addEventListener('click', e => {
      e.stopPropagation();
      const idx = selectedFiles.indexOf(f);
      if (idx !== -1) selectedFiles.splice(idx, 1);
      renderPreviews();
    });
    const reader = new FileReader();
    reader.onload = e => {
      const img = document.createElement('img');
      img.src = e.target.result;
      img.alt = `사진 ${i + 1}`;
      thumb.insertBefore(img, thumb.firstChild);
    };
    reader.readAsDataURL(f);
  });
}

// ═══════════════════════════════════════
// Cloudike 업로드
// ═══════════════════════════════════════
async function uploadToCloudike(file, shareUrl, folderName, fileName) {
  // 공유 URL에서 hash 추출
  // 예: https://app.cloudike.kr/public/QcO1RAb6o → hash = QcO1RAb6o
  const url = new URL(shareUrl.trim());
  const hash = url.pathname.split('/').filter(Boolean).pop();
  const filePath = '/' + folderName + '/' + fileName;

  // ── 1단계: 업로드 URL 발급 (GraphQL CreatePublicFile) ──
  const APOLLO = 'https://apollo.cloudike.kr/graphql';
  const createRes = await fetch(APOLLO + '?o=CreatePublicFile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operationName: 'CreatePublicFile',
      variables: {
        input: { hash, path: filePath, size: file.size, overwrite: true, multipart: false }
      },
      query: `mutation CreatePublicFile($input: CreateFileInput!) {
        createPublicFile(input: $input) { url confirmUrl }
      }`
    })
  });

  const createData = await createRes.json();
  const uploadUrl  = createData?.data?.createPublicFile?.url;
  const confirmUrl = createData?.data?.createPublicFile?.confirmUrl;

  if (!uploadUrl) {
    const msg = createData?.errors?.[0]?.message || JSON.stringify(createData).slice(0, 120);
    throw new Error(`업로드 URL 생성 실패: ${msg}`);
  }

  // ── 2단계: 서명된 URL로 파일 PUT 전송 ──
  // 서명된 URL 파라미터에서 content-type 읽기 (불일치 시 403)
  let contentType = file.type || 'image/jpeg';
  try {
    const signedType = new URL(uploadUrl).searchParams.get('content-type') ||
                       new URL(uploadUrl).searchParams.get('Content-Type');
    if (signedType) contentType = decodeURIComponent(signedType);
  } catch (_) {}

  // 직접 PUT 시도 → CORS 차단 시 프록시로 fallback
  let putRes;
  try {
    putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: file
    });
  } catch (_) {
    // CORS 차단: corsproxy.io 경유
    const proxyUrl = 'https://corsproxy.io/?' + encodeURIComponent(uploadUrl);
    putRes = await fetch(proxyUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: file
    });
  }

  if (!putRes.ok) {
    throw new Error(`파일 전송 실패: HTTP ${putRes.status}`);
  }

  // ── 3단계: 업로드 확정 (기다리지 않음) ──
  if (confirmUrl) {
    fetch(confirmUrl, { method: 'GET' }).catch(() => {});
  }

  return filePath;
}

// ═══════════════════════════════════════
// 업로드 실행
// ═══════════════════════════════════════
async function handleUpload() {
  // 유효성 검사
  const folderSel = $('select-folder').value;
  if (folderSel === '') { showStatus('업로드 폴더를 선택하세요.', 'error'); return; }
  if (selectedFiles.length === 0) { showStatus('사진을 먼저 선택하거나 촬영하세요.', 'error'); return; }

  const folders = getFolders();
  const folder = folders.find(f => folderKey(f) === folderSel);
  if (!folder) { showStatus('폴더 정보를 찾을 수 없습니다.', 'error'); return; }

  const date    = $('input-date').value || todayStr();
  const product = $('input-product').value.trim();
  const process = $('input-process').value.trim();
  const defect  = $('input-defect').value.trim();

  const folderName = `${safe(date)}_${safe(folder.tag)}_${safe(product)}_${safe(process)}_${safe(defect)}`;

  const btn = $('btn-upload');
  btn.disabled = true;

  const files = selectedFiles.slice();
  const total = files.length;
  const failed = [];   // { file, msg }
  let done = 0;
  const batchTs = Date.now();

  showStatus(`⏳ 업로드 중... (0/${total})`, 'loading');

  // 동시 업로드 최대 5개 (전체 동시 전송 시 실패 증가 방지)
  const CONCURRENCY = 5;
  let next = 0;
  async function worker() {
    while (next < total) {
      const i = next++;
      const file = files[i];
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const fileName = `${batchTs}_${String(i + 1).padStart(3, '0')}.${ext}`;
      try {
        await uploadToCloudike(file, folder.url, folderName, fileName);
      } catch (err) {
        failed.push({ file, msg: `${i + 1}번: ${err.message}` });
      }
      done++;
      showStatus(`⏳ 업로드 중... (${done}/${total})`, 'loading');
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
  } finally {
    btn.disabled = false;
  }

  const succeeded = total - failed.length;

  if (failed.length === 0) {
    selectedFiles = [];
    renderPreviews();
    addToHist(LS_HIST_PRODUCT, product);
    addToHist(LS_HIST_PROCESS, process);
    addToHist(LS_HIST_DEFECT,  defect);
    renderAllHist();
    $('done-filename').innerHTML = `
      <strong>${total}장</strong> 완료<br>
      📁 <code>${escHtml(folderName)}/</code>
    `;
    showStatus('✓ 업로드 완료!', 'success');
    setTimeout(() => showScreen('screen-done'), 500);
  } else {
    // 성공한 사진은 목록에서 제거 → 다시 업로드 시 실패분만 재전송 (중복 방지)
    const failedSet = new Set(failed.map(f => f.file));
    selectedFiles = selectedFiles.filter(f => failedSet.has(f));
    renderPreviews();
    const head = succeeded > 0 ? `⚠️ ${succeeded}/${total}장 완료.` : '❌ 업로드 실패.';
    showStatus(`${head} 실패 ${failed.length}장이 남아 있습니다. [업로드]를 다시 누르면 실패분만 재전송합니다. (${escHtml(failed[0].msg)})`, 'error');
  }
}

function showStatus(msg, type = '') {
  const el = $('upload-status');

  // 로더 아이콘 추가
  let content = msg;
  if (type === 'loading') {
    content = '<span class="loader"></span> ' + msg;
  } else if (type === 'success') {
    content = '✓ ' + msg;
  } else if (type === 'error') {
    content = '✕ ' + msg;
  }

  el.innerHTML = content;
  el.className = 'upload-status ' + type;
  el.style.display = 'block';
}

// ═══════════════════════════════════════
// XSS 방지용 이스케이프
// ═══════════════════════════════════════
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ═══════════════════════════════════════
// 초기화
// ═══════════════════════════════════════
function init() {
  // 오늘 날짜 자동 입력
  $('input-date').value = todayStr();

  // 폴더 렌더링
  renderFolderList();
  renderFolderDropdown();

  // 이력 렌더링
  renderAllHist();

  // ── 이력 셀렉트 → 입력창 연동 ──
  HIST_CONFIG.forEach(cfg => {
    $(cfg.histId).addEventListener('change', e => {
      if (e.target.value) $(cfg.inputId).value = e.target.value;
      e.target.value = '';
    });
  });

  // ── 촬영 시작 버튼 (WebRTC 카메라 시작) ──
  $('btn-camera').addEventListener('click', startCamera);

  // ── 촬영 버튼 ──
  if ($('btn-capture')) {
    $('btn-capture').addEventListener('click', capturePhoto);
  }

  // ── 촬영 완료 버튼 ──
  if ($('btn-camera-done')) {
    $('btn-camera-done').addEventListener('click', () => {
      stopCamera();
      isCameraMode = false;
      updatePhotoMode();
      $('upload-status').style.display = 'none';
    });
  }

  // ── 갤러리 버튼 (여러 장 동시 선택) ──
  $('btn-gallery').addEventListener('click', () => {
    isCameraMode = false; // 갤러리 선택 시 촬영 모드 종료
    updatePhotoMode();
    $('file-gallery').click();
  });
  $('file-gallery').addEventListener('change', e => {
    if (e.target.files.length) addFiles(e.target.files);
    e.target.value = '';
  });

  // ── 업로드 버튼 ──
  $('btn-upload').addEventListener('click', handleUpload);

  // ── 완료 → 메인 복귀 ──
  $('btn-done-ok').addEventListener('click', () => {
    selectedFiles = [];
    isCameraMode = false;
    updatePhotoMode();
    renderPreviews();
    $('upload-status').style.display = 'none';
    stopCamera();
    showScreen('screen-main');
  });

  // ── 도움말 ──
  if ($('btn-help')) {
    $('btn-help').addEventListener('click', () => {
      alert(
        '📸 검사 사진 등록 가이드\n\n' +
        '1️⃣ 일시: 촬영 날짜 선택\n' +
        '2️⃣ 위치: 업로드할 폴더 선택\n' +
        '3️⃣ 정보: 제품명, 공정, 불량 입력\n' +
        '4️⃣ 사진: 촬영 또는 갤러리 선택\n' +
        '5️⃣ 업로드: ☁️ 버튼 클릭\n\n' +
        '💡 팁: 갤러리에서는 여러 장을 한 번에 선택할 수 있습니다.'
      );
    });
  }

  // ── 설정 열기 ──
  $('btn-settings').addEventListener('click', () => {
    renderFolderList();
    showScreen('screen-settings');
  });

  // ── 설정 → 뒤로 ──
  $('btn-back').addEventListener('click', () => showScreen('screen-main'));

  // ── 폴더 추가 ──
  $('btn-add-folder').addEventListener('click', () => {
    const tag = $('setting-tag').value.trim();
    const url = $('setting-url').value.trim();
    if (!tag || !url) {
      alert('태그명과 URL을 모두 입력하세요.');
      return;
    }
    const folders = getFolders();
    folders.push({ tag, url });
    saveFolders(folders);
    $('setting-tag').value = '';
    $('setting-url').value = '';
    renderFolderList();
    renderFolderDropdown();
  });

  // ── 설정 내보내기 ──
  if ($('btn-export-settings')) {
    $('btn-export-settings').addEventListener('click', exportSettings);
  }

  // ── 설정 불러오기 ──
  if ($('btn-import-settings')) {
    $('btn-import-settings').addEventListener('click', () => {
      $('file-import-settings').click();
    });
  }

  if ($('file-import-settings')) {
    $('file-import-settings').addEventListener('change', e => {
      if (e.target.files.length) {
        importSettings(e.target.files[0]);
        e.target.value = '';
      }
    });
  }

  // ── Service Worker 등록 ──
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(`sw.js?v=${APP_REV}`, { updateViaCache: 'none' })
      .catch(() => {});
    // 새 SW 활성화 시 자동 reload (버전 즉시 반영)
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloading) { reloading = true; window.location.reload(); }
    });
  }
}

document.addEventListener('DOMContentLoaded', init);
