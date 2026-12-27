// "Update app" button in Settings + "New version ready" message.
import { icon } from './icons.js';
import { toast } from './util.js';

const app = document.getElementById('app');
const sw = navigator.serviceWorker;
let updating = false;

async function currentVersion() {
  try {
    const key = (await caches.keys()).filter(k => k.startsWith('tsuki-v')).pop();
    return key ? key.replace('tsuki-v', '') : '';
  } catch { return ''; }
}

async function updateNow() {
  if (updating) return;
  if (!navigator.onLine) { toast('You are offline. Connect to the internet first.'); return; }
  updating = true;
  const sub = document.getElementById('updatesub');
  if (sub) sub.textContent = 'Downloading the latest version…';
  try {
    const reg = await sw?.getRegistration();
    if (reg) {
      await reg.update();
      const worker = reg.installing || reg.waiting;
      if (worker && worker.state !== 'activated') {
        await Promise.race([
          new Promise(done => worker.addEventListener('statechange', () => {
            if (worker.state === 'activated' || worker.state === 'redundant') done();
          })),
          new Promise(done => setTimeout(done, 30000))
        ]);
      }
    }
    try { sessionStorage.setItem('tsuki.updated', '1'); } catch {}
    location.reload();
  } catch (e) {
    console.error(e);
    updating = false;
    if (sub) sub.textContent = 'Update failed. Tap to try again.';
    toast('Could not update. Check your internet and try again.', 4000);
  }
}

/* Adds the button whenever the Settings page is shown */
function addButton() {
  const install = document.getElementById('installopt');
  if (!install || document.getElementById('updateopt')) return;
  const title = document.createElement('h4');
  title.textContent = 'Update';
  const row = document.createElement('div');
  row.className = 'opt';
  row.id = 'updateopt';
  row.innerHTML = `<div class="l">Update app<small id="updatesub">Download the latest version. Your library stays.</small></div>${icon('download')}`;
  row.addEventListener('click', updateNow);
  const before = install.previousElementSibling || install;
  before.before(title, row);
  currentVersion().then(v => {
    const sub = document.getElementById('updatesub');
    if (v && sub && !updating) sub.textContent = `Version ${v}. Tap to get the latest. Your library stays.`;
  });
}
new MutationObserver(addButton).observe(app, { childList: true });
addButton();

/* Message shown when a new version was downloaded in the background */
function showReady() {
  if (document.getElementById('updatebar')) return;
  const bar = document.createElement('div');
  bar.id = 'updatebar';
  bar.style.cssText = 'position:fixed;left:50%;top:max(env(safe-area-inset-top),12px);transform:translateX(-50%);z-index:110;display:flex;align-items:center;gap:6px;background:#323236;color:#fff;border-radius:24px;padding:6px 8px 6px 18px;font-size:14.5px;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,.35)';
  bar.innerHTML = '<span>New version ready</span><button data-u="yes" style="padding:8px 12px;font-weight:600;color:#9ecbff">Update</button><button data-u="no" style="padding:8px 10px;opacity:.75">Later</button>';
  bar.addEventListener('click', e => {
    const u = e.target.dataset.u;
    if (u === 'yes') location.reload();
    if (u === 'no') bar.remove();
  });
  document.body.appendChild(bar);
}

if (sw) {
  let hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadController && !updating) showReady();
    hadController = true;
  });
  // check again each time the app is brought back to the screen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      sw.getRegistration().then(r => r?.update()).catch(() => {});
    }
  });
}

try {
  if (sessionStorage.getItem('tsuki.updated')) {
    sessionStorage.removeItem('tsuki.updated');
    toast('You have the latest version');
  }
} catch {}
