/* Feather & Fin · live sync for the owner panel.
   Put this file next to the panel and load it after the panel script.
   Fill in your Supabase project URL and anon key below (Supabase → Project Settings → API). */
(function () {
  const CFG = {
    url: 'https://ydnubdoertkovgyqssic.supabase.co',
    anonKey: 'sb_publishable_7yfIIjClvgjH7fOJSQLCgg_h4aRvcmp'
  };
  const configured = !CFG.url.includes('YOUR-');
  const SEEN_KEY = 'ffs_seen_items';
  let sb = null, timer = null, busy = false, again = false, lastDb = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const client = () => {
    if (!sb && configured && window.supabase) sb = window.supabase.createClient(CFG.url, CFG.anonKey);
    return sb;
  };

  /* ---------- status badge ---------- */
  function setStatus(text, bad) {
    let el = document.getElementById('ffs-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ffs-status';
      el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:25;background:#1f5e3c;color:#fff;padding:6px 12px;border-radius:99px;font:600 12px system-ui;box-shadow:0 4px 12px rgba(0,0,0,.2)';
      document.body.appendChild(el);
    }
    el.style.background = bad ? '#c0392b' : '#1f5e3c';
    el.textContent = text;
  }

  /* ---------- owner sign-in (once; kept on this phone) ---------- */
  async function session() {
    const c = client(); if (!c) return null;
    const { data } = await c.auth.getSession();
    return data.session;
  }
  function showLogin(msg) {
    let box = document.getElementById('ffs-login');
    if (!box) {
      box = document.createElement('div');
      box.id = 'ffs-login';
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:40';
      box.innerHTML = `<div style="background:#fff;color:#23372b;border-radius:16px;padding:18px;max-width:360px;width:100%;font-family:system-ui">
        <h3 style="margin:0 0 6px;color:#1f5e3c">Sign in to publish live</h3>
        <p style="font-size:13px;color:#5f7a68;margin:0 0 10px">Use the owner email and password. Changes go live on the website after you sign in. You only need to do this once on this phone.</p>
        <input id="ffs-email" type="email" placeholder="Owner email" style="width:100%;padding:10px;margin:4px 0;border:1px solid #d9eadb;border-radius:10px;font-size:16px">
        <input id="ffs-pass" type="password" placeholder="Password" style="width:100%;padding:10px;margin:4px 0;border:1px solid #d9eadb;border-radius:10px;font-size:16px">
        <div id="ffs-msg" style="color:#d1495b;font-size:13px;min-height:18px"></div>
        <div style="display:flex;gap:8px">
          <button id="ffs-later" style="flex:1;padding:10px;border-radius:10px;border:1px solid #d9eadb;background:#fff">Later</button>
          <button id="ffs-go" style="flex:1;padding:10px;border-radius:10px;border:0;background:#2d7a4f;color:#fff;font-weight:700">Sign in</button>
        </div></div>`;
      document.body.appendChild(box);
      box.querySelector('#ffs-later').onclick = () => { box.hidden = true; };
      box.querySelector('#ffs-go').onclick = async () => {
        const email = box.querySelector('#ffs-email').value.trim();
        const password = box.querySelector('#ffs-pass').value;
        const r = await client().auth.signInWithPassword({ email, password });
        if (r.error) { box.querySelector('#ffs-msg').textContent = 'Could not sign in: ' + r.error.message; return; }
        box.hidden = true;
        if (lastDb) scheduleSync(lastDb);
      };
    }
    box.hidden = false;
    if (msg) box.querySelector('#ffs-msg').textContent = msg;
  }

  /* ---------- publishing ---------- */
  async function uploadPhoto(c, item) {
    const fp = item.photo.length + ':' + item.photo.slice(-24);
    if (item.photoFp === fp && item.photoUrl) return item.photoUrl;
    const blob = await (await fetch(item.photo)).blob();
    const path = item.id + '.jpg';
    const up = await c.storage.from('product-photos').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    item.photoFp = fp;
    item.photoUrl = c.storage.from('product-photos').getPublicUrl(path).data.publicUrl + '?v=' + Date.now();
    return item.photoUrl;
  }

  async function push(db) {
    const c = client();
    if (!configured || !c) return;
    if (!(await session())) { showLogin('Sign in once to publish changes to the website.'); setStatus('Not signed in: changes saved on this phone only', true); return; }
    setStatus('Publishing…');
    const now = new Date().toISOString();
    const shop = await c.from('shop_settings').upsert({
      id: 'main', name: db.shop.name, address: db.shop.address, phone: db.shop.phone,
      upi: db.shop.upi || '', footer: db.shop.footer || '', updated_at: now
    });
    if (shop.error) throw shop.error;

    const rows = [];
    for (const i of db.items) {
      const photo = i.photo ? await uploadPhoto(c, i) : (i.webImage || '');
      rows.push({
        id: i.id, name: i.name, cat: i.cat, price: i.price || 0, stock: i.stock,
        note: i.note || '', description: i.desc || '', photo_url: photo,
        image_credit: i.imageCredit || '', tile: typeof tileOf === 'function' ? tileOf(i) : '', updated_at: now
      });
    }
    if (rows.length) {
      const r = await c.from('shop_items').upsert(rows);
      if (r.error) throw r.error;
    }
    // remove items that were deleted in the panel
    const ids = db.items.map(i => i.id);
    const del = ids.length
      ? await c.from('shop_items').delete().not('id', 'in', '(' + ids.join(',') + ')')
      : await c.from('shop_items').delete().neq('id', '');
    if (del.error) throw del.error;
    // licences: private copy always kept; public copy and details only when "Show on website" is ticked
    const lic = db.licences || [];
    for (const l of lic) {
      let scanUrl = '';
      if (l.file) {
        const fp = l.file.length + ':' + l.file.slice(-24);
        if (l.fileFp !== fp) {
          const priv = await c.storage.from('licence-docs').upload(l.id + '.bin', await (await fetch(l.file)).blob(), { upsert: true, contentType: l.fileType || 'application/octet-stream' });
          if (priv.error) throw priv.error;
          l.fileFp = fp;
        }
        if (l.show) {
          const pub = await c.storage.from('licence-public').upload(l.id + '.bin', await (await fetch(l.file)).blob(), { upsert: true, contentType: l.fileType || 'application/octet-stream' });
          if (pub.error) throw pub.error;
          scanUrl = c.storage.from('licence-public').getPublicUrl(l.id + '.bin').data.publicUrl + '?v=' + Date.now();
        } else {
          await c.storage.from('licence-public').remove([l.id + '.bin']);
        }
      }
      const r = await c.from('shop_licences').upsert({
        id: l.id, title: l.title, number: l.number || '', valid_till: l.validTill || null,
        show_public: !!l.show, scan_public_url: scanUrl, updated_at: now
      });
      if (r.error) throw r.error;
    }
    const lids = lic.map(l => l.id);
    const lDel = lids.length
      ? await c.from('shop_licences').delete().not('id', 'in', '(' + lids.join(',') + ')')
      : await c.from('shop_licences').delete().neq('id', '');
    if (lDel.error) throw lDel.error;

    const web = await c.from('site_content').upsert({ key: 'web', value: db.web || {}, updated_at: now });
    if (web.error) throw web.error;

    setStatus('Live on the website · ' + new Date().toLocaleTimeString());
  }

  function scheduleSync(db) {
    lastDb = db;
    clearTimeout(timer);
    timer = setTimeout(run, 1200);
  }
  async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { await push(lastDb); }
    catch (e) { setStatus('Not published: ' + (e.message || e), true); }
    busy = false;
    if (again) { again = false; scheduleSync(lastDb); }
  }

  /* ---------- licensed photo suggestions (owner approves every photo) ---------- */
  const OK_LICENCE = /^(CC|Public domain|PD)/i;
  async function findImages(name) {
    const q = String(name).replace(/\(.*?\)/g, '').trim();
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch='
      + encodeURIComponent(q) + '&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=extmetadata|url&iiurlwidth=600&format=json&origin=*';
    const res = await fetch(url);
    const json = await res.json();
    const pages = Object.values((json.query && json.query.pages) || {});
    return pages.map(p => {
      const ii = p.imageinfo && p.imageinfo[0];
      if (!ii) return null;
      const m = ii.extmetadata || {};
      const lic = (m.LicenseShortName && m.LicenseShortName.value) || '';
      const artist = ((m.Artist && m.Artist.value) || 'Unknown').replace(/<[^>]+>/g, '').trim();
      return { thumb: ii.thumburl, page: ii.descriptionurl, lic, artist };
    }).filter(x => x && x.thumb && OK_LICENCE.test(x.lic));
  }

  async function showImagePicker(item) {
    let box = document.getElementById('ffs-images');
    if (!box) {
      box = document.createElement('div');
      box.id = 'ffs-images';
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:35';
      document.body.appendChild(box);
    }
    box.hidden = false;
    box.innerHTML = `<div style="background:#fff;color:#23372b;border-radius:16px;padding:16px;max-width:520px;width:100%;max-height:90vh;overflow:auto;font-family:system-ui">
      <h3 style="margin:0 0 6px;color:#1f5e3c">Photos for ${esc(item.name)}</h3>
      <p style="font-size:13px;color:#5f7a68;margin:0 0 10px">These are free-licence photos from Wikimedia Commons, each with its credit. Nothing is used unless you approve it.</p>
      <label style="display:flex;gap:8px;align-items:flex-start;font-size:14px;margin-bottom:10px"><input id="ffs-approve" type="checkbox" style="margin-top:3px"><span>I approve using a photo I choose below for this listing, and I will keep the photo credit shown.</span></label>
      <div id="ffs-list" style="font-size:14px">Searching…</div>
      <button id="ffs-skip" style="margin-top:12px;width:100%;padding:10px;border-radius:10px;border:1px solid #d9eadb;background:#fff">Skip, I will upload my own photo</button>
    </div>`;
    const list = box.querySelector('#ffs-list');
    const approve = box.querySelector('#ffs-approve');
    const done = () => { box.hidden = true; scheduleSync(lastDb); };
    box.querySelector('#ffs-skip').onclick = () => { item.imgChecked = true; done(); };
    let found = [];
    try { found = await findImages(item.name); }
    catch (e) { list.textContent = 'Could not search photos right now. You can upload your own photo later.'; return; }
    if (!found.length) { list.textContent = 'No free-licence photo found for this name. Upload your own photo, or try a more exact name.'; return; }
    list.innerHTML = found.map((f, k) => `<div style="display:flex;gap:10px;align-items:center;border-top:1px solid #d9eadb;padding:8px 0">
      <img src="${esc(f.thumb)}" alt="" style="width:76px;height:76px;object-fit:cover;border-radius:10px">
      <div style="flex:1;min-width:0"><div style="font-size:12px;color:#5f7a68">${esc(f.lic)} · ${esc(f.artist)}</div>
      <a href="${esc(f.page)}" target="_blank" rel="noopener" style="font-size:12px">View source</a></div>
      <button data-k="${k}" disabled style="padding:8px 10px;border-radius:10px;border:0;background:#2d7a4f;color:#fff;font-weight:600">Use</button></div>`).join('');
    approve.onchange = () => list.querySelectorAll('button[data-k]').forEach(b => b.disabled = !approve.checked);
    list.querySelectorAll('button[data-k]').forEach(b => b.onclick = () => {
      const f = found[+b.dataset.k];
      item.webImage = f.thumb;
      item.imageCredit = `Photo: ${f.artist} · ${f.lic} · Wikimedia Commons`;
      item.imgChecked = true;
      done();
    });
  }

  function offerNewItems(db) {
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)); } catch (e) {}
    if (!Array.isArray(seen)) { // first run: existing items are not offered
      localStorage.setItem(SEEN_KEY, JSON.stringify(db.items.map(i => i.id)));
      return;
    }
    const fresh = db.items.find(i => !seen.includes(i.id) && !i.photo && !i.webImage);
    localStorage.setItem(SEEN_KEY, JSON.stringify(db.items.map(i => i.id)));
    if (fresh) showImagePicker(fresh);
  }

  /* ---------- hook used by the panel ---------- */
  window.FFSync = {
    onSave(db) {
      if (!configured) return;
      lastDb = db;
      scheduleSync(db);
      offerNewItems(db);
    },
    signIn: () => showLogin()
  };
  if (!configured) setStatus('Live sync not set up yet', true);
})();
