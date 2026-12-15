// Buyer workspace (steps 3.2, 3.3, 3.5): send a requirement, see it read into lines, correct and confirm.
// Text, Excel, Word and text PDFs are turned into text here in the browser (no AI cost);
// photos and scanned PDFs are uploaded privately and read by the AI.
window.RFQ = (function(){
const LIBS = {
  pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  mammoth: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
};
const loaded = {};
const loadScript = src => loaded[src] || (loaded[src] = new Promise((ok, bad) => {
  const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('Could not load a file reader. Check your connection and try again.'));
  document.head.appendChild(s);
}));
const MAX_MB = 20, MAX_UPLOADS = 6;

let SB, U, B, app, esc, toast, CATS = {}, files = [], current = null, lines = [], removed = [], pollTimer = null;
const $ = id => document.getElementById(id);
const sizeMB = f => (f.size / 1048576).toFixed(1);
const ext = n => (String(n).toLowerCase().match(/\.([a-z0-9]+)$/) || [,''])[1];
const kindOf = f => {
  const e = ext(f.name);
  if (f.type.startsWith('image/') || ['jpg','jpeg','png','webp','heic','gif'].includes(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (['xlsx','xls','xlsm','csv'].includes(e)) return 'excel';
  if (e === 'docx') return 'word';
  if (['txt','text'].includes(e)) return 'text';
  return 'other';
};

// ---------- reading files in the browser ----------
async function pdfText(file){
  await loadScript(LIBS.pdf);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
  const doc = await window.pdfjsLib.getDocument({data: await file.arrayBuffer()}).promise;
  let out = [], chars = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows = new Map();
    for (const it of tc.items) { const y = Math.round(it.transform[5]); rows.set(y, (rows.get(y) || '') + it.str + ' '); }
    const page = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(r => r[1].replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    chars += page.length; out.push(page);
  }
  return { text: out.join('\n'), scanned: chars < 80 * doc.numPages };
}
async function excelText(file){
  await loadScript(LIBS.xlsx);
  const wb = window.XLSX.read(await file.arrayBuffer(), {type: 'array'});
  return wb.SheetNames.map(n => {
    const csv = window.XLSX.utils.sheet_to_csv(wb.Sheets[n], {blankrows: false}).split('\n').filter(l => l.replace(/,/g, '').trim()).join('\n');
    return csv ? `Sheet: ${n}\n${csv}` : '';
  }).filter(Boolean).join('\n');
}
async function wordText(file){
  await loadScript(LIBS.mammoth);
  const {value: html} = await window.mammoth.convertToHtml({arrayBuffer: await file.arrayBuffer()});
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('tr').forEach(tr => { tr.textContent = [...tr.children].map(td => td.textContent.trim()).filter(Boolean).join('\t') + '\n'; });
  d.querySelectorAll('p,li,h1,h2,h3,h4').forEach(p => p.append('\n'));
  return d.body.textContent.replace(/\n{2,}/g, '\n').trim();
}
async function shrinkImage(file){
  // photos are resized to at most 2000 px so they upload fast and stay within the AI's image limit
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 3 * 1048576 && file.type !== 'image/heic') return file;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {type: 'image/jpeg'});
  } catch { return file; }
}

// ---------- views ----------
function mount(ctx){
  ({SB, U, B, app, esc, toast} = ctx);
  const num = (v, d, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  SB.rpc('setting_int', {p_key: 'rfq_max_lines', p_default: 50, p_min: 1, p_max: 100}).then(({data}) => { MAX_LINES = num(data, 50, 1, 100); const s = document.getElementById('maxl'); if (s) s.textContent = MAX_LINES; }, () => {});
  SB.rpc('setting_int', {p_key: 'rfq_lines_per_page', p_default: 10, p_min: 5, p_max: 50}).then(({data}) => { PER_PAGE = num(data, 10, 5, 50); }, () => {});
  SB.from('categories').select('id,category,subcategory').then(({data}) => { (data || []).forEach(c => CATS[c.id] = `${c.category} › ${c.subcategory}`); });
  composer();
}

// limits come from Supabase platform_settings (rfq_max_lines, rfq_lines_per_page); these are the fallbacks
let MAX_LINES = 50, PER_PAGE = 10;
let page = 0;
function composer(){
  clearTimeout(pollTimer); current = null;
  app.innerHTML = `<div class="card" style="max-width:820px;margin:24px auto">
      <h2>What do you need?</h2>
      <p class="sub">Paste an RFQ or item list, or attach a PDF, Excel, Word file or photo. We'll read it into lines for you to check. Up to <span id="maxl">${MAX_LINES}</span> lines per requirement.</p>
      <textarea id="txt" rows="7" placeholder="e.g. 2 x 1/2&quot; ball valve, Class 150, RF, Alloy C276 trim&#10;or paste your whole RFQ here" style="width:100%;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--field);font:inherit;resize:vertical"></textarea>
      <div id="flist" class="chips" style="margin-top:10px"></div>
      <div class="row" style="margin-top:12px;justify-content:space-between">
        <label class="btn ghost" style="cursor:pointer">+ Attach files<input id="fin" type="file" multiple accept=".pdf,.xlsx,.xls,.xlsm,.csv,.docx,.txt,image/*" style="display:none"></label>
        <button class="btn" id="send">Read my requirement</button>
      </div>
      <p class="sm" id="err" style="color:var(--red);min-height:1em;margin:8px 0 0"></p>
      <p class="sm mut" style="margin:4px 0 0">Up to ${MAX_MB} MB per file. Old .doc and .xls files: please save as .docx or .xlsx, or paste the text.</p>
    </div>
    <div class="card" style="max-width:820px;margin:0 auto 24px"><h3 style="font-size:17px;margin-bottom:8px">Your requirements</h3><div id="hist" class="sm mut">Loading…</div></div>`;
  files = [];
  $('fin').onchange = e => { for (const f of e.target.files) addFile(f); e.target.value = ''; };
  const ta = $('txt');
  ta.addEventListener('dragover', e => e.preventDefault());
  ta.addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); for (const f of e.dataTransfer.files) addFile(f); } });
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); fs.forEach(addFile); } });
  $('send').onclick = send;
  history();
}

function addFile(f){
  $('err').textContent = '';
  if (f.size > MAX_MB * 1048576) { $('err').textContent = `${f.name} is ${sizeMB(f)} MB. The limit is ${MAX_MB} MB.`; return; }
  const k = kindOf(f);
  if (k === 'other') { $('err').textContent = `${f.name}: this file type can't be read. Use PDF, Excel, Word, a photo, or paste the text.`; return; }
  files.push(f); drawFiles();
}
function drawFiles(){
  $('flist').innerHTML = files.map((f, i) => `<span class="chip on" style="cursor:default">${esc(f.name)} · ${sizeMB(f)} MB <button class="x" data-rm="${i}" aria-label="Remove ${esc(f.name)}" style="font-size:16px;padding:0 0 0 6px">×</button></span>`).join('');
  app.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { files.splice(+b.dataset.rm, 1); drawFiles(); });
}

async function send(){
  const btn = $('send'), err = $('err'); err.textContent = '';
  const typed = $('txt').value.trim();
  if (!typed && !files.length) { err.textContent = 'Paste your requirement or attach a file first.'; return; }
  btn.disabled = true; btn.textContent = 'Preparing…';
  try {
    const id = crypto.randomUUID();
    const parts = typed ? [typed] : [], uploads = [];
    for (const f of files) {
      const k = kindOf(f);
      btn.textContent = `Reading ${f.name}…`;
      if (k === 'text') parts.push(`--- FILE: ${f.name} ---\n${await f.text()}`);
      else if (k === 'excel') parts.push(`--- FILE: ${f.name} ---\n${await excelText(f)}`);
      else if (k === 'word') parts.push(`--- FILE: ${f.name} ---\n${await wordText(f)}`);
      else if (k === 'pdf') { const r = await pdfText(f); if (r.scanned) uploads.push({f, kind: 'pdf'}); else parts.push(`--- FILE: ${f.name} ---\n${r.text}`); }
      else uploads.push({f: await shrinkImage(f), kind: 'image'});
    }
    if (uploads.length > MAX_UPLOADS) throw new Error(`Up to ${MAX_UPLOADS} photos or scanned PDFs per requirement. Please send the rest separately.`);
    const meta = [];
    for (const [i, u] of uploads.entries()) {
      btn.textContent = `Uploading ${u.f.name}…`;
      const path = `${U.id}/${id}/${i + 1}-${u.f.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`;
      const {error} = await SB.storage.from('rfq-files').upload(path, u.f, {contentType: u.f.type || undefined});
      if (error) throw error;
      meta.push({path, name: u.f.name, kind: u.kind, mime: u.f.type || 'image/jpeg'});
    }
    const text = parts.join('\n\n').slice(0, 200000);
    const {error} = await SB.from('rfqs').insert({id, input_text: text || null, files: meta});
    if (error) throw error;
    await SB.functions.invoke('rfq-read', {body: {rfq_id: id}});
    open(id, true);
  } catch (e) {
    err.textContent = (e && e.message) || String(e);
    btn.disabled = false; btn.textContent = 'Read my requirement';
  }
}

async function history(){
  const {data, error} = await SB.from('rfqs').select('id,title,status,created_at').order('created_at', {ascending: false}).limit(20);
  const h = $('hist'); if (!h) return;
  if (error) { h.textContent = 'Could not load your requirements.'; return; }
  if (!data.length) { h.textContent = 'Nothing yet. Your requirements will appear here.'; return; }
  const label = {queued: 'Reading…', reading: 'Reading…', read: 'Check lines', failed: 'Could not read', confirmed: 'Confirmed'};
  h.innerHTML = data.map(r => `<div class="item" style="cursor:pointer" data-open="${r.id}"><div><b style="color:var(--ink)">${esc(r.title || 'Requirement')}</b>
      <div class="sm mut">${new Date(r.created_at).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}</div></div>
      <span class="${r.status === 'confirmed' ? 'ok' : r.status === 'failed' ? 'bad' : r.status === 'read' ? 'pend' : 'mut'} sm">${label[r.status]}</span></div>`).join('');
  h.querySelectorAll('[data-open]').forEach(d => d.onclick = () => open(d.dataset.open));
}

async function open(id, fresh){
  clearTimeout(pollTimer);
  const {data: r, error} = await SB.from('rfqs').select('*').eq('id', id).single();
  if (error) { toast('Could not open this requirement.'); return; }
  current = r;
  if (r.status === 'queued' || r.status === 'reading') {
    const started = new Date(r.created_at).getTime();
    const secs = Math.round((Date.now() - started) / 1000);
    app.innerHTML = `<div class="card" style="max-width:820px;margin:24px auto;text-align:center;padding:40px 24px">
      <div class="spin" aria-hidden="true" style="width:34px;height:34px;border:3px solid var(--line);border-top-color:var(--blue);border-radius:50%;margin:0 auto 16px;animation:sp 1s linear infinite"></div>
      <h2>Reading your requirement…</h2><p class="sub">Usually 10 to 40 seconds. Big lists and photos take longer.</p>
      <p class="sm mut">${secs}s</p><button class="btn ghost" id="back">Back</button></div>
      <style>@keyframes sp{to{transform:rotate(360deg)}}</style>`;
    $('back').onclick = composer;
    if (secs > 240) { app.querySelector('h2').textContent = 'This is taking longer than usual.'; app.querySelector('.sub').textContent = 'Please come back in a minute, or try again.'; return; }
    pollTimer = setTimeout(() => { if (current && current.id === id) open(id); }, 3000);
    return;
  }
  if (r.status === 'failed') {
    app.innerHTML = `<div class="card" style="max-width:820px;margin:24px auto"><h2>We couldn't read this one.</h2>
      <p class="sub">${esc(r.error || 'Something went wrong.')}</p><p class="sm mut">Try pasting the items as text, or a clearer photo.</p>
      <button class="btn" id="back">Send another</button></div>`;
    $('back').onclick = composer; return;
  }
  const {data: ls} = await SB.from('rfq_lines').select('*').eq('rfq_id', id).order('line_no');
  lines = (ls || []).map(l => ({...l})); removed = []; page = 0;
  review(fresh);
}

function review(fresh){
  const r = current, done = r.status === 'confirmed', res = r.result || {};
  const meta = [res.reference && `Ref: ${res.reference}`, res.delivery_location && `Delivery: ${res.delivery_location}`, res.deadline && `Due: ${res.deadline}`].filter(Boolean).map(esc).join(' · ');
  const notes = lines.reduce((n, l) => n + (l.missing?.length ? 1 : 0), 0);
  app.innerHTML = `<div class="card" style="max-width:980px;margin:24px auto">
    <div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2>${esc(r.title || 'Your requirement')}</h2>
      <p class="sub" style="margin:4px 0 0">${lines.length} line${lines.length === 1 ? '' : 's'}${meta ? ' · ' + meta : ''}</p></div>
      <button class="btn ghost" id="back">← All requirements</button></div>
    ${done ? `<div class="note" style="margin-top:14px">✓ Confirmed. Supplier matching opens in the next update.</div>`
           : `<div class="note" style="margin-top:14px">Check each line. Fix anything we misread, remove lines you don't need, then confirm.${notes ? ` <b>${notes} line${notes === 1 ? '' : 's'}</b> could use more detail for an exact match.` : ''}</div>`}
    ${res.total_lines > (res.max_lines || MAX_LINES) ? `<div class="note" style="margin-top:10px;border-color:var(--amber)">This RFQ has <b>${esc(res.total_lines)} lines</b>. We read the first ${esc(res.max_lines || MAX_LINES)}. Please send the rest as a new requirement, up to ${MAX_LINES} lines at a time.</div>` : ''}
    <div id="lines" style="margin-top:6px"></div>
    <div id="pager" class="row" style="margin-top:10px;justify-content:center;gap:10px"></div>
    ${done ? '' : `<div class="row" style="margin-top:14px;justify-content:space-between"><button class="btn ghost" id="addl">+ Add a line</button>
      <button class="btn" id="confirm">Confirm ${lines.length} line${lines.length === 1 ? '' : 's'}</button></div>`}
    <p class="sm" id="err" style="color:var(--red);min-height:1em;margin:8px 0 0"></p></div>`;
  $('back').onclick = composer;
  drawLines(done);
  if (!done) { $('addl').onclick = () => { if (lines.length >= MAX_LINES) { $('err').textContent = `Up to ${MAX_LINES} lines per requirement. Send more lines as a new requirement.`; return; } lines.push({id: null, line_no: (lines.at(-1)?.line_no || 0) + 1, description: '', quantity: null, unit: 'EA', missing: [], checks: [], _new: true, _dirty: true}); page = Math.floor((lines.length - 1) / PER_PAGE); drawLines(false); }; $('confirm').onclick = confirm; }
  if (fresh) toast(`Read ${lines.length} line${lines.length === 1 ? '' : 's'}. Please check them.`);
}

function drawLines(done){
  const box = $('lines');
  const pages = Math.max(1, Math.ceil(lines.length / PER_PAGE));
  page = Math.min(Math.max(0, page), pages - 1);
  const start = page * PER_PAGE;
  box.innerHTML = lines.slice(start, start + PER_PAGE).map((l, j) => { const i = start + j;
    const cat = l.category_id ? CATS[l.category_id] || '' : '';
    const tag = cat ? `<span class="pill" style="border-color:var(--blue);color:var(--blue)">${esc(cat)}</span>`
              : l.proposed_category ? `<span class="pill" title="Not in our product list yet">New: ${esc(l.proposed_category.replace(/>/g, '›'))}</span>` : '';
    const facts = [l.size, l.rating, l.material, l.end_connection, l.standard, l.brand && `Brand: ${l.brand}`, l.part_no && `P/N: ${l.part_no}`].filter(Boolean).map(esc).join(' · ');
    return `<div class="item" style="align-items:flex-start;gap:12px;padding:14px 0">
      <div class="sm mut" style="width:34px;padding-top:10px">${esc(l.line_no)}</div>
      <div style="flex:1">
        ${done ? `<div style="white-space:pre-wrap">${esc(l.description)}</div>` : `<textarea data-f="description" data-i="${i}" rows="${Math.min(6, Math.max(2, Math.ceil((l.description || '').length / 90)))}" style="width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--field);font:inherit;font-size:14px;resize:vertical" placeholder="Describe the item">${esc(l.description)}</textarea>`}
        <div class="row" style="gap:6px;margin-top:6px">${l.item ? `<b class="sm">${esc(l.item)}</b>` : ''}${tag}</div>
        ${facts ? `<div class="sm mut" style="margin-top:4px">${facts}</div>` : ''}
        ${l.missing?.length ? `<div class="sm" style="margin-top:6px;color:var(--amber)">Missing: ${l.missing.map(esc).join(', ')}</div>` : ''}
        ${l.checks?.length ? `<div class="sm mut" style="margin-top:4px">Technical check, please verify: ${l.checks.map(esc).join(' · ')}</div>` : ''}
      </div>
      <div style="width:150px">
        ${done ? `<div style="text-align:right"><b>${l.quantity ?? '—'}</b> ${esc(l.unit || '')}</div>`
               : `<div class="row" style="gap:6px;flex-wrap:nowrap"><input data-f="quantity" data-i="${i}" inputmode="decimal" value="${l.quantity ?? ''}" placeholder="Qty" style="width:72px;padding:8px"><input data-f="unit" data-i="${i}" value="${esc(l.unit || '')}" placeholder="Unit" style="width:64px;padding:8px"></div>
                  <button class="x" data-del="${i}" style="font-size:13px;margin-top:6px">Remove</button>`}
      </div></div>`;
  }).join('') || '<p class="mut">No lines. Add one below.</p>';
  const pg = $('pager');
  if (pg) {
    pg.innerHTML = pages > 1 ? `<button class="btn ghost" id="pprev" ${page === 0 ? 'disabled' : ''}>← Previous</button>
      <span class="sm">Page <b>${page + 1}</b> of ${pages} · lines ${start + 1}–${Math.min(start + PER_PAGE, lines.length)} of ${lines.length}</span>
      <button class="btn ghost" id="pnext" ${page >= pages - 1 ? 'disabled' : ''}>Next →</button>` : '';
    const go = d => { page += d; drawLines(done); $('lines').scrollIntoView({behavior: 'smooth', block: 'start'}); };
    if (pages > 1) { $('pprev').onclick = () => go(-1); $('pnext').onclick = () => go(1); }
  }
  if (done) return;
  box.querySelectorAll('[data-f]').forEach(el => el.oninput = () => {
    const l = lines[+el.dataset.i], f = el.dataset.f;
    l[f] = f === 'quantity' ? (el.value.trim() === '' ? null : Number(el.value.replace(',', '.'))) : el.value;
    l._dirty = true;
  });
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const [l] = lines.splice(+b.dataset.del, 1); if (l.id) removed.push(l.id);
    drawLines(false); const c = $('confirm'); if (c) c.textContent = `Confirm ${lines.length} line${lines.length === 1 ? '' : 's'}`;
  });
}

async function confirm(){
  const btn = $('confirm'), err = $('err'); err.textContent = '';
  if (!lines.length) { err.textContent = 'There are no lines to confirm.'; return; }
  const bad = lines.find(l => !String(l.description || '').trim());
  if (bad) { page = Math.floor(lines.indexOf(bad) / PER_PAGE); drawLines(false); $('err').textContent = `Line ${bad.line_no} has no description.`; return; }
  const badQ = lines.find(l => l.quantity != null && !(l.quantity > 0));
  if (badQ) { page = Math.floor(lines.indexOf(badQ) / PER_PAGE); drawLines(false); $('err').textContent = `Line ${badQ.line_no}: quantity must be a number above 0.`; return; }
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    if (removed.length) { const {error} = await SB.from('rfq_lines').delete().in('id', removed); if (error) throw error; removed = []; }
    for (const l of lines.filter(x => x._dirty)) {
      const row = {description: l.description.trim(), quantity: l.quantity, unit: (l.unit || '').trim() || null};
      const q = l.id ? SB.from('rfq_lines').update(row).eq('id', l.id) : SB.from('rfq_lines').insert({...row, rfq_id: current.id, line_no: l.line_no});
      const {error} = await q; if (error) throw error;
      l._dirty = false;
    }
    const {error} = await SB.from('rfqs').update({status: 'confirmed'}).eq('id', current.id);
    if (error) throw error;
    toast('Confirmed.'); open(current.id);
  } catch (e) {
    err.textContent = (e && e.message) || String(e);
    btn.disabled = false; btn.textContent = `Confirm ${lines.length} line${lines.length === 1 ? '' : 's'}`;
  }
}

return { mount };
})();
