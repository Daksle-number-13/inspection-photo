// 검사 사진 등록 시스템 — 진입점
import { $, escHtml, todayStr, safe, downloadBlob } from './util.js';
import * as store from './store.js';
import * as camera from './camera.js';
import { prepareForUpload } from './image.js';
import CloudikeUploader from '../modules/cloudike-uploader.js';

export const APP_REV = 'r1.4'; // 배포 시 index.html 푸터 Rev, sw.js CACHE_NAME 함께 갱신

const UPLOAD_CONCURRENCY = 5;
const HIST_UI = {
  product: { input: 'input-product', select: 'hist-product', tags: 'hist-product-tags' },
  process: { input: 'input-process', select: 'hist-process', tags: 'hist-process-tags' },
  defect:  { input: 'input-defect',  select: 'hist-defect',  tags: 'hist-defect-tags'  },
};
const PLACEHOLDER_HTML = '<span class="preview-placeholder">사진을 촬영하거나 갤러리에서 선택하세요</span>';

// ═══════════════════════════════════════
// 상태
// ═══════════════════════════════════════
/** @type {{file: File, url: string}[]} 선택된 사진 (미리보기 URL 포함) */
let photos = [];
let uploading = false;

// ═══════════════════════════════════════
// 공통 UI
// ═══════════════════════════════════════
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
}

function showStatus(msg, type = '') {
  const el = $('upload-status');
  const prefix = { loading: '<span class="loader"></span> ', success: '✓ ', error: '✕ ' }[type] || '';
  el.innerHTML = prefix + escHtml(msg);
  el.className = 'upload-status ' + type;
  el.style.display = 'block';
}
const hideStatus = () => { $('upload-status').style.display = 'none'; };

// ═══════════════════════════════════════
// 폴더
// ═══════════════════════════════════════
function renderFolders() {
  const list = store.getFolders();

  const ul = $('folder-list');
  ul.innerHTML = list.length === 0
    ? '<li class="empty-msg">등록된 폴더가 없습니다</li>'
    : list.map(f => `
      <li class="folder-item">
        <div class="folder-item-info">
          <div class="folder-tag">🏷️ ${escHtml(f.tag)}</div>
          <div class="folder-url">${escHtml(f.url)}</div>
        </div>
        <button class="btn-del-folder" data-key="${escHtml(store.folderKey(f))}" aria-label="삭제">🗑️</button>
      </li>`).join('');

  const sel = $('select-folder');
  const prev = sel.value;
  sel.innerHTML = '<option value="">— 폴더 선택 —</option>' +
    list.map(f => `<option value="${escHtml(store.folderKey(f))}">${escHtml(f.tag)}</option>`).join('');
  // 이전 선택 유지 (삭제됐으면 해제, 폴더가 1개면 자동 선택)
  if (list.some(f => store.folderKey(f) === prev)) sel.value = prev;
  else if (list.length === 1) sel.value = store.folderKey(list[0]);
}

// ═══════════════════════════════════════
// 입력 이력
// ═══════════════════════════════════════
function renderHist() {
  for (const [name, ui] of Object.entries(HIST_UI)) {
    const hist = store.getHist(name);
    $(ui.select).innerHTML = '<option value="">이력</option>' +
      hist.map(v => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join('');
    $(ui.tags).innerHTML = hist.map(v => `
      <span class="tag-item" data-name="${name}" data-val="${escHtml(v)}">
        ${escHtml(v)}
        <button class="tag-del" type="button" title="삭제">×</button>
      </span>`).join('');
  }
}

// ═══════════════════════════════════════
// 사진 목록 / 미리보기
// ═══════════════════════════════════════
function addPhotos(files) {
  for (const file of files) photos.push({ file, url: URL.createObjectURL(file) });
  renderPreviews();
}
function removePhotos(pred) {
  photos = photos.filter(p => {
    if (pred(p)) { URL.revokeObjectURL(p.url); return false; }
    return true;
  });
  renderPreviews();
}
const clearPhotos = () => removePhotos(() => true);

function renderPreviews() {
  const area = $('preview-area');
  if (photos.length === 0) { area.innerHTML = PLACEHOLDER_HTML; return; }
  // 대용량 사진도 가볍게: Object URL + lazy decoding (FileReader base64 변환 제거)
  area.innerHTML = `
    <div class="preview-header">
      <span>${photos.length}장 선택됨</span>
      <button class="btn-clear-all" type="button" data-action="clear-all">전체 삭제</button>
    </div>
    <div class="preview-grid">
      ${photos.map((p, i) => `
        <div class="preview-thumb">
          <img src="${p.url}" alt="사진 ${i + 1}" loading="lazy" decoding="async">
          <button class="thumb-del" type="button" data-index="${i}">×</button>
        </div>`).join('')}
    </div>`;
}

// ═══════════════════════════════════════
// 카메라
// ═══════════════════════════════════════
function setCameraMode(on) {
  $('photo-mode-normal').style.display = on ? 'none' : 'flex';
  $('photo-mode-camera').style.display = on ? 'flex' : 'none';
  if (!on) camera.stop($('preview-video'));
}

async function startCamera() {
  try {
    setCameraMode(true);
    const { width, height } = await camera.start($('preview-video'));
    showStatus(`카메라가 준비되었습니다${width ? ` (${width}×${height})` : ''}`, 'success');
  } catch (err) {
    setCameraMode(false);
    showStatus('카메라 접근 실패: ' + err.message, 'error');
  }
}

let capturing = false;
async function capturePhoto() {
  const video = $('preview-video');
  if (!camera.isReady(video)) { showStatus('카메라 준비 중입니다. 잠시 기다려주세요.', 'error'); return; }
  if (capturing) return;
  capturing = true;
  $('btn-capture').disabled = true;
  showStatus('촬영 중...', 'loading');
  try {
    const file = await camera.capture(video);
    addPhotos([file]);
    if (store.getSettings().saveToDevice) downloadBlob(file, file.name);
    showStatus(`${photos.length}장 촬영됨 (${(file.size / 1048576).toFixed(1)}MB)`, 'success');
  } catch (err) {
    showStatus('촬영 실패: ' + err.message, 'error');
  } finally {
    capturing = false;
    $('btn-capture').disabled = false;
  }
}

// ═══════════════════════════════════════
// 업로드
// ═══════════════════════════════════════
async function handleUpload() {
  if (uploading) return;
  const folder = store.getFolders().find(f => store.folderKey(f) === $('select-folder').value);
  if (!folder) { showStatus('업로드 폴더를 선택하세요.', 'error'); return; }
  if (photos.length === 0) { showStatus('사진을 먼저 선택하거나 촬영하세요.', 'error'); return; }

  const date    = $('input-date').value || todayStr();
  const product = $('input-product').value.trim();
  const process = $('input-process').value.trim();
  const defect  = $('input-defect').value.trim();
  const folderName = [date, folder.tag, product, process, defect].map(safe).join('_');

  const settings = store.getSettings();
  const uploader = new CloudikeUploader({ proxyUrl: settings.proxyUrl });
  const batch = photos.slice();
  const total = batch.length;

  uploading = true;
  $('btn-upload').disabled = true;
  showStatus(`업로드 중... (0/${total})`, 'loading');

  let result;
  try {
    result = await uploader.uploadMultiple(batch.map(p => p.file), folder.url, folderName, {
      concurrency: UPLOAD_CONCURRENCY,
      prepare: file => prepareForUpload(file, settings.quality),   // 화질 옵션(리사이즈)은 전송 직전 1장씩
      onProgress: (done, n) => showStatus(`업로드 중... (${done}/${n})`, 'loading'),
    });
  } catch (err) {
    result = { succeeded: 0, failed: total, total, errors: [{ index: 0, error: err }] };
  } finally {
    uploading = false;
    $('btn-upload').disabled = false;
  }

  if (result.failed === 0) {
    clearPhotos();
    for (const [name, v] of [['product', product], ['process', process], ['defect', defect]]) store.addHist(name, v);
    renderHist();
    $('done-filename').innerHTML = `<strong>${total}장</strong> 완료<br>📁 <code>${escHtml(folderName)}/</code>`;
    showStatus('업로드 완료!', 'success');
    setTimeout(() => showScreen('screen-done'), 400);
    return;
  }

  // 성공분은 목록에서 제거 → 재업로드 시 실패분만 전송 (중복 방지)
  const failedFiles = new Set(result.errors.map(e => e.file));
  removePhotos(p => !failedFiles.has(p.file));
  const first = result.errors[0];
  const head = result.succeeded > 0 ? `${result.succeeded}/${total}장 완료.` : '업로드 실패.';
  showStatus(`${head} 실패 ${result.failed}장이 남아 있습니다. [업로드]를 다시 누르면 실패분만 재전송합니다. (${first.index + 1}번: ${first.error.message})`, 'error');
}

// ═══════════════════════════════════════
// 설정 화면
// ═══════════════════════════════════════
function renderAppSettings() {
  const s = store.getSettings();
  if ($('setting-proxy')) $('setting-proxy').value = s.proxyUrl;
  if ($('setting-quality')) $('setting-quality').value = s.quality;
  if ($('setting-save-device')) $('setting-save-device').checked = s.saveToDevice;
}

function exportSettings() {
  const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' });
  downloadBlob(blob, `inspection-photo-settings_${todayStr()}.json`);
  showStatus('설정이 다운로드되었습니다', 'success');
}

async function importSettings(file) {
  try {
    store.importAll(JSON.parse(await file.text()));
    renderFolders();
    renderHist();
    renderAppSettings();
    showStatus('설정이 복원되었습니다', 'success');
  } catch (err) {
    showStatus('설정 파일 읽기 실패: ' + err.message, 'error');
  }
}

// ═══════════════════════════════════════
// 이벤트 연결
// ═══════════════════════════════════════
function bindEvents() {
  const on = (id, ev, fn) => $(id)?.addEventListener(ev, fn);

  // 이력: 드롭다운 선택 / 태그 클릭 / 태그 삭제 (이벤트 위임)
  for (const [name, ui] of Object.entries(HIST_UI)) {
    on(ui.select, 'change', e => {
      if (e.target.value) $(ui.input).value = e.target.value;
      e.target.value = '';
    });
    on(ui.tags, 'click', e => {
      const tag = e.target.closest('.tag-item');
      if (!tag) return;
      if (e.target.closest('.tag-del')) {
        store.removeHist(name, tag.dataset.val);
        renderHist();
      } else {
        $(ui.input).value = tag.dataset.val;
      }
    });
  }

  // 사진
  on('btn-camera', 'click', startCamera);
  on('btn-capture', 'click', capturePhoto);
  on('btn-camera-done', 'click', () => { setCameraMode(false); hideStatus(); });
  on('btn-gallery', 'click', () => { setCameraMode(false); $('file-gallery').click(); });
  on('file-gallery', 'change', e => {
    if (e.target.files.length) addPhotos(Array.from(e.target.files));
    e.target.value = '';
  });
  on('preview-area', 'click', e => {
    const del = e.target.closest('.thumb-del');
    if (del) {
      const target = photos[Number(del.dataset.index)];
      removePhotos(p => p === target);
    } else if (e.target.closest('[data-action="clear-all"]')) {
      clearPhotos();
    }
  });

  // 업로드 / 완료
  on('btn-upload', 'click', handleUpload);
  on('btn-done-ok', 'click', () => {
    clearPhotos();
    setCameraMode(false);
    hideStatus();
    showScreen('screen-main');
  });

  // 도움말
  on('btn-help', 'click', () => alert(
    '📸 검사 사진 등록 가이드\n\n' +
    '1️⃣ 일시: 촬영 날짜 선택\n' +
    '2️⃣ 위치: 업로드할 폴더 선택\n' +
    '3️⃣ 정보: 제품명, 공정, 불량 입력\n' +
    '4️⃣ 사진: 촬영 또는 갤러리 선택\n' +
    '5️⃣ 업로드: ☁️ 버튼 클릭\n\n' +
    '💡 팁: 갤러리에서는 여러 장을 한 번에 선택할 수 있습니다.\n' +
    '💡 업로드 일부 실패 시 [업로드]를 다시 누르면 실패한 사진만 재전송됩니다.'
  ));

  // 설정 화면
  on('btn-settings', 'click', () => { setCameraMode(false); renderFolders(); renderAppSettings(); showScreen('screen-settings'); });
  on('btn-back', 'click', () => showScreen('screen-main'));
  on('btn-add-folder', 'click', () => {
    const tag = $('setting-tag').value.trim();
    const url = $('setting-url').value.trim();
    if (!tag || !url) { alert('태그명과 URL을 모두 입력하세요.'); return; }
    try { CloudikeUploader.extractHash(url); } catch { alert('URL 형식이 올바르지 않습니다.'); return; }
    if (!store.addFolder(tag, url)) { alert('이미 등록된 폴더입니다.'); return; }
    $('setting-tag').value = '';
    $('setting-url').value = '';
    renderFolders();
  });
  on('folder-list', 'click', e => {
    const btn = e.target.closest('.btn-del-folder');
    if (!btn) return;
    store.removeFolder(btn.dataset.key);
    renderFolders();
  });

  // 앱 설정 (항목이 있는 경우에만)
  on('setting-proxy', 'change', e => store.saveSettings({ proxyUrl: e.target.value.trim() }));
  on('setting-quality', 'change', e => store.saveSettings({ quality: e.target.value }));
  on('setting-save-device', 'change', e => store.saveSettings({ saveToDevice: e.target.checked }));

  // 백업
  on('btn-export-settings', 'click', exportSettings);
  on('btn-import-settings', 'click', () => $('file-import-settings').click());
  on('file-import-settings', 'change', e => {
    if (e.target.files.length) importSettings(e.target.files[0]);
    e.target.value = '';
  });

  // 업로드 중 이탈 방지
  window.addEventListener('beforeunload', e => { if (uploading) e.preventDefault(); });
}

// ═══════════════════════════════════════
// Service Worker
// ═══════════════════════════════════════
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(`sw.js?v=${APP_REV}`, { updateViaCache: 'none' }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloading && !uploading) { reloading = true; location.reload(); }
  });
}

// ═══════════════════════════════════════
// 초기화
// ═══════════════════════════════════════
function init() {
  $('input-date').value = todayStr();
  renderFolders();
  renderHist();
  renderPreviews();
  bindEvents();
  registerSW();
}

init();   // type="module" 스크립트는 DOM 파싱 후 실행됨
