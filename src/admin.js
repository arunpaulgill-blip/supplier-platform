// Admin review page: suppliers, red flags, documents, pending taxonomy items.
// All changes go through admin_* database functions that check the signed-in user is an admin.
(function(){
const SB = window.supabase.createClient('https://nsknbqvkfeetiiiforqw.supabase.co','sb_publishable_Wy1eosnJpVzCI91ptpu0fA_CoRsYoWC',
  {auth:{storageKey:'supnet-admin-auth'}});
const app = document.getElementById('app');
let D = null, TAB = 'review', OPEN = {}, EMAIL = '', SENT = false;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when = t => t ? new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : '';
function toast(t){const m=document.getElementById('msg');m.textContent=t;m.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>m.style.display='none',3500);}
const pillCls = s => s==='live'?'live':(s==='under review'||s==='registered')?'rev':s==='hidden'?'hid':'';

// ---------- sign in ----------
function signin(){
  document.getElementById('who').textContent='';
  app.innerHTML = `<div class="card signin"><h1>Admin sign in</h1>
    <p class="mut">We'll email you an 8-digit code.</p>
    <div style="margin:14px 0"><input id="em" type="email" placeholder="you@company.com" value="${esc(EMAIL)}" autocomplete="email"></div>
    ${SENT?`<div style="margin:0 0 14px"><input id="code" inputmode="numeric" maxlength="10" placeholder="Code from the email" autocomplete="one-time-code"></div>`:''}
    <div class="row"><button class="btn" id="go">${SENT?'Sign in':'Send code'}</button>${SENT?'<button class="btn ghost" id="resend">Send a new code</button>':''}</div>
    <p class="sm mut" id="err"></p></div>`;
  const go = document.getElementById('go');
  const rs = document.getElementById('resend');
  if (rs) rs.onclick = async () => {
    rs.disabled = true;
    const {error} = await SB.auth.signInWithOtp({email:EMAIL, options:{shouldCreateUser:true}});
    rs.disabled = false;
    toast(error ? 'Could not send a new code. Wait a minute and try again.' : 'New code sent. Use the latest email.');
  };
  go.onclick = async () => {
    const err = document.getElementById('err'); err.textContent=''; go.disabled=true;
    EMAIL = document.getElementById('em').value.trim().toLowerCase();
    if (!SENT) {
      const {error} = await SB.auth.signInWithOtp({email:EMAIL, options:{shouldCreateUser:true}});
      go.disabled=false;
      if (error) { err.textContent = 'Could not send a code to that address.'; return; }
      SENT = true; signin(); toast('Code sent. Check your email.');
    } else {
      const code = document.getElementById('code').value.replace(/\D/g,'');
      const {error} = await SB.auth.verifyOtp({email:EMAIL, token:code, type:'email'});
      go.disabled=false;
      if (error) { err.textContent = 'That code did not work. Check it, or send a new one.'; return; }
      SENT = false; load();
    }
  };
}

// ---------- data ----------
async function load(){
  const {data:{session}} = await SB.auth.getSession();
  if (!session) return signin();
  const {data:isA} = await SB.rpc('is_admin');
  if (!isA) {
    app.innerHTML = `<div class="card signin"><h1>No admin access</h1><p class="mut">${esc(session.user.email)} is not an admin.</p><button class="btn ghost" id="out">Sign out</button></div>`;
    document.getElementById('out').onclick = out; return;
  }
  document.getElementById('who').innerHTML = `${esc(session.user.email)} · <a href="#" id="out" style="color:var(--blue)">Sign out</a>`;
  document.getElementById('out').onclick = e => { e.preventDefault(); out(); };
  const [{data, error}, bq, dq] = await Promise.all([SB.rpc('admin_overview'), SB.rpc('admin_buyers'), SB.rpc('admin_demand')]);
  if (error || bq.error) { app.innerHTML = `<div class="card">Could not load: ${esc((error||bq.error).message)}</div>`; return; }
  D = data; D.buyers = bq.data || []; D.demand = dq.data || []; render();
}
async function out(){ await SB.auth.signOut(); D=null; signin(); }

async function act(fn, args, done){
  const {error} = await SB.rpc(fn, args);
  if (error) { toast(error.message); return false; }
  toast(done); await load(); return true;
}

// ---------- views ----------
function counts(){
  const S = D.suppliers;
  return {
    review: S.filter(s => s.status==='registered' || s.status==='under review').length,
    flags: S.reduce((n,s) => n + s.flags.filter(f => f.outcome==='open').length, 0),
    docs: S.reduce((n,s) => n + s.documents.filter(d => d.check_status==='not checked').length, 0),
    pending: D.pending.length,
    buyers: D.buyers.filter(b => b.status==='pending approval').length,
    demand: D.demand.reduce((n,g) => n + g.lines, 0),
    all: S.length
  };
}
function render(){
  const c = counts();
  const T = [['review','To review',c.review],['flags','Red flags',c.flags],['docs','Documents',c.docs],['pending','New product types',c.pending],['buyers','Buyers',c.buyers],['demand','Buyer demand',c.demand],['all','All suppliers',c.all]];
  let body = '';
  if (TAB==='pending') body = pendingView();
  else if (TAB==='buyers') body = buyersView();
  else if (TAB==='demand') body = demandView();
  else {
    let list = D.suppliers;
    if (TAB==='review') list = list.filter(s => s.status==='registered' || s.status==='under review');
    if (TAB==='flags') list = list.filter(s => s.flags.some(f => f.outcome==='open'));
    if (TAB==='docs') list = list.filter(s => s.documents.some(d => d.check_status==='not checked'));
    body = list.length ? list.map(supplierCard).join('') : `<div class="card empty">Nothing here. All clear.</div>`;
  }
  app.innerHTML = `<div class="tabs">${T.map(([k,l,n]) => `<button class="tab ${TAB===k?'on':''}" data-tab="${k}">${l}<b>${n}</b></button>`).join('')}
    <button class="tab" id="refresh" title="Reload">↻</button></div>${body}`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { TAB = b.dataset.tab; render(); });
  document.getElementById('refresh').onclick = load;
  wire();
}

function supplierCard(s){
  const open = OPEN[s.id] || TAB!=='all';
  const nf = s.flags.filter(f => f.outcome==='open').length;
  const main = s.contacts.find(c => c.is_main) || s.contacts[0] || {};
  const head = `<div class="head" data-toggle="${s.id}"><div><h3>${esc(s.name)||'(no name)'}</h3>
      <div class="sm mut">${esc([s.supplier_type, s.city, s.country].filter(Boolean).join(' · '))}</div></div>
    <div style="text-align:right"><span class="pill ${pillCls(s.status)}">${esc(s.status)}</span>
      ${nf?`<div class="sm flag" style="margin-top:4px">${nf} open red flag${nf>1?'s':''}</div>`:''}
      <div class="sm mut" style="margin-top:4px">${when(s.updated_at)}</div></div></div>`;
  if (!open) return `<div class="card">${head}</div>`;
  const statusBtns = `<div class="row" style="margin-top:12px">
      ${s.status!=='live'?`<button class="btn green" data-status="live" data-id="${s.id}" ${nf?'data-warn="1"':''}>Approve · go live</button>`:''}
      ${s.status!=='under review'?`<button class="btn ghost" data-status="under review" data-id="${s.id}">Put on hold</button>`:''}
      ${s.status!=='hidden'?`<button class="btn ghost" data-status="hidden" data-id="${s.id}" style="color:var(--red)">Hide</button>`:''}
    </div>${nf?`<p class="sm flag" style="margin:8px 0 0">Clear or confirm the red flags before approving.</p>`:''}`;
  const facts = `<div class="sec grid sm">
      <div><span class="mut">Website</span><br>${s.website?`<a href="${esc(/^https?:\/\//i.test(s.website)?s.website:'https://'+s.website)}" target="_blank" rel="noopener noreferrer">${esc(s.website)}</a>`:'—'}</div>
      <div><span class="mut">Contact</span><br>${esc(main.name||'—')}${main.position?`, ${esc(main.position)}`:''}<br>${esc(main.email||'')} ${esc(main.phone||'')}</div>
      <div><span class="mut">Plan asked</span><br>${esc(s.requested_plan||'Free')} · badge ${esc(s.badge)}</div>
      <div><span class="mut">Brands</span><br>${esc(s.brands||'—')}</div>
      <div><span class="mut">Covers</span><br>${esc(s.coverage.map(v => v.place||'').filter(Boolean).join(', ')||'—')}</div>
      <div><span class="mut">Approvals</span><br>${esc(s.approvals.map(a => a.name||'').filter(Boolean).join(', ')||'—')}</div>
    </div>`;
  const flags = s.flags.length ? `<div class="sec"><h4>Red flags</h4>${s.flags.map(f => `<div class="li"><div>
      <span class="${f.outcome==='open'?'flag':f.outcome==='cleared'?'ok':'mut'}">${esc(f.reason)}</span>
      <div class="sm mut">${esc(f.source||'')} · ${esc(f.outcome)} · ${when(f.created_at)}</div></div>
      <div class="row">${f.outcome!=='cleared'?`<button class="btn ghost" data-flag="cleared" data-id="${f.id}">Clear</button>`:''}
      ${f.outcome!=='confirmed'?`<button class="btn ghost" data-flag="confirmed" data-id="${f.id}" style="color:var(--red)">Confirm</button>`:''}
      ${f.outcome!=='open'?`<button class="btn ghost" data-flag="open" data-id="${f.id}">Reopen</button>`:''}</div></div>`).join('')}</div>` : '';
  const docs = `<div class="sec"><h4>Documents</h4>${s.documents.length ? s.documents.map(d => `<div class="li"><div>
      <b>${esc(d.doc_type)}</b> ${esc(d.original_name||'')}
      <div class="sm mut">${esc(d.check_status)}${d.expiry_date?` · expires ${esc(d.expiry_date)}`:''} · ${when(d.uploaded_at)}</div></div>
      <div class="row"><button class="btn ghost" data-open="${esc(d.file_path)}">Open</button>
      ${d.check_status!=='checked'?`<button class="btn ghost" data-doc="checked" data-id="${d.id}">Checked</button>`:''}
      ${d.check_status!=='rejected'?`<button class="btn ghost" data-doc="rejected" data-id="${d.id}" style="color:var(--red)">Reject</button>`:''}</div></div>`).join('') : '<span class="sm mut">None uploaded yet.</span>'}</div>`;
  const prods = `<div class="sec"><h4>Products (${s.products.length})</h4>${s.products.length ? s.products.map(p =>
      `<span class="pill" style="margin:0 6px 6px 0">${esc(p.category)} › ${esc(p.subcategory)}${p.status==='pending'?' <span class="pend">pending</span>':''}</span>`).join('') : '<span class="sm mut">None.</span>'}</div>`;
  return `<div class="card">${head}${statusBtns}${facts}${flags}${docs}${prods}</div>`;
}

function pendingView(){
  if (!D.pending.length) return `<div class="card empty">No new product types waiting.</div>`;
  const opts = D.approved.map(a => `<option value="${a.id}">${esc(a.category)} › ${esc(a.subcategory)}</option>`).join('');
  return `<p class="sm mut" style="margin:0 0 12px">Proposed by the AI scan. Approve (rename if needed), merge into an existing type, or reject. Reject removes it from supplier profiles.</p>` +
    D.pending.map(k => `<div class="card" data-cat="${k.id}">
      <div class="head" style="cursor:default"><div><h3>${esc(k.category)} › ${esc(k.subcategory)}</h3>
        <div class="sm mut">Proposed by ${esc(k.proposed_by_name||'unknown')} · used by ${k.suppliers_using} supplier${k.suppliers_using==1?'':'s'} · ${esc(k.sector||'no sector')} · ${when(k.created_at)}</div>
        ${k.proposed_evidence?`<div class="sm" style="margin-top:6px">Evidence: “${esc(k.proposed_evidence)}”</div>`:''}
        ${k.similar?`<div class="sm" style="margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--soft)">Looks similar to <b>${esc(k.similar.category)} › ${esc(k.similar.subcategory)}</b>${k.similar.status==='pending'?' (also pending)':''} <button class="btn ghost" style="padding:4px 12px;margin-left:6px" data-merge-to="${k.similar.id}" data-merge-from="${k.id}">Merge into it</button></div>`:''}</div>
        <span class="pill rev">pending</span></div>
      <div class="sec grid">
        <div><label class="l">Group</label><select class="g"><option ${k.grp==='Materials'?'selected':''}>Materials</option><option ${k.grp==='Services'?'selected':''}>Services</option></select></div>
        <div><label class="l">Category</label><input class="c" value="${esc(k.category)}"></div>
        <div><label class="l">Product type</label><input class="s" value="${esc(k.subcategory)}"></div>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn green" data-approve="${k.id}">Approve</button>
        <button class="btn red" data-reject="${k.id}">Reject</button></div>
      <div class="sec"><label class="l">Or merge into an existing type</label>
        <div class="row"><select class="m" style="flex:1"><option value="">Choose…</option>${opts}</select>
        <button class="btn ghost" data-merge="${k.id}">Merge</button></div></div>
    </div>`).join('');
}

function buyersView(){
  if (!D.buyers.length) return `<div class="card empty">No buyers yet.</div>`;
  const st = b => b.status==='active'?'live':b.status==='rejected'?'hid':'rev';
  return `<p class="sm mut" style="margin:0 0 12px">Buyers with a company email are active straight away. Free email (Gmail, Yahoo, Hotmail…) waits here for you.</p>` +
    D.buyers.map(b => `<div class="card"><div class="head" style="cursor:default"><div><h3>${esc(b.company)}</h3>
      <div class="sm mut">${esc(b.contact_name)}${b.position?', '+esc(b.position):''} · ${esc(b.email)}${b.phone?' · '+esc(b.phone):''}</div>
      <div class="sm mut">${esc([b.city,b.country,'signed up '+when(b.created_at)].filter(Boolean).join(' · '))}</div></div>
      <span class="pill ${st(b)}">${esc(b.status)}</span></div>
      <div class="row" style="margin-top:12px">${b.status!=='active'?`<button class="btn green" data-buyer="active" data-id="${b.id}">Approve</button>`:''}
      ${b.status!=='rejected'?`<button class="btn ghost" data-buyer="rejected" data-id="${b.id}" style="color:var(--red)">Reject</button>`:''}</div></div>`).join('');
}

function demandView(){
  if (!D.demand.length) return `<div class="card empty">No open buyer demand. Every confirmed line has suppliers.</div>`;
  const opts = D.approved.map(a => `<option value="${a.id}">${esc(a.category)} › ${esc(a.subcategory)}</option>`).join('');
  return `<p class="sm mut" style="margin:0 0 12px">Confirmed buyer lines with no supplier, or for products not in our list yet. Use it to decide which suppliers to invite and which product types to add. Lines clear themselves when the buyer next opens the requirement and suppliers are found.</p>` +
    D.demand.map((g,i) => `<div class="card" data-dem="${i}">
      <div class="head" style="cursor:default"><div><h3>${esc(g.label)}</h3>
        <div class="sm mut">${g.lines} line${g.lines==1?'':'s'} · ${g.buyers} buyer${g.buyers==1?'':'s'}${g.countries.length?' · '+esc(g.countries.join(', ')):''}${g.needs.length?' · needs '+esc(g.needs.join(', ')):''} · last ${when(g.last_at)}</div>
        <div class="sm" style="margin-top:6px">${g.samples.map(x => '“'+esc(x)+'”').join('<br>')}</div></div>
        <span class="pill ${g.kind==='not in list'?'rev':'hid'}">${g.kind==='not in list'?'Not in our list':'No supplier yet'}</span></div>
      ${g.kind==='not in list' ? `<div class="sec"><label class="l">File these lines under an existing product type</label>
        <div class="row"><select class="lk" style="flex:1"><option value="">Choose…</option>${opts}</select>
        <button class="btn ghost" data-link="${i}">File under it</button></div>
        <p class="sm mut" style="margin:6px 0 0">Or add the product type first (Supabase), then file the lines here.</p></div>` : `<p class="sm mut" style="margin:10px 0 0">Invite suppliers for this product type. Buyers see them as soon as they register.</p>`}
      <div class="row" style="margin-top:10px"><button class="btn ghost" data-dismiss="${i}" style="color:var(--red)">Dismiss</button></div>
    </div>`).join('');
}

function confirmTwice(b, label){
  if (b.dataset.armed) return true;
  b.dataset.armed = '1'; const old = b.textContent; b.textContent = label;
  setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = old; } }, 4000);
  return false;
}

function wire(){
  app.querySelectorAll('[data-toggle]').forEach(h => h.onclick = () => { if (TAB==='all') { OPEN[h.dataset.toggle] = !OPEN[h.dataset.toggle]; render(); } });
  app.querySelectorAll('[data-status]').forEach(b => b.onclick = () => {
    if (b.dataset.warn && !confirmTwice(b, 'Open red flags. Click again to approve')) return;
    if (b.dataset.status==='hidden' && !confirmTwice(b, 'Click again to hide')) return;
    act('admin_set_supplier_status', {p_id:b.dataset.id, p_status:b.dataset.status}, 'Supplier is now '+b.dataset.status+'.');
  });
  app.querySelectorAll('[data-buyer]').forEach(b => b.onclick = () => {
    if (b.dataset.buyer==='rejected' && !confirmTwice(b, 'Click again to reject')) return;
    act('admin_set_buyer_status', {p_id:b.dataset.id, p_status:b.dataset.buyer}, b.dataset.buyer==='active'?'Buyer approved.':'Buyer rejected.');
  });
  app.querySelectorAll('[data-flag]').forEach(b => b.onclick = () => act('admin_set_flag', {p_id:b.dataset.id, p_outcome:b.dataset.flag}, 'Red flag '+b.dataset.flag+'.'));
  app.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => act('admin_set_document', {p_id:b.dataset.id, p_status:b.dataset.doc}, 'Document marked '+b.dataset.doc+'.'));
  app.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => {
    const w = window.open('', '_blank');
    const {data, error} = await SB.storage.from('supplier-docs').createSignedUrl(b.dataset.open, 300);
    if (error || !data) { if (w) w.close(); toast('Could not open the file.'); return; }
    if (w) { w.opener = null; w.location = data.signedUrl; } else location.href = data.signedUrl;
  });
  app.querySelectorAll('[data-approve]').forEach(b => b.onclick = () => {
    const card = b.closest('[data-cat]');
    act('admin_approve_category', {p_id:+b.dataset.approve, p_category:card.querySelector('.c').value, p_subcategory:card.querySelector('.s').value, p_grp:card.querySelector('.g').value}, 'Approved. Now live in the taxonomy.');
  });
  app.querySelectorAll('[data-reject]').forEach(b => b.onclick = () => {
    if (!confirmTwice(b, 'Click again to reject')) return;
    act('admin_reject_category', {p_id:+b.dataset.reject}, 'Rejected.');
  });
  app.querySelectorAll('[data-merge-to]').forEach(b => b.onclick = () =>
    act('admin_merge_category', {p_id:+b.dataset.mergeFrom, p_target:+b.dataset.mergeTo}, 'Merged. Suppliers moved, and the name kept as a search synonym.'));
  app.querySelectorAll('[data-link]').forEach(b => b.onclick = () => {
    const g = D.demand[+b.dataset.link], t = b.closest('[data-dem]').querySelector('.lk').value;
    if (!t) { toast('Choose a product type.'); return; }
    act('admin_link_demand', {p_ids:g.ids, p_category:+t}, 'Filed. Those buyer lines now match suppliers of that type.');
  });
  app.querySelectorAll('[data-dismiss]').forEach(b => b.onclick = () => {
    if (!confirmTwice(b, 'Click again to dismiss')) return;
    act('admin_dismiss_demand', {p_ids:D.demand[+b.dataset.dismiss].ids}, 'Dismissed.');
  });
  app.querySelectorAll('[data-merge]').forEach(b => b.onclick = () => {
    const t = b.closest('[data-cat]').querySelector('.m').value;
    if (!t) { toast('Choose a type to merge into.'); return; }
    act('admin_merge_category', {p_id:+b.dataset.merge, p_target:+t}, 'Merged. Suppliers moved, and the name kept as a search synonym.');
  });
}

load();
})();
