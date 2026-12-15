// 검사 사진 등록 시스템 — 진입점
import { $, escHtml, todayStr, safe, downloadBlob } from './util.js';
import * as store from './store.js';
import * as camera from './camera.js';
import { prepareForUpload } from './image.js';
import CloudikeUploader from '../modules/cloudike-uploader.js';

export const APP_REV = 'r1.6'; // 배포 시 index.html 푸터 Rev, sw.js CACHE_NAME 함께 갱신

const UPLOAD_CONCURRENCY = 5;
const HIST_CHIPS = 5;          // 입력칸 아래 칩으로 보여줄 최근 이력 수 (전체는 자동완성)
const UNDO_MS = 5000;
const AUTO_CONCURRENCY = 2;     // 바로 업로드 동시 전송 수 (촬영 중 끊김 방지)
const HIST_UI = {
  product: { input: 'input-product', list: 'dl-product', tags: 'hist-product-tags', label: '제품' },
  process: { input: 'input-process', list: 'dl-process', tags: 'hist-process-tags', label: '발생 공정' },
  defect:  { input: 'input-defect',  list: 'dl-defect',  tags: 'hist-defect-tags',  label: '불량 유형' },
};
const PLACEHOLDER_HTML = '<span class="preview-placeholder">사진을 촬영하거나 갤러리에서 선택하세요</span>';
const ICON = id => `<svg><use href="#${id}"/></svg>`;

// ═══════════════════════════════════════
// 상태
// ═══════════════════════════════════════
/** @type {{file: File, url: string, status?: 'queued'|'uploading'|'failed', target?: {url: string, folderName: string, name: string}}[]} 선택된 사진 */
let photos = [];
let uploading = false;
let viewerIndex = -1;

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

function setProgress(done, total) {
  const bar = $('upload-progress');
  if (total == null) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.firstElementChild.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
}

/** 앱 안 안내·확인 창 (alert/confirm 대체) → 확인 시 true */
function showDialog({ title, html, ok = '확인', cancel = null }) {
  const dlg = $('app-dialog');
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = html;
  $('dialog-ok').textContent = ok;
  $('dialog-cancel').hidden = !cancel;
  if (cancel) $('dialog-cancel').textContent = cancel;
  return new Promise(resolve => {
    const done = v => () => { dlg.close(); resolve(v); };
    $('dialog-ok').onclick = done(true);
    $('dialog-cancel').onclick = done(false);
    dlg.oncancel = e => { e.preventDefault(); done(false)(); };
    dlg.showModal();
  });
}

/** 되돌리기 알림: 5초 안에 [되돌리기]를 누르면 undo 실행 */
let toastTimer = null;
function showUndo(msg, undo) {
  const t = $('toast');
  $('toast-msg').textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  $('toast-undo').onclick = () => { t.hidden = true; clearTimeout(toastTimer); undo(); };
  toastTimer = setTimeout(() => { t.hidden = true; }, UNDO_MS);
}

// ═══════════════════════════════════════
// 메인 화면 상태 (누락 표시 · 업로드 버튼 · 폴더명 미리보기)
// ═══════════════════════════════════════
const selectedFolder = () => store.getFolders().find(f => store.folderKey(f) === $('select-folder').value);
const fieldValue = name => $(HIST_UI[name].input).value.trim();

function buildFolderName(folder) {
  const date = $('input-date').value || todayStr();
  return [date, folder.tag, fieldValue('product'), fieldValue('process'), fieldValue('defect')].map(safe).join('_');
}

function updateMainState() {
  const folder = selectedFolder();
  $('select-folder').closest('.field').classList.toggle('is-missing', !folder);
  for (const name of Object.keys(HIST_UI)) {
    $(HIST_UI[name].input).closest('.field').classList.toggle('is-missing', !fieldValue(name));
  }
  const n = photos.length;
  $('upload-label').textContent = n ? `${n}장 업로드` : '업로드';
  renderAutoNote();
  const preview = $('folder-preview');
  preview.hidden = !folder;
  if (folder) preview.querySelector('span').textContent = buildFolderName(folder);
}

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
        <span class="folder-icon">${ICON('i-folder')}</span>
        <div class="folder-item-info">
          <div class="folder-tag">${escHtml(f.tag)}</div>
          <div class="folder-url">${escHtml(f.url)}</div>
        </div>
        <button class="btn-del-folder" data-key="${escHtml(store.folderKey(f))}" aria-label="${escHtml(f.tag)} 삭제">${ICON('i-trash')}</button>
      </li>`).join('');

  const sel = $('select-folder');
  const prev = sel.value || store.getSettings().lastFolder || '';
  sel.innerHTML = '<option value="">— 폴더 선택 —</option>' +
    list.map(f => `<option value="${escHtml(store.folderKey(f))}">${escHtml(f.tag)}</option>`).join('');
  // 이전(또는 마지막 사용) 선택 유지, 폴더가 1개면 자동 선택
  if (list.some(f => store.folderKey(f) === prev)) sel.value = prev;
  else if (list.length === 1) sel.value = store.folderKey(list[0]);

  $('folder-hint').hidden = list.length > 0;
  updateMainState();
}

// ═══════════════════════════════════════
// 입력 이력 (칩: 최근 5개 · 자동완성: 전체)
// ═══════════════════════════════════════
function renderHist() {
  for (const [name, ui] of Object.entries(HIST_UI)) {
    const hist = store.getHist(name);
    $(ui.list).innerHTML = hist.map(v => `<option value="${escHtml(v)}"></option>`).join('');
    $(ui.tags).innerHTML = hist.slice(0, HIST_CHIPS).map(v => `
      <span class="tag-item" data-name="${name}" data-val="${escHtml(v)}">
        ${escHtml(v)}
        <button class="tag-del" type="button" aria-label="${escHtml(v)} 이력 삭제">×</button>
      </span>`).join('');
  }
}

function resetInputs() {
  for (const ui of Object.values(HIST_UI)) $(ui.input).value = '';
  $('input-date').value = todayStr();
  updateMainState();
}

// ═══════════════════════════════════════
// 사진 목록 / 미리보기
// ═══════════════════════════════════════
function addPhotos(files) {
  const added = files.map(file => ({ file, url: URL.createObjectURL(file) }));
  photos.push(...added);
  if (autoReady()) added.forEach(enqueueAuto);
  renderPreviews();
  pumpAuto();
}
/** pred에 맞는 사진 제거 (URL 해제는 되돌리기 시간 이후) → 제거된 항목 반환 */
function removePhotos(pred, { revokeNow = true } = {}) {
  const removed = [];
  photos = photos.filter(p => (pred(p) ? (removed.push(p), false) : true));
  if (revokeNow) removed.forEach(p => URL.revokeObjectURL(p.url));
  renderPreviews();
  return removed;
}
const clearPhotos = () => removePhotos(() => true);

function renderPreviews() {
  const area = $('preview-area');
  if (photos.length === 0) {
    area.innerHTML = PLACEHOLDER_HTML;
  } else {
    area.innerHTML = `
      <div class="preview-header">
        <span>${photos.length}장 선택됨 <small>· 눌러서 크게 보기</small></span>
        <button class="btn-clear-all" type="button" data-action="clear-all">전체 삭제</button>
      </div>
      <div class="preview-grid">
        ${photos.map((p, i) => `
          <div class="preview-thumb${p.status ? ' is-' + p.status : ''}" data-view="${i}">
            <img src="${p.url}" alt="사진 ${i + 1}" loading="lazy" decoding="async">
            ${p.status === 'queued' || p.status === 'uploading'
              ? '<span class="thumb-state"><span class="loader"></span></span>'
              : `<button class="thumb-del" type="button" data-index="${i}" aria-label="사진 ${i + 1} 삭제">×</button>`}
            ${p.status === 'failed' ? '<span class="thumb-fail">실패</span>' : ''}
          </div>`).join('')}
      </div>`;
  }
  updateMainState();
  updateCameraCount();
}

// ── 크게 보기 ──
function openViewer(i) {
  if (!photos[i]) return;
  viewerIndex = i;
  $('viewer-img').src = photos[i].url;
  $('viewer-count').textContent = `${i + 1} / ${photos.length}`;
  if (!$('photo-viewer').open) $('photo-viewer').showModal();
}
const closeViewer = () => { $('photo-viewer').close(); viewerIndex = -1; };

// ═══════════════════════════════════════
// 카메라 (전체화면)
// ═══════════════════════════════════════
function setCameraMode(on) {
  $('photo-mode-normal').style.display = on ? 'none' : 'flex';
  $('photo-mode-camera').style.display = on ? 'flex' : 'none';
  document.body.classList.toggle('cam-open', on);
  if (!on) camera.stop($('preview-video'));
  updateCameraCount();
}

function updateCameraCount() {
  $('cam-count').textContent = `${photos.length + auto.done}장`;   // 바로 업로드로 올라간 사진 포함
  const last = photos[photos.length - 1];
  const thumb = $('cam-last-thumb');
  thumb.hidden = !last;
  if (last) thumb.src = last.url;
}

async function startCamera() {
  $('cam-info').textContent = '카메라 준비 중...';
  try {
    setCameraMode(true);
    const { width, height } = await camera.start($('preview-video'));
    const miss = store.getSettings().autoUpload ? missingRequired() : [];
    $('cam-info').textContent = miss.length
      ? `바로 업로드 꺼짐: ${miss.join(', ')} 미입력`
      : `${store.getSettings().autoUpload ? '바로 업로드 켜짐 · ' : ''}${width ? `${width}×${height}` : ''}`;
    renderAutoStatus();
  } catch (err) {
    setCameraMode(false);
    showStatus('카메라 접근 실패: ' + err.message, 'error');
  }
}

function shutterFeedback() {
  navigator.vibrate?.(30);
  const f = $('cam-flash');
  f.classList.remove('on');
  void f.offsetWidth;   // 애니메이션 재시작
  f.classList.add('on');
}

let capturing = false;
async function capturePhoto() {
  const video = $('preview-video');
  if (!camera.isReady(video)) { $('cam-info').textContent = '카메라 준비 중입니다. 잠시 기다려주세요.'; return; }
  if (capturing) return;
  capturing = true;
  $('btn-capture').disabled = true;
  shutterFeedback();
  try {
    const file = await camera.capture(video);
    addPhotos([file]);
    if (store.getSettings().saveToDevice) downloadBlob(file, file.name);
    if (!store.getSettings().autoUpload) $('cam-info').textContent = `방금 촬영 ${(file.size / 1048576).toFixed(1)}MB`;
  } catch (err) {
    $('cam-info').textContent = '촬영 실패: ' + err.message;
  } finally {
    capturing = false;
    $('btn-capture').disabled = false;
  }
}

// ═══════════════════════════════════════
// 바로 업로드 (촬영·선택 즉시 백그라운드 전송)
// ═══════════════════════════════════════
const auto = { done: 0, active: 0, seq: 0 };
const autoBusy = () => photos.some(p => p.status === 'queued' || p.status === 'uploading');
const missingRequired = () => [
  ...(selectedFolder() ? [] : ['업로드 위치']),
  ...Object.keys(HIST_UI).filter(n => !fieldValue(n)).map(n => HIST_UI[n].label),
];
const autoReady = () => store.getSettings().autoUpload && missingRequired().length === 0;

function renderAutoNote() {
  const on = store.getSettings().autoUpload;
  $('main-auto-upload').checked = on;
  const note = $('auto-note');
  note.hidden = !on;
  if (!on) return;
  const miss = missingRequired();
  note.classList.toggle('is-warn', miss.length > 0);
  note.textContent = miss.length
    ? `${miss.join(', ')}을(를) 입력해야 바로 업로드됩니다. 지금은 사진만 모아둡니다.`
    : '촬영·선택하는 즉시 아래 폴더로 올라갑니다.';
}

/** 추가 시점의 폴더·입력값으로 저장 위치를 고정해서 대기열에 넣음 */
function enqueueAuto(p) {
  const folder = selectedFolder();
  const ext = (p.file.name.split('.').pop() || 'jpg').toLowerCase();
  p.status = 'queued';
  p.target = {
    url: folder.url,
    folderName: buildFolderName(folder),
    name: `${Date.now()}_${String(++auto.seq).padStart(3, '0')}.${ext}`,
    hist: { product: fieldValue('product'), process: fieldValue('process'), defect: fieldValue('defect') },
    folderKey: store.folderKey(folder),
  };
}

function pumpAuto() {
  while (auto.active < AUTO_CONCURRENCY) {
    const p = photos.find(x => x.status === 'queued');
    if (!p) break;
    auto.active++;
    p.status = 'uploading';
    runAuto(p).finally(() => { auto.active--; pumpAuto(); });
  }
  renderAutoStatus();
}

async function runAuto(p) {
  const settings = store.getSettings();
  const uploader = new CloudikeUploader({ proxyUrl: settings.proxyUrl });
  try {
    const f = await prepareForUpload(p.file, settings.quality);
    await uploader.uploadFile(f, p.target.url, p.target.folderName, p.target.name);
    auto.done++;
    for (const [name, v] of Object.entries(p.target.hist)) store.addHist(name, v);
    store.saveSettings({ lastFolder: p.target.folderKey });
    renderHist();
    removePhotos(x => x === p);   // 올라간 사진은 목록에서 제거
  } catch (err) {
    p.status = 'failed';
    p.error = err;
    renderPreviews();
  }
}

function renderAutoStatus() {
  const pending = photos.filter(p => p.status === 'queued' || p.status === 'uploading').length;
  const failed = photos.filter(p => p.status === 'failed').length;
  const el = $('cam-upload');
  el.hidden = !(auto.done || pending || failed);
  el.textContent = `완료 ${auto.done}${pending ? ` · 전송 ${pending}` : ''}${failed ? ` · 실패 ${failed}` : ''}`;
  updateCameraCount();
  el.classList.toggle('is-fail', failed > 0);
  if (!store.getSettings().autoUpload && !auto.done) return;
  if (pending) showStatus(`바로 업로드 중... ${auto.done}장 완료, ${pending}장 전송 중`, 'loading');
  else if (failed) showStatus(`바로 업로드 ${auto.done}장 완료, ${failed}장 실패. [업로드]를 누르면 실패한 사진을 다시 보냅니다.`, 'error');
  else if (auto.done) showStatus(`바로 업로드 ${auto.done}장 완료`, 'success');
}

function setAutoUpload(on) {
  store.saveSettings({ autoUpload: on });
  if ($('setting-auto-upload')) $('setting-auto-upload').checked = on;
  renderAutoNote();
}

// ═══════════════════════════════════════
// 업로드
// ═══════════════════════════════════════
async function handleUpload() {
  if (uploading) return;
  if (autoBusy()) { showStatus('바로 업로드가 진행 중입니다. 끝난 뒤 다시 눌러주세요.', 'error'); return; }
  const folder = selectedFolder();
  if (!folder) {
    showStatus(store.getFolders().length ? '업로드 위치(폴더)를 선택하세요.' : '설정에서 업로드 폴더를 먼저 등록하세요.', 'error');
    $('select-folder').focus();
    return;
  }
  if (photos.length === 0) { showStatus('사진을 먼저 선택하거나 촬영하세요.', 'error'); return; }

  // 빈 항목은 폴더명에 '미입력'으로 들어가므로 한 번 확인
  const empty = Object.keys(HIST_UI).filter(n => !fieldValue(n)).map(n => HIST_UI[n].label);
  if (empty.length) {
    const go = await showDialog({
      title: '비어 있는 항목이 있습니다',
      html: `<p><strong>${empty.join(', ')}</strong> 칸이 비어 있어 폴더명에 '미입력'으로 들어갑니다.</p>
             <p class="dialog-path">${escHtml(buildFolderName(folder))}</p>`,
      ok: '그대로 업로드', cancel: '입력하러 가기',
    });
    if (!go) {
      const first = Object.keys(HIST_UI).find(n => !fieldValue(n));
      $(HIST_UI[first].input).focus();
      return;
    }
  }

  const folderName = buildFolderName(folder);
  const product = fieldValue('product'), process = fieldValue('process'), defect = fieldValue('defect');
  const settings = store.getSettings();
  const uploader = new CloudikeUploader({ proxyUrl: settings.proxyUrl });
  photos.forEach(p => { delete p.status; delete p.target; });
  renderPreviews();
  const batch = photos.slice();
  const total = batch.length;

  uploading = true;
  $('btn-upload').disabled = true;
  showStatus(`업로드 중... 0/${total}장`, 'loading');
  setProgress(0, total);

  let result;
  try {
    result = await uploader.uploadMultiple(batch.map(p => p.file), folder.url, folderName, {
      concurrency: UPLOAD_CONCURRENCY,
      prepare: file => prepareForUpload(file, settings.quality),   // 화질 옵션(리사이즈)은 전송 직전 1장씩
      onProgress: (done, n) => {
        showStatus(`업로드 중... ${done}/${n}장 (남은 ${n - done}장)`, 'loading');
        setProgress(done, n);
      },
    });
  } catch (err) {
    result = { succeeded: 0, failed: total, total, errors: [{ index: 0, error: err }] };
  } finally {
    uploading = false;
    $('btn-upload').disabled = false;
  }

  if (result.failed === 0) {
    setProgress(total, total);
    clearPhotos();
    for (const [name, v] of [['product', product], ['process', process], ['defect', defect]]) store.addHist(name, v);
    store.saveSettings({ lastFolder: store.folderKey(folder) });
    renderHist();
    $('done-filename').innerHTML = `<strong>${total}장</strong> 완료<br>${ICON('i-folder')} <code>${escHtml(folderName)}/</code>`;
    hideStatus();
    setProgress(null);
    setTimeout(() => showScreen('screen-done'), 300);
    return;
  }

  setProgress(null);
  // 성공분은 목록에서 제거 → 재업로드 시 실패분만 전송 (중복 방지)
  const failedFiles = new Set(result.errors.map(e => e.file));
  removePhotos(p => !failedFiles.has(p.file));
  const first = result.errors[0];
  const head = result.succeeded > 0 ? `${result.succeeded}/${total}장 완료.` : '업로드 실패.';
  const proxyHint = /corsproxy\.io/.test(settings.proxyUrl) && /프록시/.test(first.error.message)
    ? ' ※ 무료 프록시(corsproxy.io)는 실제 배포 주소에서 차단됩니다. 설정 > 전송 프록시 주소를 사내 프록시로 바꿔주세요.'
    : '';
  showStatus(`${head} 실패 ${result.failed}장이 남아 있습니다. [업로드]를 다시 누르면 실패분만 재전송합니다. (${first.index + 1}번: ${first.error.message})${proxyHint}`, 'error');
}

// ═══════════════════════════════════════
// 설정 화면
// ═══════════════════════════════════════
function settingsMsg(msg) {
  const el = $('settings-msg');
  el.textContent = msg || '';
  el.hidden = !msg;
}

function renderAppSettings() {
  const s = store.getSettings();
  if ($('setting-proxy')) $('setting-proxy').value = s.proxyUrl;
  if ($('setting-quality')) $('setting-quality').value = s.quality;
  if ($('setting-save-device')) $('setting-save-device').checked = s.saveToDevice;
  if ($('setting-auto-upload')) $('setting-auto-upload').checked = s.autoUpload;
}

function exportSettings() {
  const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' });
  downloadBlob(blob, `inspection-photo-settings_${todayStr()}.json`);
  showDialog({ title: '설정 내보내기', html: '<p>설정 파일이 다운로드되었습니다.</p>' });
}

async function importSettings(file) {
  try {
    store.importAll(JSON.parse(await file.text()));
    renderFolders();
    renderHist();
    renderAppSettings();
    showDialog({ title: '설정 불러오기', html: '<p>설정이 복원되었습니다.</p>' });
  } catch (err) {
    showDialog({ title: '설정 불러오기 실패', html: `<p>${escHtml(err.message)}</p>` });
  }
}

const HELP_HTML = `
  <ol class="help-list">
    <li><strong>업로드 위치</strong>를 고르고 제품·공정·불량을 입력합니다. 아래 칩을 누르면 최근 값이 들어갑니다.</li>
    <li><strong>촬영 시작</strong>으로 전체화면 카메라를 열어 연속 촬영하거나, <strong>갤러리</strong>에서 여러 장을 고릅니다.</li>
    <li>사진을 눌러 크게 보고 흐린 사진은 지웁니다.</li>
    <li>하단 <strong>업로드</strong>를 누릅니다. 저장될 폴더명은 버튼 위에 표시됩니다.</li>
  </ol>
  <p class="help-tip">일부가 실패하면 [업로드]를 다시 눌러 실패한 사진만 재전송합니다.<br>완료 후 [같은 조건으로 계속 촬영]을 누르면 입력값이 그대로 남습니다.</p>`;

// ═══════════════════════════════════════
// 이벤트 연결
// ═══════════════════════════════════════
function bindEvents() {
  const on = (id, ev, fn) => $(id)?.addEventListener(ev, fn);

  // 입력 변경 → 누락 표시·폴더명 미리보기 갱신
  for (const id of ['input-date', 'select-folder', ...Object.values(HIST_UI).map(u => u.input)]) {
    on(id, 'input', updateMainState);
    on(id, 'change', updateMainState);
  }
  on('select-folder', 'change', e => { if (e.target.value) store.saveSettings({ lastFolder: e.target.value }); });

  // 이력 칩: 클릭 → 입력 / × → 삭제 (이벤트 위임)
  for (const [name, ui] of Object.entries(HIST_UI)) {
    on(ui.tags, 'click', e => {
      const tag = e.target.closest('.tag-item');
      if (!tag) return;
      if (e.target.closest('.tag-del')) {
        store.removeHist(name, tag.dataset.val);
        renderHist();
      } else {
        $(ui.input).value = tag.dataset.val;
        updateMainState();
      }
    });
  }

  // 사진
  on('btn-camera', 'click', startCamera);
  on('btn-capture', 'click', capturePhoto);
  on('btn-camera-done', 'click', () => { setCameraMode(false); hideStatus(); renderAutoStatus(); });
  on('cam-last-thumb', 'click', () => openViewer(photos.length - 1));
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
      if (autoBusy()) { showStatus('바로 업로드가 끝난 뒤 지울 수 있습니다.', 'error'); return; }
      const before = photos.slice();
      removePhotos(() => true, { revokeNow: false });
      showUndo(`사진 ${before.length}장을 지웠습니다.`, () => { photos = before.concat(photos); renderPreviews(); });
      setTimeout(() => before.forEach(p => { if (!photos.includes(p)) URL.revokeObjectURL(p.url); }), UNDO_MS + 500);
    } else if (e.target.closest('[data-view]')) {
      openViewer(Number(e.target.closest('[data-view]').dataset.view));
    }
  });

  // 크게 보기
  on('viewer-close', 'click', closeViewer);
  on('photo-viewer', 'click', e => { if (e.target.id === 'photo-viewer') closeViewer(); });
  on('viewer-del', 'click', () => {
    const target = photos[viewerIndex];
    if (target?.status === 'queued' || target?.status === 'uploading') return;   // 전송 중인 사진은 삭제 불가
    removePhotos(p => p === target);
    if (photos.length === 0) closeViewer();
    else openViewer(Math.min(viewerIndex, photos.length - 1));
  });

  // 업로드 / 완료
  on('btn-upload', 'click', handleUpload);
  on('btn-done-continue', 'click', () => { hideStatus(); showScreen('screen-main'); startCamera(); });
  on('btn-done-ok', 'click', () => {
    if (autoBusy()) return;
    auto.done = 0;
    clearPhotos();
    setCameraMode(false);
    hideStatus();
    resetInputs();
    showScreen('screen-main');
  });

  // 도움말
  on('btn-help', 'click', () => showDialog({ title: '사용 방법', html: HELP_HTML }));

  // 설정 화면
  on('btn-settings', 'click', () => { setCameraMode(false); settingsMsg(''); renderFolders(); renderAppSettings(); showScreen('screen-settings'); });
  on('btn-back', 'click', () => showScreen('screen-main'));
  on('btn-add-folder', 'click', () => {
    const tag = $('setting-tag').value.trim();
    const url = $('setting-url').value.trim();
    if (!tag || !url) { settingsMsg('태그명과 URL을 모두 입력하세요.'); return; }
    try { CloudikeUploader.extractHash(url); } catch { settingsMsg('URL 형식이 올바르지 않습니다. Cloudike 공유링크를 붙여 넣으세요.'); return; }
    if (!store.addFolder(tag, url)) { settingsMsg('이미 등록된 폴더입니다.'); return; }
    settingsMsg('');
    $('setting-tag').value = '';
    $('setting-url').value = '';
    renderFolders();
  });
  on('folder-list', 'click', e => {
    const btn = e.target.closest('.btn-del-folder');
    if (!btn) return;
    const before = store.getFolders();
    const removed = before.find(f => store.folderKey(f) === btn.dataset.key);
    store.removeFolder(btn.dataset.key);
    renderFolders();
    showUndo(`'${removed?.tag ?? ''}' 폴더를 삭제했습니다.`, () => { store.saveFolders(before); renderFolders(); });
  });

  // 앱 설정 (항목이 있는 경우에만)
  on('setting-proxy', 'change', e => store.saveSettings({ proxyUrl: e.target.value.trim() }));
  on('setting-quality', 'change', e => store.saveSettings({ quality: e.target.value }));
  on('setting-save-device', 'change', e => store.saveSettings({ saveToDevice: e.target.checked }));
  on('setting-auto-upload', 'change', e => setAutoUpload(e.target.checked));
  on('main-auto-upload', 'change', e => setAutoUpload(e.target.checked));

  // 백업
  on('btn-export-settings', 'click', exportSettings);
  on('btn-import-settings', 'click', () => $('file-import-settings').click());
  on('file-import-settings', 'change', e => {
    if (e.target.files.length) importSettings(e.target.files[0]);
    e.target.value = '';
  });

  // 업로드 중 이탈 방지
  window.addEventListener('beforeunload', e => { if (uploading || autoBusy()) e.preventDefault(); });
}

// ═══════════════════════════════════════
// Service Worker
// ═══════════════════════════════════════
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(`sw.js?v=${APP_REV}`, { updateViaCache: 'none' }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloading && !uploading && !autoBusy()) { reloading = true; location.reload(); }
  });
}

// ═══════════════════════════════════════
// 초기화
// ═══════════════════════════════════════
function init() {
  store.migrateSettings();
  $('input-date').value = todayStr();
  renderHist();
  renderPreviews();
  renderFolders();
  bindEvents();
  registerSW();
}

init();   // type="module" 스크립트는 DOM 파싱 후 실행됨
