{
const KEY='supnet-reg-v3';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FREE=['gmail.com','googlemail.com','yahoo.com','yahoo.co.in','yahoo.co.uk','hotmail.com','outlook.com','live.com','msn.com','icloud.com','me.com','aol.com','proton.me','protonmail.com','yandex.com','yandex.ru','mail.com','gmx.com','gmx.net','zoho.com','rediffmail.com','qq.com','163.com','126.com'];
const COUNTRIES=['Saudi Arabia','United Arab Emirates','Kuwait','Qatar','Bahrain','Oman','India','China','Italy','Germany','United Kingdom','United States','South Korea','Japan','Turkey','Egypt','Other'];
const TAX=__TAX__;
const CATS={...TAX.mat,...TAX.svc};
const isSvc=c=>c in TAX.svc;
const TYPES=[['Manufacturer','You make the products in your own facility'],['Authorized distributor','You hold an authorization letter from the brand'],['Non-authorized distributor','You supply brands without a formal authorization'],['Stockist','You hold ready stock'],['Trader','You source and supply on order'],['Sourcing agent','You find and source products for buyers across markets'],['Service provider','Inspection, coating, repair, calibration, site services']];
const CITIES=['Jubail','Dammam','Al Khobar','Dhahran','Ras Tanura','Abqaiq','Riyadh','Jeddah','Yanbu','Rabigh','Hafr Al Batin','Other GCC'];
const SPECIAL=['Cryogenic','Sour service (NACE)','High temperature','Fire-safe (API 607)','Low emission (ISO 15848)'];
const REGIONS=['Saudi Arabia','UAE','Kuwait','Qatar','Bahrain','Oman','Iraq','Egypt','India','China','Europe','Americas','Worldwide'];
const APPROVALS=['SABIC','Saudi Aramco','SATORP','YASREF','Sadara','Ma\'aden','ADNOC','KNPC','QatarEnergy','PDO'];
const CERTS=['ISO 9001','ISO 14001','ISO 45001','API 6D','API 600','API 6A','API Q1','CE / PED','ATEX','EN 10204 3.1'];
const STEPS=['Company','What you do','Company email','Quick scan','Confirm products','Where you work','Approvals','Review'];
let FREE_CATS=0; // free category limit: read from platform_settings; 0 = off
const blank=()=>({step:0,co:{},email:'',type:'',items:[],summary:'',scanned:false,regions:[],cities:[],special:[],appr:[],certs:[],brands:'',plan:'Free',agree:false});
let S=blank();
try{const v=JSON.parse(localStorage.getItem(KEY));if(v&&v.co)S={...S,...v}}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
const $=id=>document.getElementById(id);
const panel=$('panel');
const SB=(window.supabase&&window.supabase.createClient)?window.supabase.createClient('__URL__','__KEY__'):null;
let session=null,supId=null,busy=false;
const dom=u=>{try{return new URL(/^https?:/.test(u)?u:'https://'+u).hostname.replace(/^www\./,'').toLowerCase()}catch(e){return''}};
const field=(id,label,type,val,opt={})=>`<div class="f" id="f-${id}"><label for="${id}">${label}${opt.optional?' <em>optional</em>':''}</label><input id="${id}" type="${type}" value="${esc(val)}" ${opt.ph?`placeholder="${esc(opt.ph)}"`:''} ${opt.ac?`autocomplete="${opt.ac}"`:''} ${opt.extra||''}><div class="err">${opt.err||'Required'}</div></div>`;
const chips=(name,list,sel)=>`<div class="chips">${list.map(x=>`<button type="button" class="chip ${sel.includes(x)?'on':''}" data-chip="${name}" data-v="${esc(x)}" aria-pressed="${sel.includes(x)}">${esc(x)}</button>`).join('')}</div>`;
const kept=()=>S.items.filter(x=>x.keep);
const keptCats=()=>[...new Set(kept().map(x=>x.cat))];
const verified=()=>!!session&&(session.user.email||'').toLowerCase()===S.email.trim().toLowerCase();
const paid=()=>S.plan!=='Free';
const planNote=(warn)=>{if(!FREE_CATS)return '';const n=keptCats().length;
  return `<div class="note" id="planNote"><b>Free listing: up to ${FREE_CATS} categories.</b> Buyers find you in the categories you keep here. Want to be found in more? Paid plans list unlimited categories. <button type="button" class="link" id="seePlans">See plans</button>
  <div class="count" style="margin-top:6px">${n} of ${FREE_CATS} categories used.</div>
  ${warn?`<div class="err" style="display:block;margin-top:6px">${warn}</div>`:''}
  ${paid()?`<div class="count" style="margin-top:6px">You chose ${esc(S.plan)}. Paid plans open soon and we'll contact you. Until then your listing shows your top ${FREE_CATS} categories.</div>`:''}</div>`};
let limitMsg='';
const LIMIT=`You've used all ${FREE_CATS} free categories. Untick a category first, or see plans for more.`;

const R=[
()=>`<h2>Tell us about your company.</h2><p class="sub">Use your registered company details.</p>
${field('name','Company name','text',S.co.name,{ac:'organization',err:'Enter your company name'})}
<div class="two"><div class="f" id="f-country"><label for="country">Country</label><select id="country"><option value="">Select</option>${COUNTRIES.map(c=>`<option ${S.co.country===c?'selected':''}>${c}</option>`).join('')}</select><div class="err">Choose a country</div></div>
${field('city','City','text',S.co.city,{err:'Enter a city'})}</div>
${field('web','Website','url',S.co.web,{ph:'www.yourcompany.com',err:'Enter your company website'})}
<div class="two">${field('phone','Phone','tel',S.co.phone,{ph:'+966 …',ac:'tel',err:'Enter a phone number'})}
${field('year','Year founded','number',S.co.year,{optional:1,ph:'e.g. 2008'})}</div>`,

()=>`<h2>What do you do?</h2><p class="sub">Choose the one that describes you best.</p>
<div class="opts" id="f-type">${TYPES.map(([t,d])=>`<button type="button" class="opt ${S.type===t?'on':''}" data-type="${t}" aria-pressed="${S.type===t}"><span class="dot"></span><span><b>${t}</b><small>${d}</small></span></button>`).join('')}</div>
<div class="err" id="typeErr" style="display:none">Choose one</div>`,

()=>{const d=dom(S.co.web);
if(verified())return`<h2>Your company email.</h2><p class="sub">Verified.</p><div class="note"><span class="ok">✓ ${esc(S.email)} is verified.</span> <button type="button" class="link" id="changeEmail">Use a different email</button></div>`;
return`<h2>Your company email.</h2><p class="sub">We email an 8-digit code here. It also receives buyer enquiries.</p>
<div class="note">Company email only. Free email like Gmail, Yahoo or Hotmail can't be used to register as a supplier.</div>
${field('email','Company email','email',S.email,{ph:d?'name@'+d:'name@yourcompany.com',ac:'email',err:''})}
<div id="emailHint"></div>
${S.codeSent?'':'<button type="button" class="btn" id="sendCode">Send code</button>'}
${S.codeSent?`<div class="f" id="f-code" style="margin-top:18px"><label for="code">Code from the email</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Enter the code"><div class="err">That code didn't work. Check it, or send a new one.</div></div><div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><button type="button" class="btn" id="verifyCode">Verify</button><button type="button" class="btn ghost" id="sendCode">Send a new code</button></div>`:''}
<p class="count" id="codeMsg">${S.codeSent?`Code sent to ${esc(S.email)}. Check your inbox and spam folder. It works for 1 hour.`:''}</p>`},

()=>`<h2>Quick scan of your website.</h2><p class="sub">Our AI reads ${esc(dom(S.co.web)||'your website')} and suggests your categories and products. You confirm everything on the next step. No long forms.</p>
<button type="button" class="btn" id="scanWeb">${S.scanned?'Scan again':'Scan my website'}</button>
<div id="scanMsg" class="count" aria-live="polite" style="margin-top:14px">${S.scanned?`Scan done. ${S.items.length} items found. Continue to confirm them.`:'Takes about 30 seconds. You can upload a catalogue after registering.'}</div>`,

()=>{const groups={};S.items.forEach((x,i)=>{(groups[x.cat]=groups[x.cat]||[]).push([x,i])});
return`<h2>Confirm your products.</h2><p class="sub">${S.items.length?'Untick anything you don\'t supply. Add anything we missed.':'Add the products or services you supply.'}</p>
${S.summary?`<div class="note">${esc(S.summary)}</div>`:''}
${S.items.some(x=>x.pending)?`<div class="note"><b>Some products are new to our list.</b> Items marked "Under approval" are being added to our categories. They'll show on your profile once approved.</div>`:''}
${planNote(limitMsg)}
<div id="items">${Object.entries(groups).map(([c,rows])=>`<div class="grp"><div class="lbl">${esc(c)} <em>${rows.filter(([x])=>x.keep).length} of ${rows.length}</em></div>${rows.map(([x,i])=>`<label class="item ${x.keep?'':'off'}"><input type="checkbox" data-keep="${i}" ${x.keep?'checked':''}><span><b>${esc(x.sub)}</b>${Object.entries(x.a||{}).filter(([,v])=>v).length?`<small>${Object.entries(x.a).filter(([,v])=>v).map(([k,v])=>`${esc(k.replace(/\s*\(.*\)$/,''))}: ${esc(v)}`).join(' · ')}</small>`:''}<small class="src">${x.src==='typed'?'Added by you':'Found in your '+esc(x.src)}${x.pending?' · <span class="pend">Under approval</span>':''}</small></span></label>`).join('')}</div>`).join('')}</div>
<div class="addrow"><div class="lbl" style="margin-top:20px">Add a product or service</div>
<div class="two"><div class="f"><select id="addCat"><option value="">Category</option><optgroup label="Products">${Object.keys(TAX.mat).map(c=>`<option>${esc(c)}</option>`).join('')}</optgroup><optgroup label="Services">${Object.keys(TAX.svc).map(c=>`<option>${esc(c)}</option>`).join('')}</optgroup></select></div>
<div class="f"><select id="addSub" disabled><option value="">Type</option></select></div></div>
<button type="button" class="btn ghost" id="addItem" style="padding:0">+ Add</button></div>
<div class="err" id="itemErr" style="display:none;margin-top:10px">Keep or add at least one product or service</div>
${keptCats().some(c=>!isSvc(c))?`<div class="lbl" style="margin-top:22px">Special service capability <em>optional</em></div>${chips('special',SPECIAL,S.special)}<p class="count">Only tick what you can prove. Buyers needing these conditions only see suppliers who declare them.</p>`:''}
<div class="f" style="margin-top:22px"><label for="brands">Brands you make or represent <em>optional</em></label><input id="brands" type="text" value="${esc(S.brands)}" placeholder="e.g. Own brand, or authorized for KSB"></div>`},

()=>{const c=keptCats(),m=c.some(x=>!isSvc(x)),s=c.some(isSvc);return`<h2>Where do you work?</h2><p class="sub">${m&&s?'Regions you deliver products to, and cities where you do service jobs.':m?'Pick every region you deliver to.':'Pick every city where you do service jobs.'}</p>
${m?`<div class="lbl">Regions you deliver to</div>${chips('regions',REGIONS,S.regions)}<div class="err" id="regErr" style="display:none;margin-top:8px">Pick at least one region</div>`:''}
${s?`<div class="lbl" style="margin-top:${m?26:0}px">Cities covered for services</div>${chips('cities',CITIES,S.cities)}<div class="err" id="cityErr" style="display:none;margin-top:8px">Pick at least one city</div>`:''}`},

()=>`<h2>Approvals and certificates.</h2><p class="sub">Optional. Small traders without certificates can still join.</p>
<div class="lbl">Approved vendor with <em>declared</em></div>
${chips('appr',APPROVALS,S.appr)}
<p class="count">Shown to buyers as "declared". You can upload proof after registering.</p>
<div class="lbl" style="margin-top:26px">Certificates</div>
${chips('certs',CERTS,S.certs)}`,

()=>{const row=(k,v)=>`<tr><th>${k}</th><td>${v?esc(v):'<span style="color:var(--mut)">Not given</span>'}</td></tr>`;
return`<h2>Check and submit.</h2><p class="sub">You can edit your profile any time after registering.</p>
<table class="rev">${row('Company',S.co.name)}${row('Location',[S.co.city,S.co.country].filter(Boolean).join(', '))}${row('Website',S.co.web)}${row('Phone',S.co.phone)}${row('Company email',S.email)}${row('Type',S.type)}${row('Categories',keptCats().join(', '))}${row('Products / services',kept().map(x=>x.sub).join(', '))}${row('Special service capability',S.special.join(', '))}${row('Brands',S.brands)}${row('Regions',S.regions.join(', '))}${row('Cities covered',S.cities.join(', '))}${row('Approvals (declared)',S.appr.join(', '))}${row('Certificates',S.certs.join(', '))}${row('Plan',S.plan)}</table>
<label class="agree"><input type="checkbox" id="agree" ${S.agree?'checked':''}><span>I confirm these details are accurate and that I represent this company. Profiles are reviewed before going live.</span></label>
<div class="err" id="agreeErr" style="display:none">Please confirm to continue</div>`}
];

function render(){
  panel.innerHTML=R[S.step]();
  $('stepName').textContent=STEPS[S.step];$('stepNum').textContent=`Step ${S.step+1} of ${STEPS.length}`;
  $('rail').innerHTML=STEPS.map((_,i)=>`<span class="${i<=S.step?'on':''}"></span>`).join('');
  $('back').style.visibility=S.step?'visible':'hidden';
  $('next').textContent=S.step===STEPS.length-1?'Submit':S.step===3&&!S.scanned?'Skip, choose myself':'Continue';
  $('next').style.display=S.step===2&&!verified()?'none':'';
  if(S.step===2&&!verified())checkEmail(false);
  save();
}

function checkEmail(strict){
  const v=(S.email||'').trim().toLowerCase(),f=$('f-email'),h=$('emailHint');if(!f)return true;
  const d=v.split('@')[1]||'',web=dom(S.co.web);let msg='',ok=true;
  if(!v){ok=false;msg='Enter your company email'}
  else if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)){ok=false;msg='Enter a valid email address'}
  else if(FREE.includes(d)){ok=false;msg='Free email isn\'t accepted for suppliers. Use your company email.'}
  f.classList.toggle('bad',!ok&&(strict||!!v));f.querySelector('.err').textContent=msg;
  h.innerHTML=ok&&v&&web&&!(d===web||d.endsWith('.'+web)||web.endsWith('.'+d))?`<div class="warn">This email domain (${esc(d)}) doesn't match your website (${esc(web)}). That's fine, but we may ask for proof.</div>`:'';
  return ok;
}

function validate(){
  let ok=true;const req=(id,cond)=>{const f=$('f-'+id);const bad=!cond;f&&f.classList.toggle('bad',bad);if(bad)ok=false};
  if(S.step===0){req('name',S.co.name?.trim());req('country',S.co.country);req('city',S.co.city?.trim());req('web',dom(S.co.web).includes('.'));req('phone',(S.co.phone||'').replace(/\D/g,'').length>=7)}
  if(S.step===1){ok=!!S.type;$('typeErr').style.display=ok?'none':'block'}
  if(S.step===2)ok=verified();
  if(S.step===4){const k=kept().length>0;$('itemErr').style.display=k?'none':'block';const lim=!FREE_CATS||keptCats().length<=FREE_CATS;if(!lim)$('planNote').scrollIntoView({behavior:'smooth',block:'center'});ok=k&&lim}
  if(S.step===5){const c=keptCats(),m=c.some(x=>!isSvc(x)),s=c.some(isSvc);const r=!m||S.regions.length>0,ci=!s||S.cities.length>0;if(m)$('regErr').style.display=r?'none':'block';if(s)$('cityErr').style.display=ci?'none':'block';ok=r&&ci}
  if(S.step===7){ok=S.agree;$('agreeErr').style.display=ok?'none':'block'}
  if(!ok){const b=panel.querySelector('.bad input,.bad select');b&&b.focus()}
  return ok;
}

const go=n=>{S.step=n;render();window.scrollTo({top:$('top').offsetHeight,behavior:'smooth'})};
$('form').addEventListener('submit',async e=>{e.preventDefault();if(busy||!validate())return;
  if(S.step===2&&verified()&&!supId){try{busy=true;await saveDraft()}catch(e){busy=false;return fail(e)}busy=false;if(!supId)return}
  if(S.step===3&&!S.scanned){S.items=S.items||[];return go(4)}
  if(S.step<STEPS.length-1)return go(S.step+1);
  openPlans(true)});
$('back').addEventListener('click',()=>{if(S.step)go(S.step-1)});

panel.addEventListener('input',e=>{const t=e.target;
  if(S.step===0&&t.id){S.co[t.id]=t.value;$('f-'+t.id)?.classList.remove('bad')}
  if(t.id==='email'){S.email=t.value;S.codeSent=false;checkEmail(false)}
  if(t.id==='code')$('f-code').classList.remove('bad');
  if(t.id==='brands')S.brands=t.value;
  save()});
panel.addEventListener('change',e=>{const t=e.target;
  if(t.id==='country'){S.co.country=t.value;$('f-country').classList.remove('bad')}
  if(t.id==='agree'){S.agree=t.checked;$('agreeErr').style.display='none'}
  if(t.dataset.keep!==undefined){const x=S.items[+t.dataset.keep];limitMsg='';
    if(FREE_CATS&&t.checked&&!keptCats().includes(x.cat)&&keptCats().length>=FREE_CATS){t.checked=false;limitMsg=LIMIT;render();$('planNote').scrollIntoView({behavior:'smooth',block:'center'});return}
    x.keep=t.checked;render();return}
  if(t.id==='addCat'){const s=$('addSub'),c=t.value,subs=Object.keys(CATS[c]||{});s.innerHTML=`<option value="">Type</option>${subs.map(x=>`<option>${esc(x)}</option>`).join('')}`;s.disabled=!c;if(isSvc(c))s.value=c}
  save()});
panel.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.type){S.type=b.dataset.type;render();return}
  if(b.dataset.chip){const a=S[b.dataset.chip],v=b.dataset.v,i=a.indexOf(v);i<0?a.push(v):a.splice(i,1);render();return}
  if(b.id==='sendCode')return sendCode(b);
  if(b.id==='verifyCode')return verifyCode(b);
  if(b.id==='changeEmail'){await SB.auth.signOut();session=null;supId=null;S.codeSent=false;render();return}
  if(b.id==='scanWeb')return scan(b);
  if(b.id==='seePlans')return openPlans(false);
  if(b.id==='addItem'){const c=$('addCat').value,s=$('addSub').value;if(!c||!s)return;limitMsg='';
    if(FREE_CATS&&!keptCats().includes(c)&&keptCats().length>=FREE_CATS){limitMsg=LIMIT;render();$('planNote').scrollIntoView({behavior:'smooth',block:'center'});return}if(!S.items.some(x=>x.cat===c&&x.sub===s))S.items.push({cat:c,sub:s,a:{},src:'typed',keep:true});else S.items.find(x=>x.cat===c&&x.sub===s).keep=true;render();return}
});

const veil=$('veil'),sheet=$('sheet');
const msg=(t,sub,extra='')=>{sheet.innerHTML=`<div class="done">${t}${sub}${extra}</div>`;veil.classList.add('show')};
const fail=e=>msg(`<h2 id="sheetTitle">Something went wrong.</h2>`,`<p class="sub">${esc(e&&e.message||e)}</p>`,`<button type="button" class="btn" id="closeS">Close</button>`);
let finalPick=false;
function openPlans(final){finalPick=final;
  const P=[['Free','',`Appears in matching results${FREE_CATS?` · up to ${FREE_CATS} categories`:''}`],['Gold','g',`Verified badge after document checks · buyers' first trust signal`],['Sponsored','s',`Top 5 placement in relevant buyer searches · monthly visibility report`]];
  sheet.innerHTML=`<h2 id="sheetTitle">Choose your listing.</h2><p class="sub">Paid plans open soon. Choose one and we'll contact you with prices before you pay anything.</p>
  <div class="opts">${P.map(([n,c,d])=>`<button type="button" class="opt plan ${S.plan===n?'on':''}" data-plan="${n}" aria-pressed="${S.plan===n}"><span class="dot"></span><span><b>${n}${c?`<span class="tag ${c}">${c==='g'?'Verified':'Ad'}</span>`:''}</b><small>${d}</small></span></button>`).join('')}</div>
  <div class="nav"><button type="button" class="btn ghost" id="closeS">Back</button><button type="button" class="btn" id="confirmS">${final?`Submit with ${S.plan}`:`Use ${S.plan}`}</button></div>`;
  veil.classList.add('show');$('confirmS').focus();
}
sheet.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.plan){S.plan=b.dataset.plan;save();openPlans(finalPick)}
  if(b.id==='closeS'){veil.classList.remove('show');render()}
  if(b.id==='confirmS'){if(!finalPick){veil.classList.remove('show');render();return}submit(b)}
  if(b.id==='upDocs')uploadDocs(b);
  if(b.id==='again'){try{localStorage.removeItem(KEY)}catch(e){}S=blank();veil.classList.remove('show');render();window.scrollTo({top:0})}});
veil.addEventListener('click',e=>{if(e.target===veil){veil.classList.remove('show');render()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')veil.classList.remove('show')});

// ---- email code ----
async function sendCode(b){
  if(!checkEmail(true))return;if(!SB)return fail('Could not reach the server.');
  b.disabled=true;b.textContent='Sending…';
  const {error}=await SB.auth.signInWithOtp({email:S.email.trim().toLowerCase(),options:{shouldCreateUser:true}});
  b.disabled=false;
  if(error){b.textContent='Send code';return fail(error)}
  S.codeSent=true;render();$('code')?.focus();
}
async function verifyCode(b){
  const code=($('code').value||'').replace(/\D/g,'');if(code.length<6){$('f-code').classList.add('bad');return}
  b.disabled=true;b.textContent='Checking…';
  const {data,error}=await SB.auth.verifyOtp({email:S.email.trim().toLowerCase(),token:code,type:'email'});
  b.disabled=false;b.textContent='Verify';
  if(error||!data.session){$('f-code').classList.add('bad');return}
  session=data.session;S.codeSent=false;
  try{if(await saveDraft()==='registered')return}catch(e){return fail(e)}
  go(3);
}
async function saveDraft(){
  const row={name:S.co.name,country:S.co.country,city:S.co.city,website:S.co.web,phone:S.co.phone,year_founded:+S.co.year||null,supplier_type:S.type};
  supId=null;const {data:ex,error:e9}=await SB.from('suppliers').select('id,status').limit(1);if(e9)throw e9;
  if(ex&&ex.length){supId=ex[0].id;if(ex[0].status!=='draft'){showRegistered(ex[0]);return 'registered'}const {error}=await SB.from('suppliers').update(row).eq('id',supId);if(error)throw error}
  else{const {data,error}=await SB.from('suppliers').insert(row).select('id').single();if(error)throw error;supId=data.id;
    const {error:e2}=await SB.from('supplier_contacts').insert({supplier_id:supId,email:session.user.email.toLowerCase(),phone:S.co.phone,is_main:true});if(e2)throw e2}
}

// ---- upload and AI scan ----
async function uploadFile(f,type){
  const ext=(f.name.match(/\.[A-Za-z0-9]{1,6}$/)||[''])[0].toLowerCase();const path=`${session.user.id}/${Date.now()}-${Math.random().toString(36).slice(2,8)}${ext}`;
  const {error}=await SB.storage.from('supplier-docs').upload(path,f);if(error)throw error;
  const {error:e2}=await SB.from('supplier_documents').insert({supplier_id:supId,doc_type:type,file_path:path,original_name:f.name});if(e2)throw e2;
}
async function scan(b){
  const m=$('scanMsg');if(busy)return;
  if(!verified()){m.textContent='Please verify your company email first (step 3).';return}
  try{if(await saveDraft()==='registered')return}catch(e){m.textContent=e.message||String(e);return}if(!supId)return;
  busy=true;b.disabled=true;
  try{
    m.textContent='Reading your website… this takes about 30 seconds.';
    const {data,error}=await SB.functions.invoke('supplier-check',{body:{supplier_id:supId,trigger:'registration',use_catalogue:false}});
    if(error){let t='';try{t=(await error.context.json()).error}catch(_){}throw new Error(t||error.message)}
    const res=await waitFor(data.check_id,m);
    const prev=S.items.filter(x=>x.src==='typed');
    S.items=[...(res.core_products||[]).map(p=>({cat:p.category,sub:p.subcategory,cid:p.category_id||null,pending:!!p.pending,a:p.attribute_values||{},src:p.source||'website',keep:true})),...prev.filter(x=>!(res.core_products||[]).some(p=>p.category===x.cat&&p.subcategory===x.sub))];
    const cnt={};S.items.forEach(x=>cnt[x.cat]=(cnt[x.cat]||0)+1);
    const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]);
    S.items.forEach(x=>x.keep=!FREE_CATS||top.slice(0,FREE_CATS).includes(x.cat));limitMsg='';
    S.summary=res.summary||'';S.scanned=true;
    const br=[...new Set((res.core_products||[]).flatMap(p=>p.brands||[]))];if(br.length&&!S.brands)S.brands=br.slice(0,12).join(', ');
    busy=false;go(4);
  }catch(e){busy=false;b.disabled=false;m.innerHTML=`${esc(e.message||e)}<br>You can try again, or skip and choose your products yourself.`}
}
async function waitFor(id,m){
  const t0=Date.now();
  while(Date.now()-t0<120000){
    await new Promise(r=>setTimeout(r,3000));
    const {data}=await SB.from('supplier_ai_checks').select('status,result,error').eq('id',id).single();
    if(data&&data.status==='done')return data.result;
    if(data&&data.status==='failed')throw new Error('The scan could not finish.');
    m.textContent=`Still reading… ${Math.round((Date.now()-t0)/1000)} seconds.`;
  }
  throw new Error('The scan is taking too long.');
}

// ---- submit ----
async function submit(b){
  b.disabled=true;b.textContent='Saving…';
  try{
    if(await saveDraft()==='registered')return;
    const {data:cats,error:e0}=await SB.from('categories').select('id,category,subcategory');if(e0)throw e0;
    for(const t of ['supplier_capabilities','supplier_coverage','supplier_approvals']){const {error}=await SB.from(t).delete().eq('supplier_id',supId);if(error)throw error}
    const caps=kept().map(x=>{const c=x.cid?{id:x.cid}:cats.find(c=>c.category===x.cat&&c.subcategory===x.sub);return c&&{supplier_id:supId,category_id:c.id,attribute_values:x.a||{},came_from:x.src==='typed'?'typed':x.src}}).filter(Boolean);
    if(caps.length){const {error}=await SB.from('supplier_capabilities').insert(caps);if(error)throw error}
    const ks=keptCats(),m=ks.some(x=>!isSvc(x)),s=ks.some(isSvc);
    const cov=[...(m?S.regions:[]).map(r=>({supplier_id:supId,kind:'region',place:r})),...(s?S.cities:[]).map(r=>({supplier_id:supId,kind:'city',place:r}))];
    if(cov.length){const {error}=await SB.from('supplier_coverage').insert(cov);if(error)throw error}
    const ap=[...S.appr.map(n=>({supplier_id:supId,kind:'approval',name:n})),...S.certs.map(n=>({supplier_id:supId,kind:'certificate',name:n}))];
    if(ap.length){const {error}=await SB.from('supplier_approvals').insert(ap);if(error)throw error}
    const {error:e1}=await SB.from('suppliers').update({brands:S.brands||null,special_capabilities:m?S.special:[],requested_plan:S.plan,status:'registered'}).eq('id',supId);if(e1)throw e1;
    const plan=S.plan,name=S.co.name,pend=kept().filter(x=>x.pending).length;try{localStorage.removeItem(KEY)}catch(e){}S=blank();
    msg(`<div class="tick">✓</div><h2 id="sheetTitle">You're registered.</h2>`,`<p class="sub"><b>${esc(name)}</b> is saved. Buyers can now find you, marked "Under review" until we confirm your business. Upload your documents below to speed this up.${pend?` ${pend===1?'One of your products is':pend+' of your products are'} new to our list and will show on your profile once approved.`:''}${plan!=='Free'?` We'll contact you about your <b>${esc(plan)}</b> plan.`:''}</p>`,docsBox());
  }catch(e){b.disabled=false;b.textContent='Try again';fail(e)}
}
const docsBox=()=>`<div class="f" style="text-align:left;margin-top:18px"><label for="upFiles">Upload proof documents <em>optional · CR, VAT, certificates, approvals (PDF or image)</em></label><input id="upFiles" type="file" multiple accept=".pdf,image/*" class="file"><select id="upType" style="margin-top:10px"><option>CR</option><option>VAT</option><option>Certificate</option><option>Authorization letter</option><option>Company profile</option><option>Catalogue</option><option>Other</option></select></div><button type="button" class="btn" id="upDocs" style="margin-top:12px">Upload</button><p class="count" id="upMsg"></p><p class="count" style="margin-top:14px"><a href="profile.html" style="color:var(--blue)">Manage your profile</a>: edit details, products and documents any time.</p>`;
async function uploadDocs(b){
  const fs=[...($('upFiles')?.files||[])],t=$('upType').value,m=$('upMsg');if(!fs.length){m.textContent='Choose a file first.';return}
  b.disabled=true;m.textContent='Uploading…';let ok=0;
  for(const f of fs){if(f.size>20*1024*1024){m.textContent=`${f.name} is over 20 MB.`;continue}try{await uploadFile(f,t);ok++}catch(e){}}
  m.textContent=`${ok} of ${fs.length} uploaded.`;b.disabled=false;
}
function showRegistered(sup){msg(`<div class="tick">✓</div><h2 id="sheetTitle">You're registered.</h2>`,`<p class="sub"><b>${esc(sup.name||S.co.name)}</b> is ${sup.status==='live'?'live':'visible to buyers as "Under review" while we confirm your business'}.</p>`,docsBox())}

// ---- on load: read settings, then resume a signed-in supplier ----
if(SB){SB.from('platform_settings').select('value').eq('key','free_category_limit').maybeSingle().then(({data})=>{FREE_CATS=+(data&&data.value)||0}).catch(()=>{}).finally(()=>SB.auth.getSession().then(async({data})=>{session=data.session;if(!session){render();return}
  const {data:ex}=await SB.from('suppliers').select('id,name,status,country,city,website,phone,supplier_type').limit(1);
  if(ex&&ex.length){supId=ex[0].id;
    if(ex[0].status!=='draft')return showRegistered(ex[0]);
    if(!S.co.name){const x=ex[0];S.co={name:x.name,country:x.country,city:x.city,web:x.website,phone:x.phone};S.type=x.supplier_type;S.email=session.user.email}
    if(S.step<3&&verified())S.step=3}
  render()}))}else render();
}
