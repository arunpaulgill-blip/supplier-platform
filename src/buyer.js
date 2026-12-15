// Buyer sign up and sign in (step 3.1): company email + 8-digit code, then a short form.
// Free email (Gmail, Yahoo, Hotmail...) is accepted but waits for Arun's approval; the database decides the status.
(function(){
const SB = window.supabase.createClient('https://nsknbqvkfeetiiiforqw.supabase.co','sb_publishable_Wy1eosnJpVzCI91ptpu0fA_CoRsYoWC');
const app = document.getElementById('app');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){const m=$('msg');m.textContent=t;m.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>m.style.display='none',3500);}
const errText = e => (e && (e.message || e.error_description)) || String(e);
const FREE = ['gmail.com','googlemail.com','yahoo.com','yahoo.co.in','yahoo.co.uk','hotmail.com','outlook.com','live.com','msn.com','icloud.com','me.com','aol.com','proton.me','protonmail.com','yandex.com','yandex.ru','mail.com','gmx.com','gmx.net','zoho.com','rediffmail.com','qq.com','163.com','126.com'];
const isFree = e => FREE.includes(String(e||'').split('@')[1]?.toLowerCase());
const COUNTRIES = ['Saudi Arabia','United Arab Emirates','Kuwait','Qatar','Bahrain','Oman','Iraq','Egypt','Jordan','India','Other'];

let EMAIL = '', SENT = false, U = null, B = null;

function signin(){
  $('who').textContent = '';
  app.innerHTML = `<div class="card signin"><h1>Find suppliers, free.</h1>
    <p class="sub">Sign in or create a buyer account with your company email. We'll email you an 8-digit code.</p>
    <div class="f"><label class="l" for="em">Company email</label><input id="em" type="email" autocomplete="email" value="${esc(EMAIL)}" placeholder="name@yourcompany.com"></div>
    <div id="freeNote"></div>
    ${SENT?`<div class="f"><label class="l" for="code">Code from the email</label><input id="code" inputmode="numeric" maxlength="10" autocomplete="one-time-code" placeholder="8-digit code"></div>`:''}
    <div class="row"><button class="btn" id="go">${SENT?'Continue':'Send code'}</button>${SENT?'<button class="btn ghost" id="resend">Send a new code</button>':''}</div>
    <p class="sm" id="err" style="color:var(--red);min-height:1em"></p>
    <p class="sm mut">Are you a supplier? <a href="index.html">Register your company</a></p></div>`;
  const note = () => { const e=$('em').value.trim(); $('freeNote').innerHTML = isFree(e) ? `<div class="note">Free email like Gmail or Hotmail works, but your account will need a quick manual check before you can search. A company email gets you in straight away.</div>` : ''; };
  $('em').oninput = note; note();
  const send = async (b) => {
    EMAIL = $('em').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(EMAIL)) { $('err').textContent = 'Enter a valid email.'; return false; }
    b.disabled = true;
    const {error} = await SB.auth.signInWithOtp({email:EMAIL, options:{shouldCreateUser:true}});
    b.disabled = false;
    if (error) { $('err').textContent = 'Could not send a code. Wait a minute and try again.'; return false; }
    return true;
  };
  $('go').onclick = async () => {
    $('err').textContent = '';
    if (!SENT) { if (await send($('go'))) { SENT = true; signin(); toast('Code sent. Check your inbox and spam folder.'); } return; }
    const code = $('code').value.replace(/\D/g,'');
    if (code.length < 6) { $('err').textContent = 'Enter the code from the email.'; return; }
    $('go').disabled = true;
    const {error} = await SB.auth.verifyOtp({email:EMAIL, token:code, type:'email'});
    $('go').disabled = false;
    if (error) { $('err').textContent = 'That code did not work. Check it, or send a new one.'; return; }
    SENT = false; load();
  };
  const rs = $('resend'); if (rs) rs.onclick = async () => { $('err').textContent=''; if (await send(rs)) toast('New code sent. Use the latest email.'); };
}

async function out(){ await SB.auth.signOut(); U = null; B = null; signin(); }

async function load(){
  const {data:{session}} = await SB.auth.getSession();
  if (!session) return signin();
  U = session.user;
  $('who').innerHTML = `${esc(U.email)} · <a href="#" id="out">Sign out</a>`;
  $('out').onclick = e => { e.preventDefault(); out(); };
  app.innerHTML = `<div class="card mut">Loading…</div>`;
  const {data, error} = await SB.from('buyers').select('*').limit(1);
  if (error) { app.innerHTML = `<div class="card">Could not load your account: ${esc(errText(error))}</div>`; return; }
  B = data[0] || null;
  B ? home() : form();
}

function form(edit){
  const b = B || {};
  app.innerHTML = `<div class="card" style="max-width:560px;margin:30px auto">
    <h2>${edit?'Your details':'Almost there.'}</h2>
    <p class="sub">${edit?'Keep your company details up to date.':'Tell us who you are. It takes 30 seconds.'}</p>
    ${!edit && isFree(U.email) ? `<div class="note">You signed in with a free email (${esc(U.email)}). We'll check your account before you can search, usually within one working day.</div>` : ''}
    <div class="f"><label class="l" for="company">Company</label><input id="company" value="${esc(b.company)}" autocomplete="organization"></div>
    <div class="two"><div class="f"><label class="l" for="cname">Your name</label><input id="cname" value="${esc(b.contact_name)}" autocomplete="name"></div>
      <div class="f"><label class="l" for="pos">Position <span class="mut">optional</span></label><input id="pos" value="${esc(b.position)}" placeholder="e.g. Buyer, Procurement Engineer"></div></div>
    <div class="two"><div class="f"><label class="l" for="country">Country</label><select id="country"><option value="">Select</option>${COUNTRIES.map(c=>`<option ${b.country===c?'selected':''}>${c}</option>`).join('')}</select></div>
      <div class="f"><label class="l" for="city">City</label><input id="city" value="${esc(b.city)}" placeholder="e.g. Jubail"></div></div>
    <div class="f"><label class="l" for="phone">Phone <span class="mut">optional</span></label><input id="phone" value="${esc(b.phone)}" autocomplete="tel" placeholder="+966 …"></div>
    <div class="row"><button class="btn" id="save">${edit?'Save':'Create my account'}</button>${edit?'<button class="btn ghost" id="cancel">Cancel</button>':''}</div>
    <p class="sm" id="err" style="color:var(--red);min-height:1em"></p></div>`;
  if (edit) $('cancel').onclick = home;
  $('save').onclick = async () => {
    const row = {company:$('company').value.trim(), contact_name:$('cname').value.trim(), position:$('pos').value.trim()||null,
      country:$('country').value||null, city:$('city').value.trim()||null, phone:$('phone').value.trim()||null};
    if (row.company.length < 2 || row.contact_name.length < 2) { $('err').textContent = 'Enter your company and your name.'; return; }
    if (!row.country || !row.city) { $('err').textContent = 'Choose your country and enter your city.'; return; }
    $('save').disabled = true;
    const q = B ? SB.from('buyers').update(row).eq('id', B.id).select('*').single()
                : SB.from('buyers').insert({...row, email:U.email}).select('*').single();
    const {data, error} = await q;
    $('save').disabled = false;
    if (error) { $('err').textContent = errText(error); return; }
    B = data; home(); toast(edit ? 'Saved.' : 'Account created.');
  };
}

function home(){
  const b = B;
  let body;
  if (b.status === 'pending approval') body = `<h2>Thanks, ${esc(b.contact_name.split(' ')[0])}. We're checking your account.</h2>
      <p class="sub">You signed up with a free email, so we check every account by hand to keep the network safe. This usually takes one working day, and we'll email you at ${esc(b.email)}.</p>
      <p class="sm mut">Have a company email? Sign out and sign in with it to start straight away.</p>`;
  else if (b.status === 'rejected') body = `<h2>We couldn't approve this account.</h2>
      <p class="sub">Please sign in with your company email, or contact us if you think this is a mistake.</p>`;
  else body = `<h2>Welcome, ${esc(b.contact_name.split(' ')[0])}.</h2>
      <p class="sub">${esc(b.company)} · ${esc([b.city,b.country].filter(Boolean).join(', '))}</p>
      <div class="note" style="margin-top:12px"><b>Send a requirement:</b> paste an RFQ or upload a PDF, Excel, Word file or photo, and we'll find matching suppliers. This opens in the next update.</div>`;
  app.innerHTML = `<div class="card" style="max-width:620px;margin:30px auto">${body}
    <div class="row" style="margin-top:16px"><button class="btn ghost" id="edit">Edit my details</button></div></div>`;
  $('edit').onclick = () => form(true);
}

load();
})();
