// Comic picks: public recommendations. Anyone can browse; the admin edits with a GitHub token.
// Picks live in the "picks" branch of this repo, so adding one doesn't redeploy the app.
import { icon } from './icons.js';
import { esc, uid, toast, modal, confirmDlg } from './util.js';

const OWNER = 'NinjaDrax';
const REPO = 'Tsuki-Reader';
const BRANCH = 'picks';
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const TOKEN_KEY = 'tsuki.picks.token';
const CACHE_KEY = 'tsuki.picks.cache';
const MAX_IMAGE = 100 * 1024;
const CATEGORIES = ['Manga', 'Manhwa', 'Manhua', 'Comics'];
const STATUSES = ['Ongoing', 'Completed', 'On hiatus'];
const NEW_CATEGORY = '__new__';

let view = null;
let picks = [];
let loading = false;
let error = '';
let category = '';
let query = '';

/* ------------------------------------------------------------ storage */
const read = key => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const write = (key, value) => {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch {}
};
const getToken = () => read(TOKEN_KEY);

function parseList(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data)) return [];
  return data.filter(p => p && typeof p.id === 'string' && typeof p.title === 'string' &&
    typeof p.category === 'string' && /^img\/[\w-]+\.jpg$/.test(p.img));
}

/* ------------------------------------------------------------- GitHub */
async function api(path, { method = 'GET', body, raw = false, token = getToken() } = {}) {
  const headers = {
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    Authorization: `Bearer ${token}`
  };
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(API + path, { method, headers, cache: 'no-store', body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Could not connect. Check your internet.'); }
  if (res.ok) return raw ? res.text() : res.json();
  const messages = {
    401: 'Your admin token is wrong or has expired.',
    403: 'GitHub refused this. The token needs “Contents: Read and write”.',
    404: 'Not found. Check that the token can access this repo.'
  };
  const err = new Error(messages[res.status] || `GitHub error ${res.status}. Try again.`);
  err.status = res.status;
  throw err;
}

/** The newest saved state of the picks branch. */
async function readBranch() {
  let ref;
  try { ref = await api(`/git/ref/heads/${BRANCH}`); }
  catch (e) {
    if (e.status === 404) return { commit: null, tree: null, list: [] };
    throw e;
  }
  const commit = ref.object.sha;
  const [info, text] = await Promise.all([
    api(`/git/commits/${commit}`),
    api(`/contents/picks.json?ref=${commit}`, { raw: true })
  ]);
  return { commit, tree: info.tree.sha, list: parseList(text) };
}

/** Saves the list and its image changes together, in one commit. */
async function saveBranch(message, change) {
  for (let attempt = 0; ; attempt++) {
    const base = await readBranch();
    const { list, files } = change(base.list);
    const entry = (path, extra) => ({ path, mode: '100644', type: 'blob', ...extra });
    const tree = await api('/git/trees', {
      method: 'POST',
      body: {
        ...(base.tree ? { base_tree: base.tree } : {}),
        tree: [
          entry('picks.json', { content: JSON.stringify(list, null, 2) + '\n' }),
          ...files.map(f => entry(f.path, { sha: f.sha }))
        ]
      }
    });
    const commit = await api('/git/commits', {
      method: 'POST',
      body: { message, tree: tree.sha, parents: base.commit ? [base.commit] : [] }
    });
    try {
      if (base.commit) await api(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha } });
      else await api('/git/refs', { method: 'POST', body: { ref: `refs/heads/${BRANCH}`, sha: commit.sha } });
      return list;
    } catch (e) {
      // Another device saved at the same moment: read again and retry once.
      if (attempt || (e.status !== 409 && e.status !== 422)) throw e;
    }
  }
}

async function loadPublic() {
  const res = await fetch(RAW + 'picks.json', { cache: 'no-cache' });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('Could not load picks.');
  return parseList(await res.text());
}

async function load() {
  loading = true; error = '';
  paint();
  try {
    let list = null;
    if (getToken()) {
      try { list = (await readBranch()).list; }
      catch (e) { toast(e.message, 4000); }
    }
    picks = list || await loadPublic();
    write(CACHE_KEY, JSON.stringify(picks));
  } catch {
    try { picks = parseList(read(CACHE_KEY) || '[]'); } catch { picks = []; }
    error = 'Could not load the latest picks. Check your internet.';
  }
  loading = false;
  paint();
}

/* -------------------------------------------------------------- image */
const toBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(new Error('Could not read that image.'));
  r.readAsDataURL(blob);
});

/** Shrinks any photo to a JPEG of 100 KB or less. */
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error('Could not open that image. Try a JPG, PNG or WebP.'); }
  try {
    for (let max = 1000; max >= 200; max = Math.round(max * 0.75)) {
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const quality of [0.85, 0.7, 0.55, 0.4]) {
        const blob = await new Promise(done => c.toBlob(done, 'image/jpeg', quality));
        if (blob && blob.size <= MAX_IMAGE) return blob;
      }
    }
  } finally { bmp.close?.(); }
  throw new Error('Could not shrink that image below 100 KB. Try another one.');
}

/* --------------------------------------------------------------- page */
const isPicks = () => location.hash.split('/')[1] === 'picks';
const usedCategories = () => {
  const used = [...new Set(picks.map(p => p.category))];
  return [...CATEGORIES.filter(c => used.includes(c)), ...used.filter(c => !CATEGORIES.includes(c)).sort()];
};
const allCategories = () => [...new Set([...CATEGORIES, ...usedCategories()])];

function open() {
  if (view) return;
  view = document.createElement('div');
  view.className = 'pk-view';
  view.innerHTML = `<div class="sheet">
    <div class="topbar">
      <button class="ib" data-p="back" aria-label="Back to library">${icon('back')}</button>
      <h1>Comic picks</h1>
      <button class="ib" data-p="add" aria-label="Add pick" hidden>${icon('add')}</button>
      <button class="ib" data-p="admin" aria-label="Admin">${icon('person')}</button>
    </div>
    <div class="pill">${icon('search')}<input type="search" placeholder="Search title or genre" aria-label="Search picks"></div>
    <div class="chips pk-chips"></div>
    <div class="content pk-content"></div>
  </div>`;
  const input = view.querySelector('input');
  input.value = query;
  input.oninput = () => { query = input.value; paint(); };
  view.addEventListener('click', onClick);
  document.body.appendChild(view);
  load();
}

function closeView() {
  view?.remove();
  view = null;
}

function paint() {
  if (!view) return;
  const admin = !!getToken();
  view.querySelector('[data-p=add]').hidden = !admin;
  view.querySelector('[data-p=admin]').classList.toggle('on', admin);

  const cats = usedCategories();
  if (!cats.includes(category)) category = '';
  view.querySelector('.pk-chips').innerHTML = cats.length
    ? ['', ...cats].map(c => `<button class="chip ${c === category ? 'sel' : ''}" data-cat="${esc(c)}">${esc(c || 'All')}</button>`).join('')
    : '';

  const q = query.trim().toLowerCase();
  const shown = picks.filter(p => (!category || p.category === category) &&
    (!q || `${p.title} ${p.genres || ''} ${p.category}`.toLowerCase().includes(q)));

  let html = error
    ? `<div class="pk-error" role="alert"><span>${esc(error)}</span><button data-p="retry">Try again</button></div>`
    : '';
  if (loading && !picks.length) html += '<div class="pk-loading"><div class="spin"></div></div>';
  else if (!picks.length && !error) {
    html += `<div class="empty">${icon('book')}<h2>No picks yet</h2><p>${admin ? 'Add the first comic you want to recommend.' : 'Recommendations will show up here.'}</p>
      ${admin ? `<button class="btn" data-p="add">${icon('add')} Add pick</button>` : ''}</div>`;
  } else if (picks.length && !shown.length) {
    html += '<div class="empty"><h2>Nothing found</h2><p>Try another search or category.</p></div>';
  } else {
    html += `<div class="grid">${shown.map(p => `<button class="card pk-card" data-pick="${esc(p.id)}">
      <img loading="lazy" decoding="async" src="${RAW}${p.img}" alt=""><span class="shade"></span>
      <span class="badge pk-badge">${esc(p.category)}</span><span class="t">${esc(p.title)}</span></button>`).join('')}</div>`;
  }
  view.querySelector('.pk-content').innerHTML = html;
}

function onClick(e) {
  const chip = e.target.closest('[data-cat]');
  if (chip) { category = chip.dataset.cat; paint(); return; }
  const card = e.target.closest('[data-pick]');
  if (card) { const p = picks.find(x => x.id === card.dataset.pick); if (p) details(p); return; }
  switch (e.target.closest('[data-p]')?.dataset.p) {
    case 'back': location.hash = '/library'; break;
    case 'add': editor(null); break;
    case 'admin': adminDlg(); break;
    case 'retry': load(); break;
  }
}

/* ------------------------------------------------------------ dialogs */
function details(p) {
  const link = /^https?:\/\//i.test(p.link || '') ? p.link : '';
  const search = `https://www.google.com/search?q=${encodeURIComponent(`${p.title} ${p.category} where to read officially`)}`;
  const { el, close } = modal(`
    <img class="pk-cover" src="${RAW}${p.img}" alt="${esc(p.title)} cover">
    <h2 class="pk-title">${esc(p.title)}</h2>
    <p class="pk-meta">${[p.category, p.status, p.genres].filter(Boolean).map(esc).join(' · ')}</p>
    ${p.about ? `<p class="pk-about">${esc(p.about)}</p>` : ''}
    <div class="pk-links">
      ${link ? `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${icon('book')} Open link</a>` : ''}
      <a class="btn tonal" href="${esc(search)}" target="_blank" rel="noopener noreferrer">${icon('search')} Find where to read</a>
    </div>
    ${getToken() ? `<div class="acts"><button class="btn text" data-d="delete" style="color:#C62828">Delete</button><button class="btn text" data-d="edit">Edit</button></div>` : ''}`);

  el.querySelector('[data-d=edit]')?.addEventListener('click', () => { close(); editor(p); });
  el.querySelector('[data-d=delete]')?.addEventListener('click', async () => {
    close();
    if (!await confirmDlg('Delete this pick?', `"${p.title}" will disappear for everyone.`, 'Delete', true)) return;
    toast('Deleting…', 8000);
    try {
      picks = await saveBranch(`Delete pick: ${p.title}`, list => {
        const old = list.find(x => x.id === p.id);
        return { list: list.filter(x => x.id !== p.id), files: old ? [{ path: old.img, sha: null }] : [] };
      });
      write(CACHE_KEY, JSON.stringify(picks));
      paint();
      toast('Pick deleted');
    } catch (err) { toast(err.message, 4500); }
  });
}

function editor(p) {
  const cats = allCategories();
  const options = (list, current) => list.map(v => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const { el, close } = modal(`<h2>${p ? 'Edit pick' : 'Add pick'}</h2>
    <label class="pk-file"><span class="pk-prev">${p ? `<img src="${RAW}${p.img}" alt="">` : icon('image')}</span>
      <span class="l"><b>${p ? 'Change cover image' : 'Choose cover image'}</b><small data-size>Shrunk to under 100 KB automatically</small></span>
      <input type="file" accept="image/*"></label>
    <label class="field"><span>Title</span><input data-f="title" maxlength="150" value="${esc(p?.title)}"></label>
    <div class="two">
      <label class="field"><span>Category</span><select data-f="category">${options(cats, p?.category)}<option value="${NEW_CATEGORY}">+ New category</option></select></label>
      <label class="field"><span>Status</span><select data-f="status"><option value="">Not set</option>${options(STATUSES, p?.status)}</select></label>
    </div>
    <label class="field" data-newcat hidden><span>New category name</span><input data-f="newcat" maxlength="40" placeholder="e.g. Webtoon"></label>
    <label class="field"><span>Genres</span><input data-f="genres" maxlength="150" value="${esc(p?.genres)}" placeholder="Action, fantasy"></label>
    <label class="field"><span>Details</span><textarea data-f="about" maxlength="2000" placeholder="What it's about and why you like it">${esc(p?.about)}</textarea></label>
    <label class="field"><span>Where to read (optional)</span><input data-f="link" type="url" inputmode="url" maxlength="1000" value="${esc(p?.link)}" placeholder="https://"></label>
    <p class="pk-formerror" role="alert" hidden></p>
    <div class="acts"><button class="btn text" data-cancel>Cancel</button><button class="btn" style="margin:0" data-save>Save</button></div>`);

  const field = k => el.querySelector(`[data-f=${k}]`);
  const value = k => field(k).value.trim();
  const save = el.querySelector('[data-save]');
  const errorBox = el.querySelector('.pk-formerror');
  const fail = msg => { errorBox.textContent = msg; errorBox.hidden = !msg; if (msg) errorBox.scrollIntoView({ block: 'nearest' }); };
  let image = null;

  field('category').onchange = () => { el.querySelector('[data-newcat]').hidden = field('category').value !== NEW_CATEGORY; };
  el.querySelector('input[type=file]').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    fail('');
    save.disabled = true;
    try {
      image = await shrink(file);
      const url = URL.createObjectURL(image);
      const img = new Image();
      img.alt = '';
      img.onload = () => URL.revokeObjectURL(url);
      img.src = url;
      el.querySelector('.pk-prev').replaceChildren(img);
      el.querySelector('[data-size]').textContent = `Ready: ${Math.ceil(image.size / 1024)} KB`;
    } catch (err) { fail(err.message); }
    save.disabled = false;
  };
  el.querySelector('[data-cancel]').onclick = () => close();

  save.onclick = async () => {
    let cat = value('category');
    if (cat === NEW_CATEGORY) {
      const typed = value('newcat');
      cat = cats.find(c => c.toLowerCase() === typed.toLowerCase()) || typed;
    }
    const link = value('link');
    if (!p && !image) return fail('Choose a cover image.');
    if (!value('title')) return fail('Enter a title.');
    if (!cat) return fail('Enter a name for the new category.');
    if (link && !/^https?:\/\/\S+$/i.test(link)) return fail('The link must start with https://');

    fail('');
    save.disabled = true;
    save.textContent = 'Saving…';
    const id = p?.id || uid();
    const data = { title: value('title'), category: cat, status: value('status'), genres: value('genres'), about: value('about'), link };
    try {
      let img = null;
      if (image) {
        const blob = await api('/git/blobs', { method: 'POST', body: { content: await toBase64(image), encoding: 'base64' } });
        img = { path: `img/${id}-${Date.now().toString(36)}.jpg`, sha: blob.sha };
      }
      picks = await saveBranch(`${p ? 'Edit' : 'Add'} pick: ${data.title}`, list => {
        if (!p) return { list: [{ id, ...data, img: img.path, added: Date.now() }, ...list], files: [img] };
        const old = list.find(x => x.id === id);
        if (!old) throw new Error('That pick was already deleted.');
        return {
          list: list.map(x => x.id === id ? { ...x, ...data, img: img ? img.path : x.img } : x),
          files: img ? [img, { path: old.img, sha: null }] : []
        };
      });
      write(CACHE_KEY, JSON.stringify(picks));
      close();
      paint();
      toast(p ? 'Pick updated' : 'Pick added');
    } catch (err) {
      fail(err.message);
      save.disabled = false;
      save.textContent = 'Save';
    }
  };
}

async function adminDlg() {
  if (getToken()) {
    if (await confirmDlg('Sign out as admin?', 'Your token will be removed from this device. Your picks stay online.', 'Sign out')) {
      write(TOKEN_KEY, '');
      paint();
      toast('Signed out');
    }
    return;
  }
  const { el, close } = modal(`<h2>Admin sign in</h2>
    <p style="color:var(--on2);margin:0 0 14px">Only the owner can add picks. Paste your GitHub token.</p>
    <label class="field"><span>GitHub token</span><input type="password" autocomplete="off" placeholder="github_pat_…"></label>
    <p class="pk-formerror" role="alert" hidden></p>
    <div class="acts"><button class="btn text" data-cancel>Cancel</button><button class="btn" style="margin:0" data-ok>Sign in</button></div>`, { center: true });
  const input = el.querySelector('input'), ok = el.querySelector('[data-ok]'), box = el.querySelector('.pk-formerror');
  const fail = msg => { box.textContent = msg; box.hidden = !msg; };
  setTimeout(() => input.focus(), 50);
  el.querySelector('[data-cancel]').onclick = () => close();
  ok.onclick = async () => {
    const token = input.value.trim();
    if (!token) return fail('Paste your token first.');
    if (!/^[\w-]+$/.test(token)) return fail('That doesn’t look like a GitHub token.');
    fail('');
    ok.disabled = true;
    try {
      const repo = await api('', { token });
      if (!repo.permissions?.push) throw new Error('This account can’t edit the repo.');
      write(TOKEN_KEY, token);
      if (!getToken()) throw new Error('This browser is blocking storage, so you can’t stay signed in.');
      close();
      toast('Signed in as admin');
      load();
    } catch (err) { fail(err.message); ok.disabled = false; }
  };
  input.onkeydown = e => { if (e.key === 'Enter') ok.click(); };
}

/* ------------------------------------------------------ menu + routing */
function addMenuLink() {
  const nav = document.querySelector('.drawer');
  if (!nav || nav.querySelector('[data-picks]')) return;
  const a = document.createElement('a');
  a.href = '#/picks';
  a.dataset.picks = '';
  a.innerHTML = `${icon('star')}Comic picks`;
  a.addEventListener('click', () => nav.parentElement.remove());
  const after = nav.querySelector('a[href="#/collections"]');
  if (after) after.after(a); else nav.appendChild(a);
}
new MutationObserver(addMenuLink).observe(document.body, { childList: true });

const sync = () => { if (isPicks()) open(); else closeView(); };
addEventListener('hashchange', sync);
sync();
