// Supplier profile page: sign in with the 8-digit email code, then edit the listing and upload documents.
// Row-level security limits every read and write to the signed-in supplier's own records.
(function(){
const SB = window.supabase.createClient('https://nsknbqvkfeetiiiforqw.supabase.co','sb_publishable_Wy1eosnJpVzCI91ptpu0fA_CoRsYoWC');
const app = document.getElementById('app');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){const m=$('msg');m.textContent=t;m.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>m.style.display='none',3500);}
const errText = e => (e && (e.message || e.error_description)) || String(e);

const COUNTRIES=['Saudi Arabia','United Arab Emirates','Kuwait','Qatar','Bahrain','Oman','India','China','Italy','Germany','United Kingdom','United States','South Korea','Japan','Turkey','Egypt','Other'];
const TYPES=['Manufacturer','Authorized distributor','Non-authorized distributor','Stockist','Trader','Sourcing agent','Service provider'];
const REGIONS=['Saudi Arabia','UAE','Kuwait','Qatar','Bahrain','Oman','Iraq','Egypt','India','China','Europe','Americas','Worldwide'];
const CITIES=['Jubail','Dammam','Al Khobar','Dhahran','Ras Tanura','Abqaiq','Riyadh','Jeddah','Yanbu','Rabigh','Hafr Al Batin','Other GCC'];
const SPECIAL=['Cryogenic','Sour service (NACE)','High temperature','Fire-safe (API 607)','Low emission (ISO 15848)'];
const APPROVALS=['SABIC','Saudi Aramco','SATORP','YASREF','Sadara',"Ma'aden",'ADNOC','KNPC','QatarEnergy','PDO'];
const CERTS=['ISO 9001','ISO 14001','ISO 45001','API 6D','API 600','API 6A','API Q1','CE / PED','ATEX','EN 10204 3.1'];
const DOC_TYPES=['CR','VAT','Certificate','Authorization letter','Company profile','Catalogue','Other'];

let EMAIL='', SENT=false, U=null, P=null, CATS=[];

// ---------- sign in ----------
function signin(note){
  $('who').textContent='';
  app.innerHTML = `<div class="card signin"><h1>Your supplier profile</h1>
    <p class="sub">Sign in with your company email. We'll email you an 8-digit code.</p>
    ${note?`<div class="note">${note}</div>`:''}
    <div class="f"><label class="l" for="em">Company email</label><input id="em" type="email" autocomplete="email" value="${esc(EMAIL)}" placeholder="name@yourcompany.com"></div>
    ${SENT?`<div class="f"><label class="l" for="code">Code from the email</label><input id="code" inputmode="numeric" maxlength="10" autocomplete="one-time-code" placeholder="8-digit code"></div>`:''}
    <div class="row"><button class="btn" id="go">${SENT?'Sign in':'Send code'}</button>${SENT?'<button class="btn ghost" id="resend">Send a new code</button>':''}</div>
    <p class="sm" id="err" style="color:var(--red);min-height:1em"></p>
    <p class="sm mut">Not registered yet? <a href="index.html">Register your company</a></p></div>`;
  const send = async (b) => {
    EMAIL = $('em').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(EMAIL)) { $('err').textContent='Enter your company email.'; return false; }
    b.disabled=true;
    const {error} = await SB.auth.signInWithOtp({email:EMAIL, options:{shouldCreateUser:false}});
    b.disabled=false;
    if (error) { $('err').innerHTML = /signup|not found|not allowed/i.test(error.message) ? 'We have no registration for this email. <a href="index.html">Register here</a>.' : 'Could not send a code. Wait a minute and try again.'; return false; }
    return true;
  };
  $('go').onclick = async () => {
    $('err').textContent='';
    if (!SENT) { if (await send($('go'))) { SENT=true; signin(); toast('Code sent. Check your inbox and spam folder.'); } return; }
    const code = $('code').value.replace(/\D/g,'');
    if (code.length < 6) { $('err').textContent='Enter the code from the email.'; return; }
    $('go').disabled=true;
    const {error} = await SB.auth.verifyOtp({email:EMAIL, token:code, type:'email'});
    $('go').disabled=false;
    if (error) { $('err').textContent='That code did not work. Check it, or send a new one.'; return; }
    SENT=false; load();
  };
  const rs=$('resend'); if (rs) rs.onclick = async () => { $('err').textContent=''; if (await send(rs)) toast('New code sent. Use the latest email.'); };
}
async function out(){ await SB.auth.signOut(); U=null; P=null; signin(); }

// ---------- data ----------
async function load(){
  const {data:{session}} = await SB.auth.getSession();
  if (!session) return signin();
  U = session.user;
  $('who').innerHTML = `${esc(U.email)} · <a href="#" id="out">Sign out</a>`;
  $('out').onclick = e => { e.preventDefault(); out(); };
  app.innerHTML = `<div class="card mut">Loading your profile…</div>`;
  const {data:sups, error} = await SB.from('suppliers').select('*').limit(1);
  if (error) { app.innerHTML = `<div class="card">Could not load your profile: ${esc(errText(error))}</div>`; return; }
  if (!sups.length) { app.innerHTML = `<div class="card"><h2>No registration found</h2><p class="sub">${esc(U.email)} has no supplier registration yet.</p><a class="btn" href="index.html" style="text-decoration:none;display:inline-block">Register your company</a></div>`; return; }
  const s = sups[0];
  if (s.status === 'draft') { app.innerHTML = `<div class="card"><h2>Finish your registration</h2><p class="sub">${esc(s.name||'Your company')} is not submitted yet. Finish the registration first, then you can manage your profile here.</p><a class="btn" href="index.html" style="text-decoration:none;display:inline-block">Continue registration</a></div>`; return; }
  const id = s.id;
  const [c, k, v, a, d, cats] = await Promise.all([
    SB.from('supplier_contacts').select('*').eq('supplier_id', id),
    SB.from('supplier_capabilities').select('id,category_id,came_from,categories(grp,category,subcategory,status)').eq('supplier_id', id),
    SB.from('supplier_coverage').select('kind,place').eq('supplier_id', id),
    SB.from('supplier_approvals').select('kind,name').eq('supplier_id', id),
    SB.from('supplier_documents').select('*').eq('supplier_id', id).order('uploaded_at', {ascending:false}),
    SB.from('categories').select('id,grp,category,subcategory').eq('status','approved').order('grp').order('category').order('subcategory')
  ]);
  const bad = [c,k,v,a,d,cats].find(r => r.error);
  if (bad) { app.innerHTML = `<div class="card">Could not load your profile: ${esc(errText(bad.error))}</div>`; return; }
  CATS = cats.data;
  P = { s, contact: c.data.find(x=>x.is_main) || c.data[0] || null, caps: k.data, cov: v.data, appr: a.data, docs: d.data };
  render();
}

// ---------- view ----------
const opt = (list, sel) => list.map(x => `<option ${x===sel?'selected':''}>${esc(x)}</option>`).join('');
const chips = (name, list, sel) => `<div class="chips">${list.map(x => `<button type="button" class="chip ${sel.includes(x)?'on':''}" data-chip="${name}" data-v="${esc(x)}" aria-pressed="${sel.includes(x)}">${esc(x)}</button>`).join('')}</div>`;
const when = t => t ? new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : '';

function statusCard(s){
  const st = s.status;
  const [dot, title, text] =
    st==='live' ? ['live','Live','Buyers can find you. Changing your company details, products, special capabilities or approvals sends your listing back to review until we check it. Contact details and documents don\'t.'] :
    st==='hidden' ? ['hidden','Hidden','Your listing is not shown to buyers. Please contact us.'] :
    ['', 'Under review', st==='under review'
      ? 'We are checking your business. Upload your CR, VAT and certificates below to speed this up.'
      : 'Buyers can find you, marked "Under review", while we confirm your business. Upload your CR, VAT and certificates below to speed this up.'];
  return `<div class="card status"><span class="dot ${dot}"></span><div><h2>${esc(s.name)} · ${title}</h2><p class="sub" style="margin:4px 0 0">${text}</p></div></div>`;
}

function render(){
  const {s, contact, caps, cov, appr, docs} = P;
  const regions = cov.filter(x=>x.kind==='region').map(x=>x.place);
  const cities = cov.filter(x=>x.kind==='city').map(x=>x.place);
  const ap = appr.filter(x=>x.kind==='approval').map(x=>x.name);
  const ce = appr.filter(x=>x.kind==='certificate').map(x=>x.name);
  const pend = caps.filter(x => x.categories && x.categories.status==='pending').length;
  const capsSorted = [...caps].sort((x,y) => ((x.categories?.category||'')+(x.categories?.subcategory||'')).localeCompare((y.categories?.category||'')+(y.categories?.subcategory||'')));
  const catNames = [...new Set(CATS.map(c=>c.grp+'|'+c.category))];

  app.innerHTML = statusCard(s) + `
  <section class="card" id="sec-co"><h2>Company</h2><p class="sub">Your registered company details.</p>
    <div class="f"><label class="l" for="name">Company name</label><input id="name" value="${esc(s.name)}"></div>
    <div class="two"><div class="f"><label class="l" for="country">Country</label><select id="country">${COUNTRIES.includes(s.country)?'':`<option selected>${esc(s.country||'')}</option>`}${opt(COUNTRIES, s.country)}</select></div>
      <div class="f"><label class="l" for="city">City</label><input id="city" value="${esc(s.city)}"></div></div>
    <div class="f"><label class="l" for="web">Website</label><input id="web" value="${esc(s.website)}" placeholder="www.yourcompany.com"></div>
    <div class="two"><div class="f"><label class="l" for="phone">Phone</label><input id="phone" value="${esc(s.phone)}"></div>
      <div class="f"><label class="l" for="year">Year founded</label><input id="year" type="number" value="${esc(s.year_founded)}"></div></div>
    <div class="two"><div class="f"><label class="l" for="type">Supplier type</label><select id="type">${opt(TYPES, s.supplier_type)}</select></div>
      <div class="f"><label class="l" for="brands">Brands you supply</label><input id="brands" value="${esc(s.brands)}" placeholder="e.g. Parker, Flowserve"></div></div>
    <div class="row"><button class="btn" data-save="co">Save company</button><span class="saved" id="ok-co"></span></div>
  </section>

  <section class="card" id="sec-ct"><h2>Main contact</h2><p class="sub">Buyers contact this person.</p>
    <div class="two"><div class="f"><label class="l" for="cname">Name</label><input id="cname" value="${esc(contact?.name)}"></div>
      <div class="f"><label class="l" for="cpos">Position</label><input id="cpos" value="${esc(contact?.position)}"></div></div>
    <div class="two"><div class="f"><label class="l" for="cmail">Email</label><input id="cmail" value="${esc(contact?.email || U.email)}" readonly></div>
      <div class="f"><label class="l" for="cphone">Phone</label><input id="cphone" value="${esc(contact?.phone)}"></div></div>
    <p class="sm mut" style="margin-top:-4px">The email is your sign-in email and can't be changed here.</p>
    <div class="row"><button class="btn" data-save="ct">Save contact</button><span class="saved" id="ok-ct"></span></div>
  </section>

  <section class="card" id="sec-pr"><h2>Products and services</h2><p class="sub">Buyers find you by these. Remove anything you don't supply, add what's missing.</p>
    ${pend?`<div class="note">Items marked <span class="pend">Under approval</span> are new to our list. They'll show on your profile once approved.</div>`:''}
    <div>${capsSorted.length ? capsSorted.map(x => `<div class="item"><div>${esc(x.categories?.category||'')} › <b>${esc(x.categories?.subcategory||'')}</b> ${x.categories?.status==='pending'?'<span class="pend">Under approval</span>':''}</div>
      <button class="x" data-del="${x.id}" aria-label="Remove ${esc(x.categories?.subcategory||'')}">×</button></div>`).join('') : '<p class="mut">No products yet. Add your first below.</p>'}</div>
    <div class="two" style="margin-top:14px"><div class="f"><label class="l" for="addCat">Add: category</label><select id="addCat"><option value="">Choose…</option>
      <optgroup label="Products">${catNames.filter(x=>x.startsWith('Materials|')).map(x=>`<option value="${esc(x)}">${esc(x.split('|')[1])}</option>`).join('')}</optgroup>
      <optgroup label="Services">${catNames.filter(x=>x.startsWith('Services|')).map(x=>`<option value="${esc(x)}">${esc(x.split('|')[1])}</option>`).join('')}</optgroup></select></div>
      <div class="f"><label class="l" for="addSub">Type</label><select id="addSub" disabled><option value="">Choose a category first</option></select></div></div>
    <div class="row"><button class="btn ghost" id="addItem">+ Add</button></div>
    <p class="sm mut" style="margin-top:10px">Can't find your product? Add the closest type and tell us. We review new types every week.</p>
  </section>

  <section class="card" id="sec-wk"><h2>Where you work</h2><p class="sub">Tap to select.</p>
    <h3 class="grp">Countries and regions you deliver to</h3>${chips('regions', REGIONS, regions)}
    <h3 class="grp">Cities you work in (services)</h3>${chips('cities', CITIES, cities)}
    <h3 class="grp">Special service capability <span class="mut" style="text-transform:none;letter-spacing:0">optional</span></h3>${chips('special', SPECIAL, s.special_capabilities||[])}
    <div class="row" style="margin-top:12px"><button class="btn" data-save="wk">Save</button><span class="saved" id="ok-wk"></span></div>
  </section>

  <section class="card" id="sec-ap"><h2>Approvals and certificates</h2><p class="sub">Shown as "Declared" until you upload proof below.</p>
    <h3 class="grp">Approved vendor with</h3>${chips('appr', APPROVALS, ap)}
    <h3 class="grp">Certificates</h3>${chips('certs', CERTS, ce)}
    <div class="row" style="margin-top:12px"><button class="btn" data-save="ap">Save</button><span class="saved" id="ok-ap"></span></div>
  </section>

  <section class="card" id="sec-dc"><h2>Documents</h2><p class="sub">CR, VAT, certificates, approval letters, catalogues. PDF or image, up to 20 MB each.</p>
    <div>${docs.length ? docs.map(d => `<div class="item"><div><b>${esc(d.doc_type)}</b> ${esc(d.original_name||'')}
      <div class="sm mut">Uploaded ${when(d.uploaded_at)}${d.expiry_date?` · expires ${when(d.expiry_date)}`:''} · <span class="${d.check_status==='checked'?'ok':d.check_status==='rejected'||d.check_status==='expired'?'bad':''}">${d.check_status==='not checked'?'Waiting for review':esc(d.check_status==='checked'?'Checked':d.check_status==='rejected'?'Rejected, please upload again':'Expired')}</span></div></div></div>`).join('') : '<p class="mut">No documents yet.</p>'}</div>
    <div class="two" style="margin-top:14px"><div class="f"><label class="l" for="upType">Document type</label><select id="upType">${opt(DOC_TYPES,'CR')}</select></div>
      <div class="f"><label class="l" for="upExp">Expiry date <span class="mut">optional</span></label><input id="upExp" type="date"></div></div>
    <div class="f"><input id="upFiles" type="file" multiple accept=".pdf,image/*"></div>
    <div class="row"><button class="btn" id="upDocs">Upload</button><span class="sm mut" id="upMsg"></span></div>
  </section>`;
  wire();
}

// ---------- actions ----------
function picked(name){ return [...app.querySelectorAll(`[data-chip="${name}"].on`)].map(b => b.dataset.v); }
function done(key){ const e=$('ok-'+key); if(e){ e.textContent='✓ Saved'; setTimeout(()=>{ if(e.isConnected) e.textContent=''; }, 3000);} }
async function guard(b, fn){
  b.disabled=true;
  try { await fn(); } catch(e) { toast(errText(e)); } finally { b.disabled=false; }
}

const SAVE = {
  co: async () => {
    const name=$('name').value.trim(), web=$('web').value.trim(), city=$('city').value.trim();
    if (!name || !web || !city) throw new Error('Company name, city and website are required.');
    const y = $('year').value ? +$('year').value : null;
    if (y && (y < 1800 || y > new Date().getFullYear())) throw new Error('Check the year founded.');
    const {error} = await SB.from('suppliers').update({name, country:$('country').value, city, website:web, phone:$('phone').value.trim()||null,
      year_founded:y, supplier_type:$('type').value, brands:$('brands').value.trim()||null}).eq('id', P.s.id);
    if (error) throw error;
    Object.assign(P.s, {name, city, website:web});
  },
  ct: async () => {
    const row = {name:$('cname').value.trim()||null, position:$('cpos').value.trim()||null, phone:$('cphone').value.trim()||null};
    const q = P.contact
      ? SB.from('supplier_contacts').update(row).eq('id', P.contact.id)
      : SB.from('supplier_contacts').insert({...row, supplier_id:P.s.id, email:U.email.toLowerCase(), is_main:true});
    const {error} = await q; if (error) throw error;
  },
  wk: async () => {
    const rows = [...picked('regions').map(p=>({supplier_id:P.s.id, kind:'region', place:p})), ...picked('cities').map(p=>({supplier_id:P.s.id, kind:'city', place:p}))];
    let r = await SB.from('supplier_coverage').delete().eq('supplier_id', P.s.id); if (r.error) throw r.error;
    if (rows.length) { r = await SB.from('supplier_coverage').insert(rows); if (r.error) throw r.error; }
    r = await SB.from('suppliers').update({special_capabilities: picked('special')}).eq('id', P.s.id); if (r.error) throw r.error;
  },
  ap: async () => {
    const now = [...picked('appr').map(n=>'approval|'+n), ...picked('certs').map(n=>'certificate|'+n)].sort().join(',');
    const was = P.appr.map(x=>x.kind+'|'+x.name).sort().join(',');
    if (now === was) return;
    const rows = [...picked('appr').map(n=>({supplier_id:P.s.id, kind:'approval', name:n})), ...picked('certs').map(n=>({supplier_id:P.s.id, kind:'certificate', name:n}))];
    let r = await SB.from('supplier_approvals').delete().eq('supplier_id', P.s.id); if (r.error) throw r.error;
    if (rows.length) { r = await SB.from('supplier_approvals').insert(rows); if (r.error) throw r.error; }
    P.appr = rows.map(x=>({kind:x.kind, name:x.name}));
  }
};

// after any change, re-read the status: a live supplier who changes key details goes back to review
async function refreshStatus(){
  const was = P.s.status;
  const {data} = await SB.from('suppliers').select('status').eq('id', P.s.id).single();
  if (data && data.status !== was) {
    P.s.status = data.status;
    const card = app.querySelector('.status'); if (card) card.outerHTML = statusCard(P.s);
    if (was === 'live' && data.status === 'under review') toast('Saved. Your listing is back under review while we check the change.');
  }
}

function wire(){
  app.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); });
  app.querySelectorAll('[data-save]').forEach(b => b.onclick = () => guard(b, async () => { await SAVE[b.dataset.save](); done(b.dataset.save); await refreshStatus(); }));
  $('addCat').onchange = () => {
    const v = $('addCat').value, s = $('addSub');
    const subs = CATS.filter(c => (c.grp+'|'+c.category) === v);
    s.innerHTML = v ? `<option value="">Choose…</option>${subs.map(c=>`<option value="${c.id}">${esc(c.subcategory)}</option>`).join('')}` : '<option value="">Choose a category first</option>';
    s.disabled = !v;
  };
  $('addItem').onclick = () => guard($('addItem'), async () => {
    const id = +$('addSub').value;
    if (!id) throw new Error('Choose a category and type first.');
    if (P.caps.some(x => x.category_id === id)) throw new Error('That is already on your profile.');
    const {data, error} = await SB.from('supplier_capabilities').insert({supplier_id:P.s.id, category_id:id, came_from:'typed'})
      .select('id,category_id,came_from,categories(grp,category,subcategory,status)').single();
    if (error) throw error;
    P.caps.push(data); render(); toast('Added.'); await refreshStatus();
  });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (!b.dataset.armed) { b.dataset.armed='1'; b.textContent='Remove?'; b.style.fontSize='14px'; b.style.color='var(--red)'; setTimeout(()=>{ if(b.isConnected){ delete b.dataset.armed; b.textContent='×'; b.style.fontSize=''; b.style.color=''; } }, 4000); return; }
    guard(b, async () => {
      const {error} = await SB.from('supplier_capabilities').delete().eq('id', b.dataset.del);
      if (error) throw error;
      P.caps = P.caps.filter(x => x.id !== b.dataset.del); render(); toast('Removed.'); await refreshStatus();
    });
  });
  $('upDocs').onclick = () => guard($('upDocs'), async () => {
    const files = [...($('upFiles').files||[])], type = $('upType').value, exp = $('upExp').value || null, m = $('upMsg');
    if (!files.length) throw new Error('Choose a file first.');
    let ok = 0, skipped = [];
    m.textContent = 'Uploading…';
    for (const f of files) {
      if (f.size > 20*1024*1024) { skipped.push(f.name+' is over 20 MB'); continue; }
      if (!/^(application\/pdf|image\/)/.test(f.type)) { skipped.push(f.name+' is not a PDF or image'); continue; }
      const ext = (f.name.match(/\.[A-Za-z0-9]{1,6}$/)||[''])[0].toLowerCase();
      const path = `${U.id}/${Date.now()}-${Math.random().toString(36).slice(2,8)}${ext}`;
      const up = await SB.storage.from('supplier-docs').upload(path, f);
      if (up.error) { skipped.push(f.name+': '+errText(up.error)); continue; }
      const {data, error} = await SB.from('supplier_documents').insert({supplier_id:P.s.id, doc_type:type, file_path:path, original_name:f.name, expiry_date:exp}).select('*').single();
      if (error) { skipped.push(f.name+': '+errText(error)); continue; }
      P.docs.unshift(data); ok++;
    }
    render();
    $('upMsg').textContent = `${ok} of ${files.length} uploaded.` + (skipped.length ? ' ' + skipped.join('; ') + '.' : '');
  });
}

load();
})();
