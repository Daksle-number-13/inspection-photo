// localStorage 저장소 (폴더 · 입력 이력 · 앱 설정)
const KEY = {
  folders: 'ip_folders',          // [{tag, url}]
  product: 'ip_hist_product',     // [string]
  process: 'ip_hist_process',
  defect:  'ip_hist_defect',
  settings: 'ip_settings',        // {proxyUrl, quality, saveToDevice}
};
export const HIST_KEYS = ['product', 'process', 'defect'];
const HIST_MAX = 20;

export const DEFAULT_SETTINGS = {
  proxyUrl: 'https://corsproxy.io/?',   // CORS 프록시 접두어 ('' = 미사용)
  quality: 'original',                  // original | high | standard
  saveToDevice: true,                   // 앱 카메라 촬영본을 기기에 다운로드 저장
};

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ── 폴더 ──
export const getFolders = () => load(KEY.folders, []);
export const saveFolders = list => save(KEY.folders, list);
/** 폴더 식별 키 (index 대신 — 삭제 시 선택 꼬임 방지) */
export const folderKey = f => `${f.tag}\u0001${f.url}`;

export function addFolder(tag, url) {
  const list = getFolders();
  if (list.some(f => f.tag === tag && f.url === url)) return false;
  list.push({ tag, url });
  saveFolders(list);
  return true;
}
export function removeFolder(key) {
  saveFolders(getFolders().filter(f => folderKey(f) !== key));
}

// ── 입력 이력 ──
export const getHist = name => load(KEY[name], []);
export function addHist(name, value) {
  if (!value) return;
  save(KEY[name], [value, ...getHist(name).filter(v => v !== value)].slice(0, HIST_MAX));
}
export function removeHist(name, value) {
  save(KEY[name], getHist(name).filter(v => v !== value));
}

// ── 앱 설정 ──
export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...load(KEY.settings, {}) });
export const saveSettings = patch => save(KEY.settings, { ...getSettings(), ...patch });

// ── 백업 / 복원 ──
export function exportAll() {
  return {
    folders: getFolders(),
    histProduct: getHist('product'),
    histProcess: getHist('process'),
    histDefect: getHist('defect'),
    settings: getSettings(),
    exportDate: new Date().toISOString(),
  };
}
export function importAll(data) {
  if (!data || typeof data !== 'object') throw new Error('올바른 설정 파일이 아닙니다');
  const arr = v => (Array.isArray(v) ? v : []);
  const folders = arr(data.folders).filter(f => f && typeof f.tag === 'string' && typeof f.url === 'string');
  saveFolders(folders);
  save(KEY.product, arr(data.histProduct).filter(v => typeof v === 'string'));
  save(KEY.process, arr(data.histProcess).filter(v => typeof v === 'string'));
  save(KEY.defect,  arr(data.histDefect).filter(v => typeof v === 'string'));
  if (data.settings && typeof data.settings === 'object') saveSettings(data.settings);
}
