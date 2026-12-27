// Settings: "Update app" + always-visible "Install app". Also the "New version ready" message.
import { icon } from './icons.js';
import { toast, modal } from './util.js';

const app = document.getElementById('app');
const sw = navigator.serviceWorker;
let updating = false;
let installEvent = null;
let justInstalled = false;

/* ------------------------------------------------------------- update */
async function currentVersion() {
  try {
    const list = (await caches.keys()).filter(k => k.startsWith('tsuki-v')).map(k => k.replace('tsuki-v', ''));
    list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return list.pop() || '';
  } catch { return ''; }
}
async function showVersion() {
  const v = await currentVersion();
  const sub = document.getElementById('updatesub');
  if (v && sub && !updating) sub.textContent = `Version ${v}. Tap to get the latest. Your library stays.`;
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

/* ------------------------------------------------------------ install */
const isInstalledApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function installText() {
  if (isInstalledApp()) return 'You are using the installed app';
  if (justInstalled) return 'Installed. Open Tsuki from your apps.';
  if (installEvent) return 'Tap to install Tsuki on this device';
  return 'Tap to see how to install';
}
function paintInstall() {
  const row = document.getElementById('installopt');
  if (!row) return;
  row.style.display = '';
  const sub = row.querySelector('small');
  if (sub) sub.textContent = installText();
}
function installHelp() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const steps = ios
    ? ['Open this site in Safari', 'Tap the Share button', 'Tap “Add to Home Screen”']
    : /Android/.test(ua)
      ? ['Open this site in Chrome', 'Tap the ⋮ menu at the top right', 'Tap “Add to Home screen”, then “Install”']
      : ['Open this site in Chrome', 'Click the ⋮ menu at the top right', 'Click “Cast, save and share”', 'Click “Install page as app”'];
  const { el, close } = modal(`<h2>Install Tsuki</h2>
    <ol style="margin:0;padding-left:22px;line-height:1.9">${steps.map(s => `<li>${s}</li>`).join('')}</ol>
    <p style="color:var(--on2);margin:14px 0 0">If the menu says “Open in Tsuki”, the app is already installed.</p>
    <div class="acts"><button class="btn" style="margin:0">OK</button></div>`, { center: true });
  el.querySelector('button').onclick = () => close();
}
async function installNow(e) {
  e.stopPropagation();
  if (isInstalledApp()) { toast('Tsuki is already installed'); return; }
  if (!installEvent) { installHelp(); return; }
  const ev = installEvent;
  installEvent = null; // Chrome allows each prompt to be used only once
  try { await ev.prompt(); await ev.userChoice; }
  catch { installHelp(); }
  paintInstall();
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; paintInstall(); });
addEventListener('appinstalled', () => { installEvent = null; justInstalled = true; paintInstall(); toast('App installed!'); });

/* ------------------------------------------- rows on the Settings page */
function setupSettings() {
  const install = document.getElementById('installopt');
  if (!install || document.getElementById('updateopt')) return;
  const title = document.createElement('h4');
  title.textContent = 'Update';
  const row = document.createElement('div');
  row.className = 'opt';
  row.id = 'updateopt';
  row.innerHTML = `<div class="l">Update app<small id="updatesub">Download the latest version. Your library stays.</small></div>${icon('download')}`;
  row.addEventListener('click', updateNow);
  (install.previousElementSibling || install).before(title, row);
  install.addEventListener('click', installNow);
  paintInstall();
  showVersion();
}
new MutationObserver(setupSettings).observe(app, { childList: true });
setupSettings();

/* --------------------------------------------------- new version ready */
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
    showVersion();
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
// END OF FILE
