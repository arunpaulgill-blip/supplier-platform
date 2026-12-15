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

let SB, U, B, app, esc, toast, CATS = {}, files = [], current = null, lines = [], removed = [], pollTimer = null, MATCH = {}, openAll = {}, FILTER = 'both', CONTACTS = {};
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
  app.innerHTML = `<div class="card" style="max-width:980px;margin:24px auto">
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
    <div class="card" style="max-width:980px;margin:0 auto 24px"><h3 style="font-size:17px;margin-bottom:8px">Your requirements</h3><div id="hist" class="sm mut">Loading…</div></div>`;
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

// ---- 4.5 tracker: the buyer's requirements with progress, and a history download (Excel) ----
const fmtDate = d => new Date(d).toLocaleString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});
const STATUS = {queued: ['Reading…', 'mut'], reading: ['Reading…', 'mut'], read: ['Check lines', 'pend'], failed: ['Could not read', 'bad'], confirmed: ['Confirmed', 'ok']};
async function history(){
  const [{data, error}, gu] = await Promise.all([SB.rpc('my_rfq_history', {p_with_lines: false, p_limit: 100}), SB.rpc('my_gap_updates')]);
  const h = $('hist'); if (!h) return;
  const ups = (gu && !gu.error && gu.data) || [];
  if (ups.length) h.insertAdjacentHTML('beforebegin', `<div class="note" style="border:1px solid var(--green)">${ups.map(u => `Good news: suppliers now found for <b>${u.lines} line${u.lines === 1 ? '' : 's'}</b> in <a href="#" data-upd="${esc(u.rfq_id)}">${esc(u.title || 'your requirement')}</a>.`).join('<br>')}</div>`);
  h.parentElement.querySelectorAll('[data-upd]').forEach(a => a.onclick = e => { e.preventDefault(); open(a.dataset.upd); });
  if (error) { h.textContent = 'Could not load your requirements.'; return; }
  if (!data.length) { h.textContent = 'Nothing yet. Your requirements will appear here.'; return; }
  const n = k => data.filter(r => r.status === k).length;
  h.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;gap:10px">
      <span class="sm mut">${data.length} requirement${data.length === 1 ? '' : 's'} · ${n('confirmed')} confirmed${n('read') ? ` · <b style="color:var(--amber)">${n('read')} to check</b>` : ''}</span>
      <button class="btn ghost" id="dl" style="padding:6px 14px;font-size:13px">Download history (Excel)</button></div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px;color:var(--ink)">
      <thead><tr class="mut" style="text-align:left;font-size:12px"><th style="padding:6px 8px 6px 0">Requirement</th><th style="padding:6px 8px">Lines</th><th style="padding:6px 8px">Suppliers found</th><th style="padding:6px 8px">Contacted</th><th style="padding:6px 8px">Status</th></tr></thead>
      <tbody>${data.map(r => `<tr data-open="${esc(r.id)}" style="border-top:1px solid var(--line);cursor:pointer">
        <td style="padding:9px 8px 9px 0"><b>${esc(r.title || 'Requirement')}</b><div class="sm mut">${fmtDate(r.created_at)}${r.reference ? ' · ' + esc(r.reference) : ''}${r.delivery ? ' · ' + esc(r.delivery) : ''}</div></td>
        <td style="padding:9px 8px">${r.lines || '–'}</td>
        <td style="padding:9px 8px">${r.status === 'confirmed' ? `<b>${r.matched_lines}</b> of ${r.lines} lines` : '–'}</td>
        <td style="padding:9px 8px">${r.contacted?.length ? `<span title="${esc(r.contacted.join(', '))}">${r.contacted.length} supplier${r.contacted.length === 1 ? '' : 's'}</span>` : '–'}</td>
        <td style="padding:9px 8px"><span class="${STATUS[r.status][1]} sm">${STATUS[r.status][0]}</span></td></tr>`).join('')}</tbody></table></div>`;
  h.querySelectorAll('[data-open]').forEach(d => d.onclick = () => open(d.dataset.open));
  $('dl').onclick = download;
}
async function download(){
  const b = $('dl'); b.disabled = true; b.textContent = 'Preparing…';
  try {
    const [{data, error}] = await Promise.all([SB.rpc('my_rfq_history', {p_with_lines: true, p_limit: 500}), loadScript(LIBS.xlsx)]);
    if (error) throw error;
    const X = window.XLSX, d = v => v ? new Date(v) : '';
    const reqs = data.map(r => ({'Date': d(r.created_at), 'Requirement': r.title || '', 'Reference': r.reference || '', 'Status': STATUS[r.status][0],
      'Lines': r.lines || 0, 'Lines with suppliers': r.status === 'confirmed' ? r.matched_lines : '', 'Delivery': r.delivery || '', 'Source from': r.source_from || '',
      'Incoterms': r.incoterms || '', 'Suppliers contacted': (r.contacted || []).join(', '), 'Confirmed on': d(r.confirmed_at)}));
    const items = data.flatMap(r => (r.line_items || []).map(l => ({'Requirement': r.title || '', 'Reference': r.reference || '', 'Line': l.line_no,
      'Description': l.description, 'Quantity': l.quantity ?? '', 'Unit': l.unit || '', 'Product type': l.product_type || 'Not in our list yet',
      'Suppliers found': r.status === 'confirmed' ? l.suppliers : '', 'Top suppliers': (l.top || []).join(', ')})));
    const wb = X.utils.book_new();
    const add = (rows, name, widths) => { const ws = X.utils.json_to_sheet(rows.length ? rows : [{}], {cellDates: true, dateNF: 'dd mmm yyyy hh:mm'}); ws['!cols'] = widths.map(w => ({wch: w})); X.utils.book_append_sheet(wb, ws, name); };
    add(reqs, 'Requirements', [18, 50, 16, 14, 7, 12, 22, 12, 10, 50, 18]);
    add(items, 'Lines', [40, 16, 6, 70, 9, 7, 34, 10, 60]);
    X.writeFile(wb, `Requirements history ${new Date().toISOString().slice(0, 10)}.xlsx`);
  } catch (e) { toast((e && e.message) || 'Could not prepare the download.'); }
  b.disabled = false; b.textContent = 'Download history (Excel)';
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
  lines = (ls || []).map(l => ({...l})); removed = []; page = 0; MATCH = {}; openAll = {}; CONTACTS = {};
  if (r.status === 'confirmed') {
    const {data: m, error: me} = await SB.rpc('match_rfq', {p_rfq: id});
    if (!me && m) { (m.lines || []).forEach(x => MATCH[x.line_id] = x); MATCH._n = (m.lines || []).length; SB.rpc('mark_gaps_seen', {p_rfq: id}).then(() => {}, () => {}); } else MATCH._error = true;
    FILTER = ['local', 'international', 'both'].includes(r.answers?.source_from) ? r.answers.source_from : 'both';
  }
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
    ${done ? `<div class="note" style="margin-top:14px">✓ Confirmed. Best coverage first, then suppliers under each line.${MATCH._error ? ' <span style="color:var(--red)">Could not load suppliers, please refresh.</span>' : ''}</div>${answersSummary(r.answers)}<div id="restop"></div>`
           : `<div class="note" style="margin-top:14px"><b>Step 1 of 2:</b> check each line. Fix anything we misread, remove lines you don't need, add any missing quantity.${notes ? ` <b>${notes} line${notes === 1 ? '' : 's'}</b> could use more detail for an exact match.` : ''}</div>`}
    ${res.total_lines > (res.max_lines || MAX_LINES) ? `<div class="note" style="margin-top:10px;border-color:var(--amber)">This RFQ has <b>${esc(res.total_lines)} lines</b>. We read the first ${esc(res.max_lines || MAX_LINES)}. Please send the rest as a new requirement, up to ${MAX_LINES} lines at a time.</div>` : ''}
    <div id="lines" style="margin-top:6px"></div>
    <div id="pager" class="row" style="margin-top:10px;justify-content:center;gap:10px"></div>
    ${done ? '' : `<div class="row" style="margin-top:14px;justify-content:space-between"><button class="btn ghost" id="addl">+ Add a line</button>
      <button class="btn" id="confirm">Next: a few quick questions →</button></div>`}
    <p class="sm" id="err" style="color:var(--red);min-height:1em;margin:8px 0 0"></p></div>`;
  $('back').onclick = composer;
  drawLines(done);
  if (done) drawTop();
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
        ${done ? matchBlock(l) : ''}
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
  if (done) {
    box.querySelectorAll('[data-all]').forEach(b => b.onclick = () => { openAll[b.dataset.all] = true; drawLines(true); });
    box.querySelectorAll('[data-src]').forEach(b => b.onclick = () => { FILTER = b.dataset.src; drawTop(); drawLines(true); });
    wireContacts(box);
    return;
  }
  box.querySelectorAll('[data-f]').forEach(el => el.oninput = () => {
    const l = lines[+el.dataset.i], f = el.dataset.f;
    l[f] = f === 'quantity' ? (el.value.trim() === '' ? null : Number(el.value.replace(',', '.'))) : el.value;
    l._dirty = true;
  });
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const [l] = lines.splice(+b.dataset.del, 1); if (l.id) removed.push(l.id);
    drawLines(false);
  });
}

// ---- 4.1 matching results under each confirmed line (contact details come in 4.3) ----
const MT = {exact: ['Exact', 'var(--green)'], partial: ['Partial', 'var(--amber)'], category: ['Category-level', 'var(--mut)']};
function matchBlock(l){
  const m = MATCH[l.id];
  if (!m) return '';
  const head = m.needs?.length ? `<div class="sm mut" style="margin-bottom:4px">Needs: ${m.needs.map(esc).join(', ')} (only suppliers who declare it are shown)</div>` : '';
  if (m.not_in_list) return `<div class="sm" style="margin-top:10px;padding:10px 12px;border:1px dashed var(--line);border-radius:10px">Not in our product list yet${m.proposed_category ? ` (${esc(m.proposed_category.replace(/>/g, '›'))})` : ''}. We'll look for suppliers and let you know.</div>`;
  if (!m.matches.length) return `<div class="sm" style="margin-top:10px;padding:10px 12px;border:1px dashed var(--line);border-radius:10px">${head}No registered supplier for this yet. We'll invite matching suppliers and notify you.</div>`;
  const vis = visible(m.matches);
  if (!vis.length) return `<div class="sm" style="margin-top:10px;padding:10px 12px;border:1px dashed var(--line);border-radius:10px">${head}No ${FILTER === 'local' ? 'local' : 'international'} supplier for this line. ${m.matches.length} ${FILTER === 'local' ? 'international' : 'local'} supplier${m.matches.length === 1 ? '' : 's'} found: <button class="x" data-src="both" style="font-size:13px">Show both</button></div>`;
  const all = openAll[l.id], list = all ? vis : vis.slice(0, 5);
  return `<div style="margin-top:10px;padding:8px 12px;border:1px solid var(--line);border-radius:10px">${head}
    ${list.map(x => `<div class="row" style="gap:8px;padding:6px 0;align-items:baseline;flex-wrap:wrap">
      <span class="pill" style="border-color:${MT[x.match][1]};color:${MT[x.match][1]}">${MT[x.match][0]}</span>
      <b class="sm">${esc(x.name)}</b><span class="sm mut">${esc([x.city, x.country].filter(Boolean).join(', '))} · ${esc(x.type || '')}</span>
      ${x.under_review ? '<span class="pill">Under review</span>' : ''}
      ${!x.local && x.serves_delivery ? `<span class="pill" style="border-color:var(--green);color:var(--green)">Delivers to ${esc(deliveryCountry())}</span>` : ''}
      ${x.unconfirmed?.length ? `<span class="sm mut">Unconfirmed: ${x.unconfirmed.map(esc).join(', ')}</span>` : ''}
      <span style="margin-left:auto">${contactBit(x.supplier_id)}</span></div>`).join('')}
    ${!all && vis.length > 5 ? `<button class="x" data-all="${l.id}" style="font-size:13px">Show all ${vis.length}</button>` : ''}
    <div class="sm mut" style="margin-top:4px">Size, rating and material: confirm with the supplier.</div></div>`;
}

// ---- 4.2 results: Source from filter and Best coverage table ----
const deliveryCountry = () => current?.answers?.delivery?.country || 'your country';
const visible = ms => ms.filter(x => FILTER === 'both' || (FILTER === 'local' ? x.local : !x.local));
function drawTop(){
  const box = $('restop'); if (!box || MATCH._error) return;
  const svc = !!current.result?.is_services;
  const ls = lines.map(l => MATCH[l.id]).filter(Boolean), n = ls.length;
  const cov = new Map();
  ls.forEach(m => visible(m.matches).forEach(x => {
    const c = cov.get(x.supplier_id) || {x, exact: 0, partial: 0, category: 0, lines: []};
    c[x.match]++; c.lines.push(m.line_no); cov.set(x.supplier_id, c);
  }));
  const rows = [...cov.values()].map(c => ({...c, total: c.exact + c.partial + c.category}))
    .sort((a, b) => b.total - a.total || (b.exact + b.partial) - (a.exact + a.partial) || b.exact - a.exact || (a.x.under_review - b.x.under_review) || a.x.name.localeCompare(b.x.name));
  const chip = (v, t) => `<button class="chip ${FILTER === v ? 'on' : ''}" data-src="${v}">${t}</button>`;
  const filt = svc ? '' : `<div class="row" style="gap:8px;align-items:center;margin:14px 0 4px"><span class="sm mut">Source from:</span>
    <div class="chips" style="margin:0">${chip('local', `Local (in ${esc(deliveryCountry())})`)}${chip('international', 'International')}${chip('both', 'Both')}</div></div>`;
  const top = rows.slice(0, 10);
  const table = n < 2 ? '' : !rows.length ? `<p class="sm mut" style="margin:10px 0">No suppliers for this filter yet.</p>` : `
    <h3 style="font-size:16px;margin:14px 0 6px">Best coverage</h3>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr class="mut" style="text-align:left;font-size:12px">
        <th style="padding:6px 8px 6px 0">Supplier</th><th style="padding:6px 8px">Location</th><th style="padding:6px 8px">Covers</th>
        <th style="padding:6px 8px;color:var(--green)">Exact</th><th style="padding:6px 8px;color:var(--amber)">Partial</th><th style="padding:6px 8px">Category-level</th></tr></thead>
      <tbody>${top.map(c => `<tr style="border-top:1px solid var(--line)">
        <td style="padding:8px 8px 8px 0"><b>${esc(c.x.name)}</b>${c.x.under_review ? ' <span class="pill">Under review</span>' : ''}<div class="sm mut">${esc(c.x.type || '')}</div><div style="margin-top:4px">${contactBit(c.x.supplier_id)}</div></td>
        <td style="padding:8px">${esc([c.x.city, c.x.country].filter(Boolean).join(', '))}${!c.x.local && c.x.serves_delivery ? `<div class="sm" style="color:var(--green)">Delivers to ${esc(deliveryCountry())}</div>` : ''}</td>
        <td style="padding:8px;white-space:nowrap"><b>${c.total} of ${n}</b> lines<div class="sm mut" title="Line numbers">Lines ${c.lines.sort((a, b) => a - b).join(', ')}</div></td>
        <td style="padding:8px">${c.exact || '–'}</td><td style="padding:8px">${c.partial || '–'}</td><td style="padding:8px">${c.category || '–'}</td></tr>`).join('')}</tbody>
    </table></div>
    ${rows.length > 10 ? `<p class="sm mut">Top 10 of ${rows.length} suppliers.</p>` : ''}
    <h3 style="font-size:16px;margin:18px 0 0">Suppliers per line</h3>`;
  box.innerHTML = filt + table;
  box.querySelectorAll('[data-src]').forEach(b => b.onclick = () => { FILTER = b.dataset.src; drawTop(); drawLines(true); });
  wireContacts(box);
}

// ---- 4.3 Show contact: details come from the database only for suppliers in this buyer's results; each first view is counted ----
function contactBit(id){
  const c = CONTACTS[id];
  if (!c) return `<button class="btn ghost" data-sc="${esc(id)}" style="padding:4px 12px;font-size:13px">Show contact</button>`;
  const rows = [c.contact_name && `${c.contact_name}${c.position ? ' · ' + c.position : ''}`, c.email, c.phone || c.company_phone, c.website && String(c.website).replace(/^https?:\/\//i, '')].filter(Boolean);
  return `<span class="sm" style="display:inline-block;text-align:left;padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--field);user-select:text">
    ${rows.map(esc).join('<br>')}<br><button class="x" data-copy="${esc(id)}" style="font-size:12px;padding:2px 0">Copy</button></span>`;
}
function wireContacts(root){
  root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    const c = CONTACTS[b.dataset.copy]; if (!c) return;
    const text = [c.name, c.contact_name && `${c.contact_name}${c.position ? ', ' + c.position : ''}`, c.email, c.phone || c.company_phone, c.website].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(text); toast('Contact copied.'); } catch (e) { toast('Select the text to copy it.'); }
  });
  root.querySelectorAll('[data-sc]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Loading…';
    const {data, error} = await SB.rpc('show_contact', {p_rfq: current.id, p_supplier: b.dataset.sc});
    if (error) { b.disabled = false; b.textContent = 'Show contact'; toast(error.message || 'Could not load the contact.'); return; }
    CONTACTS[b.dataset.sc] = data;
    drawTop(); drawLines(true);
  });
}

// Step 1 done: check the lines, save edits, then go to the quick questions
async function confirm(){
  const btn = $('confirm'), err = $('err'); err.textContent = '';
  if (!lines.length) { err.textContent = 'There are no lines to confirm.'; return; }
  const jump = (l, msg) => { page = Math.floor(lines.indexOf(l) / PER_PAGE); drawLines(false); $('err').textContent = msg; };
  const bad = lines.find(l => !String(l.description || '').trim());
  if (bad) return jump(bad, `Line ${bad.line_no} has no description.`);
  const noQ = lines.find(l => l.quantity == null);
  if (noQ) return jump(noQ, `Line ${noQ.line_no} needs a quantity.`);
  const badQ = lines.find(l => !(l.quantity > 0));
  if (badQ) return jump(badQ, `Line ${badQ.line_no}: quantity must be a number above 0.`);
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    if (removed.length) { const {error} = await SB.from('rfq_lines').delete().in('id', removed); if (error) throw error; removed = []; }
    for (const l of lines.filter(x => x._dirty)) {
      const row = {description: l.description.trim(), quantity: l.quantity, unit: (l.unit || '').trim() || null};
      if (l.id) { const {error} = await SB.from('rfq_lines').update(row).eq('id', l.id); if (error) throw error; }
      else { const {data, error} = await SB.from('rfq_lines').insert({...row, rfq_id: current.id, line_no: l.line_no}).select('id').single(); if (error) throw error; l.id = data.id; }
      l._dirty = false;
    }
    A = {...(current.answers || {})};
    questions();
  } catch (e) {
    err.textContent = (e && e.message) || String(e);
    btn.disabled = false; btn.textContent = 'Next: a few quick questions →';
  }
}

// ---- Step 2: quick questions (3.4). Plain website code, no AI. ----
let A = {};
const CERTS = ['MTC EN 10204 3.1', 'MTC EN 10204 3.2', 'Third-party inspection', 'Calibration certificate', 'Certificate of origin'];
const INCO = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP', 'Not sure'];
function splitPlace(t){
  const p = String(t || '').split(',').map(x => x.trim()).filter(Boolean);
  return p.length >= 2 ? {city: p.slice(0, -1).join(', '), country: p.at(-1)} : null;
}
function placeText(d){ return d ? [d.city, d.country].filter(Boolean).join(', ') : ''; }
function questionList(){
  const svc = !!current.result?.is_services;
  const places = [];
  const add = d => { if (d && d.city && d.country && !places.some(x => placeText(x).toLowerCase() === placeText(d).toLowerCase())) places.push(d); };
  add(splitPlace(current.result?.delivery_location));
  if (B && B.city && B.country) add({city: B.city, country: B.country});
  const country = A.delivery?.country || places[0]?.country || 'my country';
  const brands = [...new Set(lines.map(l => (l.brand || '').trim()).filter(Boolean))].slice(0, 4);
  return [
    {k: 'delivery', req: true, q: svc ? 'Where is the job?' : 'Where should it be delivered?', place: true,
     opts: places.map(d => [placeText(d), placeText(d), d])},
    {k: 'source_from', req: true, q: 'Where should suppliers come from?',
     opts: svc ? [['local', `Local (in ${country})`]] // plan: services are local, no International option
               : [['local', `Local (in ${country})`], ['international', 'International'], ['both', 'Both']]},
    !svc && {k: 'incoterms', q: 'Delivery terms (Incoterms)?', opts: INCO.map(x => [x, x]), type: 'Or type, e.g. DDP Jubail'},
    {k: 'makes', q: 'Any approved makes or brands?', opts: [['Any make', 'Any make is fine'], ...(brands.length ? [[`As in the RFQ: ${brands.join(', ')}`, `As in the RFQ (${brands.join(', ')})`]] : [])], type: 'Or list them, e.g. Fisher, Cameron'},
    {k: 'certificates', q: 'Which certificates do you need?', multi: true, opts: CERTS.map(x => [x, x]), none: 'None needed', type: 'Other certificate'},
  ].filter(Boolean);
}
function shown(q, v){
  if (v == null) return 'Skipped';
  if (q.k === 'delivery') return placeText(v);
  if (q.k === 'source_from') return (q.opts.find(o => o[0] === v) || [, v])[1];
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'None needed';
  return String(v);
}
function answersSummary(a){
  a = a || {};
  const rows = [['Delivery', placeText(a.delivery)], ['Source from', {local: 'Local', international: 'International', both: 'Both'}[a.source_from] || ''],
    ['Incoterms', a.incoterms], ['Makes', a.makes], ['Certificates', Array.isArray(a.certificates) ? (a.certificates.join(', ') || 'None needed') : '']].filter(r => r[1]);
  return rows.length ? `<div class="sm" style="margin:0 0 10px;display:flex;flex-wrap:wrap;gap:6px 18px">${rows.map(r => `<span><span class="mut">${r[0]}:</span> <b>${esc(r[1])}</b></span>`).join('')}</div>` : '';
}
const bubble = (t, me) => `<div style="display:flex;justify-content:${me ? 'flex-end' : 'flex-start'};margin:8px 0"><div style="max-width:80%;padding:9px 14px;border-radius:16px;${me ? 'background:var(--blue);color:#fff;border-bottom-right-radius:4px' : 'background:var(--soft);border-bottom-left-radius:4px'}">${t}</div></div>`;
async function saveAnswers(){ try { await SB.from('rfqs').update({answers: A}).eq('id', current.id); } catch (e) { /* kept on the page; saved again at confirm */ } }

function questions(){
  const r = current, qs = questionList();
  const cur = qs.find(q => !(q.k in A));
  let chat = bubble(`Thanks. ${lines.length} line${lines.length === 1 ? '' : 's'} saved. A few quick questions so suppliers can quote properly:`);
  for (const q of qs) {
    chat += bubble(esc(q.q));
    if (q === cur) break;
    chat += `<div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;margin:8px 0"><button class="x" data-chg="${q.k}" style="font-size:13px">Change</button>
      <div style="max-width:80%;padding:9px 14px;border-radius:16px;border-bottom-right-radius:4px;background:var(--blue);color:#fff">${esc(shown(q, A[q.k]))}</div></div>`;
  }
  app.innerHTML = `<div class="card" style="max-width:820px;margin:24px auto">
    <div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2>${esc(r.title || 'Your requirement')}</h2>
      <p class="sub" style="margin:4px 0 0"><b>Step 2 of 2:</b> quick questions</p></div>
      <button class="btn ghost" id="lback">← Back to lines</button></div>
    <div id="chat" style="margin-top:12px">${chat}</div>
    <div id="ask" style="margin-top:8px"></div>
    <p class="sm" id="err" style="color:var(--red);min-height:1em;margin:8px 0 0"></p></div>`;
  $('lback').onclick = () => review(false);
  app.querySelectorAll('[data-chg]').forEach(b => b.onclick = () => { delete A[b.dataset.chg]; questions(); });
  const ask = $('ask');
  if (!cur) {
    ask.innerHTML = `${bubble('All set. Please confirm to send this requirement for supplier matching.')}
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="final">Confirm requirement</button></div>`;
    $('final').onclick = finish;
    return;
  }
  const chips = cur.opts.map((o, i) => `<button class="chip" data-o="${i}">${esc(o[1])}</button>`).join('');
  if (cur.place) {
    ask.innerHTML = `<div class="chips" style="justify-content:flex-end">${chips}<button class="chip" id="else">${cur.opts.length ? 'Somewhere else' : 'Type the place'}</button></div>
      <div id="pl" class="row" style="display:${cur.opts.length ? 'none' : 'flex'};gap:8px;justify-content:flex-end;margin-top:8px">
        <input id="pc" placeholder="City, e.g. Jubail" style="width:180px;padding:9px"><input id="pk" placeholder="Country, e.g. Saudi Arabia" style="width:200px;padding:9px"><button class="btn" id="pok">OK</button></div>`;
    $('else').onclick = () => { $('pl').style.display = 'flex'; $('pc').focus(); };
    ask.querySelectorAll('[data-o]').forEach(b => b.onclick = () => answer(cur, cur.opts[+b.dataset.o][2]));
    $('pok').onclick = () => {
      const city = $('pc').value.trim().slice(0, 80), country = $('pk').value.trim().slice(0, 80);
      if (!city || !country) { $('err').textContent = 'Please type both the city and the country.'; return; }
      answer(cur, {city, country});
    };
    return;
  }
  if (cur.multi) {
    const pick = new Set();
    ask.innerHTML = `<div class="chips" style="justify-content:flex-end">${chips}<button class="chip" id="none">${esc(cur.none)}</button></div>
      <div class="row" style="gap:8px;justify-content:flex-end;margin-top:8px"><input id="ot" placeholder="${esc(cur.type)}" style="width:220px;padding:9px">
        <button class="btn ghost" id="skip">Skip</button><button class="btn" id="mok">Done</button></div>`;
    ask.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { const v = cur.opts[+b.dataset.o][0]; pick.has(v) ? pick.delete(v) : pick.add(v); b.classList.toggle('on'); });
    $('none').onclick = () => answer(cur, []);
    $('skip').onclick = () => answer(cur, null);
    $('mok').onclick = () => { const o = $('ot').value.trim().slice(0, 120); if (o) pick.add(o); if (!pick.size) { $('err').textContent = 'Pick at least one, tap None needed, or Skip.'; return; } answer(cur, [...pick]); };
    return;
  }
  ask.innerHTML = `<div class="chips" style="justify-content:flex-end">${chips}</div>
    ${cur.type || !cur.req ? `<div class="row" style="gap:8px;justify-content:flex-end;margin-top:8px">${cur.type ? `<input id="ty" placeholder="${esc(cur.type)}" style="width:240px;padding:9px"><button class="btn" id="tok">OK</button>` : ''}${cur.req ? '' : '<button class="btn ghost" id="skip">Skip</button>'}</div>` : ''}`;
  ask.querySelectorAll('[data-o]').forEach(b => b.onclick = () => answer(cur, cur.opts[+b.dataset.o][0]));
  if (!cur.req) $('skip').onclick = () => answer(cur, null);
  if (cur.type) {
    const go = () => { const v = $('ty').value.trim().slice(0, 200); if (!v) { $('err').textContent = 'Type an answer, tap a choice, or Skip.'; return; } answer(cur, v); };
    $('tok').onclick = go; $('ty').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
}
function answer(q, v){ A[q.k] = v; saveAnswers(); questions(); }

async function finish(){
  const btn = $('final'), err = $('err'); err.textContent = '';
  btn.disabled = true; btn.textContent = 'Confirming…';
  const {error} = await SB.from('rfqs').update({answers: A, status: 'confirmed'}).eq('id', current.id);
  if (error) { err.textContent = error.message; btn.disabled = false; btn.textContent = 'Confirm requirement'; return; }
  toast('Confirmed.'); open(current.id);
}

return { mount };
})();
