// The MurDough Matrix — Media tab (with upload and lightbox). Script order is set in index.html.

// ── Media ─────────────────────────────────────────────────────
// Files live in the private `media` bucket (login required): originals at the top level,
// small JPEG thumbnails in thumbs/. New names are <captureMs>_<random>.<ext>; older uploads are
// <uploadMs>.<ext>. Nothing is shown by a permanent URL — the gallery asks Storage for short-lived
// signed links. File names are never put into HTML/onclick; tiles carry only a list index.
const MEDIA_PAGE = 60;      // tiles per "Load more"
const THUMB_PX   = 480;     // longest side of a thumbnail
const SIGN_TTL   = 3600;    // seconds a signed link stays valid
const MEDIA_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
let mediaUsedBytes = 0;     // bytes in the bucket (originals + thumbnails), from the last list
let mediaAll = [];          // every original, newest first
let mediaThumbSet = new Set();
let mediaShown = 0, mediaRendered = 0;
let mediaSig = '', mediaLoadedAt = 0, mediaLoading = false, mediaPending = false;
let lbIdx = -1, lbToken = 0, lbUrl = '', lbTouch = null;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
function thumbName(name) { return name.replace(/\.[^.]*$/, '') + '.jpg'; }
function thumbPath(f)    { return mediaThumbSet.has(thumbName(f.name)) ? 'thumbs/' + thumbName(f.name) : f.name; }
function mediaStamp(name) { const m = /^(\d{10,})/.exec(name); return m ? Number(m[1]) : 0; }
function isVideoFile(f) {
  const mt = f.metadata?.mimetype || '';
  return mt.startsWith('video/') || /\.(mp4|mov|m4v|webm|ogg|3gp|mkv)$/i.test(f.name);
}
function mediaDateLabel(f) {
  const t = mediaStamp(f.name); if (!t) return '';
  const d = new Date(t);
  return `${MEDIA_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// Turns a Storage error (HTTP status + body text) into a short message for a toast.
function friendlyStorageError(status, text) {
  let j = {}; try { j = JSON.parse(text); } catch (e) {}
  const code = Number(j.statusCode || status) || 0;
  const msg  = String(j.message || j.error || '');
  if (code === 413) return `File is too large (limit is ${MAX_FILE_MB} MB per file)`;
  if (code === 401 || code === 403) return 'Not allowed — please log in again';
  if (/mime/i.test(msg)) return 'That file type is not allowed';
  if (code === 409) return 'A file with that name already exists';
  if (code === 429 || code >= 500) return 'Storage is busy — try again in a moment';
  return msg ? msg.slice(0, 80) : `Request failed (HTTP ${code || '?'})`;
}
function mediaErrMsg(err) {
  if (err && err.friendly) return err.message;
  if (err && err.status)   return friendlyStorageError(err.status, err.message);
  return 'Network error — check your connection';
}

// All files under one prefix (folder placeholders and dot-files are dropped).
async function listMediaPrefix(prefix) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const res  = await storageFetch(`object/list/${BUCKET}`, {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ limit:1000, offset, prefix, sortBy:{ column:'name', order:'desc' } })
    });
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error('Unexpected list response');
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out.filter(f => f && f.id && f.name && !f.name.startsWith('.'));
}

// Signed links for a list of object paths -> { path: absoluteUrl }.
async function signPaths(paths) {
  const map = {};
  for (let i = 0; i < paths.length; i += 100) {
    const res = await storageFetch(`object/sign/${BUCKET}`, {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ expiresIn:SIGN_TTL, paths:paths.slice(i, i + 100) })
    });
    const arr = await res.json();
    (Array.isArray(arr) ? arr : []).forEach(r => { if (r && r.signedURL && !r.error) map[r.path] = SB_URL + '/storage/v1' + r.signedURL; });
  }
  return map;
}

async function loadMedia(force) {
  if (!authSession) return;
  if (mediaLoading) { mediaPending = true; return; }
  mediaLoading = true;
  const grid = getEl('media-grid');
  const hasTiles = mediaAll.length > 0;
  if (!hasTiles) grid.innerHTML = '<div class="empty-state" style="grid-column:span 2">Loading…</div>';
  try {
    const [orig, thumbs] = await Promise.all([listMediaPrefix(''), listMediaPrefix('thumbs').catch(() => [])]);
    orig.sort((a, b) => (mediaStamp(b.name) - mediaStamp(a.name)) || String(b.created_at).localeCompare(String(a.created_at)));
    const totalBytes = [...orig, ...thumbs].reduce((s, f) => s + (f.metadata?.size || 0), 0);
    const sig = orig.map(f => f.name).join('|') + '#' + thumbs.map(f => f.name).join('|');
    mediaUsedBytes = totalBytes;
    updateStorageBar(totalBytes);
    const fresh = Date.now() - mediaLoadedAt < 30 * 60 * 1000;
    if (!force && hasTiles && sig === mediaSig && fresh) return; // nothing changed; leave the grid alone
    mediaAll = orig;
    mediaThumbSet = new Set(thumbs.map(f => f.name));
    mediaSig = sig; mediaLoadedAt = Date.now();
    if (!mediaShown) mediaShown = MEDIA_PAGE;
    await renderMediaPage(true);
  } catch (err) {
    console.error('loadMedia failed:', err);
    if (mediaAll.length) showToast('Could not refresh media');
    else {
      grid.innerHTML = '<div class="empty-state" style="grid-column:span 2">Could not load media — tap ↻ to retry</div>';
      getEl('storage-label').textContent = 'Unavailable';
      getEl('media-more').style.display = 'none';
    }
  } finally {
    mediaLoading = false;
    if (mediaPending) { mediaPending = false; loadMedia(); }
  }
}

function updateStorageBar(totalBytes) {
  const usedMB = totalBytes / (1024 * 1024);
  const pct    = Math.min((usedMB / MAX_STORAGE_MB) * 100, 100);
  const fill   = getEl('storage-bar-fill');
  fill.style.width = pct + '%';
  fill.className   = 'storage-bar-fill' + (pct > 90 ? ' danger' : pct > 70 ? ' warn' : '');
  const usedStr = usedMB < 1 ? (totalBytes / 1024).toFixed(1) + ' KB' : usedMB.toFixed(1) + ' MB';
  getEl('storage-label').textContent = `${usedStr} / ${MAX_STORAGE_MB / 1024} GB (${Math.max(MAX_STORAGE_MB - usedMB, 0).toFixed(0)} MB free)`;
}

function mediaTileHtml(f, idx, url) {
  const vid = isVideoFile(f), hasThumb = mediaThumbSet.has(thumbName(f.name));
  let inner;
  if (!url)                     inner = '<div class="media-missing">unavailable</div>';
  else if (vid && !hasThumb)    inner = `<video src="${escapeHtml(url)}#t=0.001" muted playsinline preload="metadata" style="pointer-events:none"></video>`;
  else                          inner = `<img src="${escapeHtml(url)}" loading="lazy" alt="">`;
  const d = mediaDateLabel(f);
  return `<div class="media-item" data-idx="${idx}">${inner}`
    + `<button class="media-del" data-del="${idx}" aria-label="Delete">✕</button>`
    + (vid ? '<span class="media-type">video</span>' : '')
    + (d ? `<span class="media-date">${escapeHtml(d)}</span>` : '')
    + '</div>';
}

// Draws tiles for items [0, mediaShown). reset=true rebuilds the grid; false appends the new page.
async function renderMediaPage(reset) {
  const grid = getEl('media-grid'), more = getEl('media-more');
  if (!mediaAll.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:span 2">No media yet</div>';
    more.style.display = 'none'; mediaRendered = 0; return;
  }
  const start = reset ? 0 : mediaRendered;
  const end   = Math.min(mediaShown, mediaAll.length);
  const slice = mediaAll.slice(start, end);
  let urls = {};
  try { urls = await signPaths(slice.map(thumbPath)); } catch (e) { console.error('signing failed:', e); }
  const html = slice.map((f, i) => mediaTileHtml(f, start + i, urls[thumbPath(f)])).join('');
  if (reset) grid.innerHTML = html; else grid.insertAdjacentHTML('beforeend', html);
  mediaRendered = end;
  const left = mediaAll.length - end;
  more.style.display = left > 0 ? 'block' : 'none';
  more.textContent   = `Load more (${left} left)`;
}

function clearMediaState() {
  mediaAll = []; mediaThumbSet = new Set(); mediaShown = 0; mediaRendered = 0; mediaSig = ''; mediaLoadedAt = 0;
  getEl('media-grid').innerHTML = '<div class="empty-state" style="grid-column:span 2">No media yet</div>';
  getEl('media-more').style.display = 'none';
  getEl('storage-label').textContent = '—';
  getEl('storage-bar-fill').style.width = '0%';
  closeLightbox();
}

// ── Upload ────────────────────────────────────────────────────
const EXT_MIME = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp', heic:'image/heic', heif:'image/heif',
                   mp4:'video/mp4', m4v:'video/mp4', mov:'video/quicktime', webm:'video/webm', ogg:'video/ogg', '3gp':'video/3gpp', mkv:'video/x-matroska' };
const MIME_EXT = { 'image/jpeg':'jpg', 'image/png':'png', 'image/gif':'gif', 'image/webp':'webp', 'image/heic':'heic', 'image/heif':'heif',
                   'video/mp4':'mp4', 'video/quicktime':'mov', 'video/webm':'webm', 'video/ogg':'ogg', 'video/3gpp':'3gp', 'video/x-matroska':'mkv' };
function fileExt(name) { const m = /\.([A-Za-z0-9]{1,5})$/.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
function fileMime(file) { return file.type || EXT_MIME[fileExt(file.name)] || ''; }
function storedExt(file, mime) {
  return fileExt(file.name) || MIME_EXT[mime] || (mime.split('/')[1] || '').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 5) || 'bin';
}
function captureStamp(file) {
  const t = file.lastModified;
  return (t > 946684800000 && t <= Date.now() + 86400000) ? t : Date.now();
}

function putObject(path, body, mime, onPct) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SB_URL}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`);
    xhr.setRequestHeader('apikey', SB_KEY);
    xhr.setRequestHeader('Authorization', 'Bearer ' + (authSession?.access_token || SB_KEY));
    xhr.setRequestHeader('Content-Type', mime);
    xhr.setRequestHeader('x-upsert', 'false');
    if (onPct) xhr.upload.onprogress = e => { if (e.lengthComputable) onPct(Math.round(e.loaded / e.total * 100)); };
    xhr.onload  = () => (xhr.status >= 200 && xhr.status < 300) ? resolve()
      : reject(Object.assign(new Error(friendlyStorageError(xhr.status, xhr.responseText)), { friendly:true }));
    xhr.onerror = () => reject(Object.assign(new Error('Network error — check your connection'), { friendly:true }));
    xhr.send(body);
  });
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload  = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image decode failed')); };
    img.src = url;
  });
}
// Small JPEG preview of a photo, or of a video's first moments. Returns null if the browser can't decode it.
async function makeThumb(file, mime) {
  let src, w, h, cleanup = () => {};
  if (mime.startsWith('video/')) {
    const url = URL.createObjectURL(file), v = document.createElement('video');
    cleanup = () => URL.revokeObjectURL(url);
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video decode failed')); setTimeout(() => rej(new Error('video timeout')), 8000); });
    await new Promise(res => { v.onseeked = res; v.currentTime = Math.min(0.5, (v.duration || 1) / 2); setTimeout(res, 3000); });
    src = v; w = v.videoWidth; h = v.videoHeight;
  } else {
    try { src = await createImageBitmap(file, { imageOrientation:'from-image' }); }
    catch (e) { src = await loadImageFile(file); }
    w = src.width; h = src.height;
  }
  try {
    if (!w || !h) return null;
    const s = Math.min(1, THUMB_PX / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.8));
  } finally { cleanup(); if (src && src.close) src.close(); }
}

async function uploadOne(file, onPct) {
  const mime = fileMime(file);
  if (!/^(image|video)\//.test(mime)) throw Object.assign(new Error('Not a photo or video'), { friendly:true });
  if (file.size > MAX_FILE_MB * 1048576) throw Object.assign(new Error(`Too large: ${(file.size / 1048576).toFixed(0)} MB (limit is ${MAX_FILE_MB} MB per file)`), { friendly:true });
  if (mediaUsedBytes + file.size > MAX_STORAGE_MB * 1048576) throw Object.assign(new Error('Not enough storage left — delete something first'), { friendly:true });
  const base = captureStamp(file) + '_' + Math.random().toString(36).slice(2, 8);
  await putObject(`${base}.${storedExt(file, mime)}`, file, mime, onPct);
  mediaUsedBytes += file.size; // keeps the free-space check right across a multi-file batch
  try { // thumbnail is best-effort: without one the gallery just uses the original
    const blob = await makeThumb(file, mime);
    if (blob) await putObject(`thumbs/${base}.jpg`, blob, 'image/jpeg');
  } catch (e) { console.warn('Thumbnail skipped:', e); }
}

async function handleUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = '';
  if (!files.length) return;
  const progress = getEl('upload-progress');
  progress.style.display = 'block';
  let ok = 0, lastErr = '';
  for (let i = 0; i < files.length; i++) {
    const label = files.length > 1 ? `Uploading ${i + 1} of ${files.length}` : 'Uploading';
    progress.textContent = label + '…';
    try { await uploadOne(files[i], p => { progress.textContent = `${label} · ${p}%`; }); ok++; }
    catch (err) { lastErr = mediaErrMsg(err); console.error('Upload failed:', files[i].name, err); }
  }
  const failed = files.length - ok;
  progress.textContent = failed ? (ok ? `${ok} uploaded, ${failed} failed` : 'Upload failed') : (ok > 1 ? `${ok} uploads complete!` : 'Upload complete!');
  setTimeout(() => { progress.style.display = 'none'; }, failed ? 2500 : 1500);
  if (failed) showToast(lastErr);
  if (ok) { vibrate(); mediaSig = ''; loadMedia(true); }
}

async function deleteMedia(idx) {
  const f = mediaAll[idx]; if (!f) return;
  if (!confirm('Delete this item?')) return;
  try {
    const prefixes = [f.name];
    if (mediaThumbSet.has(thumbName(f.name))) prefixes.push('thumbs/' + thumbName(f.name));
    const res = await storageFetch(`object/${BUCKET}`, {
      method:'DELETE', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ prefixes })
    });
    // Storage answers 200 even when a policy stops the delete, so confirm the file was really removed.
    const removed = await res.json();
    if (!Array.isArray(removed) || !removed.some(r => r && r.name === f.name)) throw Object.assign(new Error('Not deleted — the server did not remove it'), { friendly:true });
    showToast('Deleted'); vibrate(); loadMedia(true);
  } catch (err) { showToast(mediaErrMsg(err)); }
}

// ── Lightbox ──────────────────────────────────────────────────
function updateLbNav() {
  getEl('lb-prev').style.visibility = lbIdx > 0 ? 'visible' : 'hidden';
  getEl('lb-next').style.visibility = lbIdx < mediaAll.length - 1 ? 'visible' : 'hidden';
  getEl('lb-count').textContent = `${lbIdx + 1} / ${mediaAll.length}`;
}
async function openLightbox(idx) {
  const f = mediaAll[idx]; if (!f) return;
  lbIdx = idx; lbUrl = '';
  const token = ++lbToken;
  getEl('lightbox').classList.add('open');
  getEl('lightbox-content').innerHTML = '<div class="empty-state">Loading…</div>';
  getEl('lb-save').style.visibility = 'hidden';
  getEl('lb-share').style.display = 'none';
  updateLbNav();
  try {
    const url = (await signPaths([f.name]))[f.name];
    if (!url) throw new Error('no signed url');
    if (token !== lbToken) return; // user moved on / closed while we were signing
    lbUrl = url;
    getEl('lightbox-content').innerHTML = isVideoFile(f)
      ? `<video src="${escapeHtml(url)}" controls autoplay playsinline></video>`
      : `<img src="${escapeHtml(url)}" alt="">`;
    const save = getEl('lb-save');
    save.href = url + '&download=' + encodeURIComponent(f.name);
    save.style.visibility = 'visible';
    getEl('lb-share').style.display = navigator.share ? '' : 'none';
  } catch (err) {
    if (token === lbToken) getEl('lightbox-content').innerHTML = '<div class="empty-state">Could not load this item</div>';
  }
}
function closeLightbox() {
  lbToken++; lbIdx = -1; lbUrl = '';
  getEl('lightbox').classList.remove('open');
  getEl('lightbox-content').innerHTML = ''; // also stops any playing video
}
function lbStep(d) {
  const n = lbIdx + d;
  if (lbIdx < 0 || n < 0 || n >= mediaAll.length) return;
  openLightbox(n);
}
async function lbShare() {
  const f = mediaAll[lbIdx]; if (!f || !lbUrl) return;
  try {
    showToast('Preparing…');
    const blob = await (await fetch(lbUrl)).blob();
    const file = new File([blob], f.name, { type: blob.type || fileMime(f) });
    if (navigator.canShare && navigator.canShare({ files:[file] })) await navigator.share({ files:[file] });
    else showToast('Sharing files is not supported here — use Save');
  } catch (err) { if (err && err.name !== 'AbortError') showToast('Could not share'); }
}

// One delegated listener per area — no file names or URLs in inline handlers.
getEl('media-grid').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); deleteMedia(Number(del.dataset.del)); return; }
  const item = e.target.closest('.media-item');
  if (item) openLightbox(Number(item.dataset.idx));
});
getEl('media-more').addEventListener('click', () => { mediaShown += MEDIA_PAGE; renderMediaPage(false); });
getEl('lightbox').addEventListener('click', e => {
  // Close only on the dark backdrop (or the close button) — taps on the photo/video and its controls stay open.
  if (e.target.id === 'lightbox' || e.target.id === 'lightbox-content' || e.target.closest('#lb-close')) closeLightbox();
  else if (e.target.closest('#lb-prev')) lbStep(-1);
  else if (e.target.closest('#lb-next')) lbStep(1);
  else if (e.target.closest('#lb-share')) lbShare();
});
getEl('lightbox').addEventListener('touchstart', e => {
  lbTouch = (e.target.tagName === 'VIDEO' || e.touches.length !== 1) ? null : { x:e.touches[0].clientX, y:e.touches[0].clientY };
}, { passive:true });
getEl('lightbox').addEventListener('touchend', e => {
  if (!lbTouch) return;
  const t = e.changedTouches[0], dx = t.clientX - lbTouch.x, dy = t.clientY - lbTouch.y;
  lbTouch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) lbStep(dx < 0 ? 1 : -1); // swipe left = older
}, { passive:true });
document.addEventListener('keydown', e => {
  if (lbIdx < 0) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowLeft')  lbStep(-1);
  else if (e.key === 'ArrowRight') lbStep(1);
});
