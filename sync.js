/* Feather & Fin · Live sync for Poonam & Tushar's owner panel. */
(function () {
  const CFG = {
    url: 'https://ydnubdoertkovgyqssic.supabase.co',
    anonKey: 'sb_publishable_7yfIIjClvgjH7fOJSQLCgg_h4aRvcmp'
  };
  const configured = !CFG.url.includes('YOUR-');
  const SEEN_KEY = 'ffs_seen_items';
  let sb = null, timer = null, busy = false, again = false, lastDb = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const client = () => {
    if (!sb && configured && window.supabase) sb = window.supabase.createClient(CFG.url, CFG.anonKey);
    return sb;
  };
  const inFilter = ids => '("' + ids.map(x => String(x).replace(/"/g, '')).join('","') + '")';

  function setStatus(text, bad = false) {
    let el = document.getElementById('ffs-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ffs-status';
      el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:35;background:#1f5e3c;color:#fff;padding:7px 13px;border-radius:99px;font:700 12px "Nunito",system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,0.22);cursor:pointer';
      el.title = 'Tap to sign in or check live sync';
      el.onclick = () => showLogin();
      document.body.appendChild(el);
    }
    el.style.background = bad ? '#c0392b' : '#1f5e3c';
    el.textContent = text;
  }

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
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:60';
      box.innerHTML = `<div style="background:#fff;color:#23372b;border-radius:18px;padding:18px;max-width:370px;width:100%;font-family:'Nunito',system-ui,sans-serif;box-shadow:0 16px 40px rgba(0,0,0,0.25)">
        <h3 style="margin:0 0 6px;color:#1f5e3c">Sign in to publish live</h3>
        <p style="font-size:13px;color:#5f7a68;margin:0 0 10px">Use the owner email and password. Changes go live on featherandfin.in after you sign in.</p>
        <input id="ffs-email" type="email" placeholder="Owner email" style="width:100%;padding:10px;margin:4px 0;border:1px solid #d9eadb;border-radius:10px;font-size:15px">
        <input id="ffs-pass" type="password" placeholder="Password" style="width:100%;padding:10px;margin:4px 0;border:1px solid #d9eadb;border-radius:10px;font-size:15px">
        <div id="ffs-msg" style="color:#d1495b;font-size:13px;min-height:18px;margin-bottom:6px"></div>
        <div style="display:flex;gap:8px">
          <button id="ffs-later" style="flex:1;padding:10px;border-radius:10px;border:1px solid #d9eadb;background:#fff;cursor:pointer;font-weight:700">Later</button>
          <button id="ffs-go" style="flex:1;padding:10px;border-radius:10px;border:0;background:#2d7a4f;color:#fff;font-weight:800;cursor:pointer">Sign in</button>
        </div></div>`;
      document.body.appendChild(box);
      box.querySelector('#ffs-later').onclick = () => { box.hidden = true; };
      box.querySelector('#ffs-go').onclick = async () => {
        const c = client(); if (!c) return;
        const email = box.querySelector('#ffs-email').value.trim();
        const password = box.querySelector('#ffs-pass').value;
        box.querySelector('#ffs-msg').textContent = 'Signing in...';
        const r = await c.auth.signInWithPassword({ email, password });
        if (r.error) { box.querySelector('#ffs-msg').textContent = 'Could not sign in: ' + r.error.message; return; }
        box.hidden = true;
        setStatus('Signed in · live sync ready');
        if (lastDb) scheduleSync(lastDb);
      };
    }
    box.hidden = false;
    if (msg) box.querySelector('#ffs-msg').textContent = msg;
  }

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
    const c = client(); if (!configured || !c) return;
    if (!(await session())) {
      showLogin('Sign in once to publish changes to the website.');
      setStatus('Not signed in: saved on this phone only', true);
      return;
    }
    setStatus('Publishing...');
    const now = new Date().toISOString();
    const shop = await c.from('shop_settings').upsert({
      id: 'main', name: db.shop.name, address: db.shop.address, phone: db.shop.phone,
      upi: db.shop.upi || '', footer: db.shop.footer || '', updated_at: now
    });
    if (shop.error) throw shop.error;

    const rows = [];
    for (const i of db.items) {
      const photo = i.photo ? await uploadPhoto(c, i) : (i.webImage || i.photoUrl || '');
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
    const ids = db.items.map(i => i.id);
    const del = ids.length ? await c.from('shop_items').delete().not('id', 'in', inFilter(ids)) : await c.from('shop_items').delete().neq('id', '');
    if (del.error) throw del.error;

    const lic = db.licences || [];
    for (const l of lic) {
      let scanUrl = l.scanUrl || '';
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
          l.scanUrl = scanUrl;
        } else {
          await c.storage.from('licence-public').remove([l.id + '.bin']);
          scanUrl = '';
        }
      }
      const r = await c.from('shop_licences').upsert({
        id: l.id, title: l.title, number: l.number || '', valid_till: l.validTill || null,
        show_public: !!l.show, scan_public_url: scanUrl, updated_at: now
      });
      if (r.error) throw r.error;
    }
    const lids = lic.map(l => l.id);
    const lDel = lids.length ? await c.from('shop_licences').delete().not('id', 'in', inFilter(lids)) : await c.from('shop_licences').delete().neq('id', '');
    if (lDel.error) throw lDel.error;

    const web = await c.from('site_content').upsert({ key: 'web', value: db.web || {}, updated_at: now });
    if (web.error) throw web.error;

    setStatus('Live on the website · ' + new Date().toLocaleTimeString());
  }

  async function pull(db, onDone) {
    const c = client();
    if (!c) return setStatus('Offline', true);
    setStatus('Pulling latest from website...');
    try {
      const [st, ct, it, li] = await Promise.all([
        c.from('shop_settings').select('*').eq('id', 'main').maybeSingle(),
        c.from('site_content').select('value').eq('key', 'web').maybeSingle(),
        c.from('shop_items').select('*').order('name'),
        c.from('shop_licences').select('*').order('title')
      ]);
      if (st.data) {
        db.shop.name = st.data.name || db.shop.name;
        db.shop.address = st.data.address || db.shop.address;
        db.shop.phone = st.data.phone || db.shop.phone;
        db.shop.upi = st.data.upi ?? db.shop.upi;
        db.shop.footer = st.data.footer ?? db.shop.footer;
      }
      if (ct.data && ct.data.value) db.web = { ...(db.web || {}), ...ct.data.value };
      if (Array.isArray(it.data) && it.data.length) {
        const prevMap = Object.fromEntries((db.items || []).map(x => [x.id, x]));
        db.items = it.data.map(r => ({
          id: r.id, name: r.name, cat: r.cat, price: r.price || 0,
          cost: (prevMap[r.id] && prevMap[r.id].cost) || 0, stock: r.stock,
          lowAt: (prevMap[r.id] && prevMap[r.id].lowAt) ?? 2, note: r.note || '',
          desc: r.description || '', photo: (prevMap[r.id] && prevMap[r.id].photo) || '',
          photoUrl: r.photo_url || '', webImage: r.photo_url || '', imageCredit: r.image_credit || ''
        }));
      }
      if (Array.isArray(li.data) && li.data.length) {
        db.licences = li.data.map(l => ({
          id: l.id, title: l.title, number: l.number || '', validTill: l.valid_till || '',
          show: !!l.show_public, scanUrl: l.scan_public_url || '', file: '', fileName: ''
        }));
      }
      setStatus('Synced from website');
      if (onDone) onDone();
    } catch (e) { setStatus('Could not pull: ' + (e.message || e), true); }
  }

  function scheduleSync(db) { lastDb = db; clearTimeout(timer); timer = setTimeout(run, 1200); }
  async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { await push(lastDb); } catch (e) { setStatus('Not published: ' + (e.message || e), true); }
    busy = false;
    if (again) { again = false; scheduleSync(lastDb); }
  }

  const OK_LICENCE = /^(CC|Public domain|PD)/i;
  async function findImages(name) {
    const q = String(name).replace(/\(.*?\)/g, '').trim();
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch='
      + encodeURIComponent(q) + '&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=extmetadata|url&iiurlwidth=600&format=json&origin=*';
    const res = await fetch(url);
    const json = await res.json();
    const pages = Object.values((json.query && json.query.pages) || {});
    return pages.map(p => {
      const ii = p.imageinfo && p.imageinfo[0]; if (!ii) return null;
      const m = ii.extmetadata || {};
      const lic = (m.LicenseShortName && m.LicenseShortName.value) || '';
      const artist = ((m.Artist && m.Artist.value) || 'Unknown').replace(/<[^>]+>/g, '').trim();
      return { thumb: ii.thumburl, page: ii.descriptionurl, lic, artist };
    }).filter(x => x && x.thumb && OK_LICENCE.test(x.lic));
  }

  async function showImagePicker(item) {
    let box = document.getElementById('ffs-images');
    if (!box) {
      box = document.createElement('div'); box.id = 'ffs-images';
      box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:55';
      document.body.appendChild(box);
    }
    box.hidden = false;
    box.innerHTML = `<div style="background:#fff;color:#23372b;border-radius:18px;padding:16px;max-width:520px;width:100%;max-height:90vh;overflow:auto;font-family:'Nunito',system-ui">
      <h3 style="margin:0 0 6px;color:#1f5e3c">Photos for ${esc(item.name)}</h3>
      <p style="font-size:13px;color:#5f7a68;margin:0 0 10px">Free-licence photos from Wikimedia Commons with credit. Nothing is used unless you approve it.</p>
      <label style="display:flex;gap:8px;align-items:flex-start;font-size:14px;margin-bottom:10px"><input id="ffs-approve" type="checkbox" style="margin-top:3px"><span>I approve using a photo I choose below and keeping its photo credit shown.</span></label>
      <div id="ffs-list" style="font-size:14px">Searching…</div>
      <button id="ffs-skip" style="margin-top:12px;width:100%;padding:10px;border-radius:10px;border:1px solid #d9eadb;background:#fff;cursor:pointer">Skip, I will upload my own photo</button>
    </div>`;
    const list = box.querySelector('#ffs-list'), approve = box.querySelector('#ffs-approve');
    const done = () => { box.hidden = true; scheduleSync(lastDb); };
    box.querySelector('#ffs-skip').onclick = () => { item.imgChecked = true; done(); };
    let found = [];
    try { found = await findImages(item.name); } catch (e) { list.textContent = 'Could not search photos right now.'; return; }
    if (!found.length) { list.textContent = 'No free-licence photo found for this name.'; return; }
    list.innerHTML = found.map((f, k) => `<div style="display:flex;gap:10px;align-items:center;border-top:1px solid #d9eadb;padding:8px 0">
      <img src="${esc(f.thumb)}" alt="" style="width:76px;height:76px;object-fit:cover;border-radius:10px">
      <div style="flex:1;min-width:0"><div style="font-size:12px;color:#5f7a68">${esc(f.lic)} · ${esc(f.artist)}</div>
      <a href="${esc(f.page)}" target="_blank" rel="noopener" style="font-size:12px;color:#2d7a4f">View source</a></div>
      <button data-k="${k}" disabled style="padding:8px 12px;border-radius:10px;border:0;background:#2d7a4f;color:#fff;font-weight:700;cursor:pointer">Use</button></div>`).join('');
    approve.onchange = () => list.querySelectorAll('button[data-k]').forEach(b => b.disabled = !approve.checked);
    list.querySelectorAll('button[data-k]').forEach(b => b.onclick = () => {
      const f = found[+b.dataset.k];
      item.webImage = f.thumb; item.photoUrl = f.thumb;
      item.imageCredit = `Photo: ${f.artist} · ${f.lic} · Wikimedia Commons`;
      item.imgChecked = true; done();
    });
  }

  function offerNewItems(db) {
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)); } catch (e) {}
    if (!Array.isArray(seen)) { localStorage.setItem(SEEN_KEY, JSON.stringify(db.items.map(i => i.id))); return; }
    const fresh = db.items.find(i => !seen.includes(i.id) && !i.photo && !i.webImage && !i.imgChecked);
    localStorage.setItem(SEEN_KEY, JSON.stringify(db.items.map(i => i.id)));
    if (fresh) showImagePicker(fresh);
  }

  window.FFSync = {
    onSave(db) { if (!configured) return; lastDb = db; scheduleSync(db); offerNewItems(db); },
    pull,
    signIn: () => showLogin()
  };

  session().then(s => {
    if (s) setStatus('Signed in · live sync ready');
    else setStatus('Tap to sign in for live sync', true);
  }).catch(() => {});
})();
