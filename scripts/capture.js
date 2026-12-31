'use strict';

/* Снимает экраны игры в headless Chrome через CDP.
   Запуск: node scripts/capture.js (нужен Chrome или Edge и локальный сервер на :5173). */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 9333;
const BASE = 'http://localhost:5173';
const OUT = path.join(__dirname, '..', 'screenshots');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tod-shots-'));
const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'tod-downloads-'));

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);

const chromePath = chromeCandidates.find((candidate) => fs.existsSync(candidate));
if (!chromePath) {
  console.error('Chrome/Edge не найден. Укажите CHROME_PATH.');
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new',
  '--remote-debugging-port=' + PORT,
  '--remote-allow-origins=*',
  '--user-data-dir=' + profile,
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--force-device-scale-factor=1',
  '--window-size=1440,900',
  'about:blank'
], { stdio: 'ignore' });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForJson(url, timeout) {
  const started = Date.now();
  while (Date.now() - started < (timeout || 15000)) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch (error) { /* ещё стартует */ }
    await sleep(150);
  }
  throw new Error('Не дождались ' + url);
}

async function main() {
  await waitForJson('http://127.0.0.1:' + PORT + '/json/version');
  const target = await fetch(
    'http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent('about:blank'),
    { method: 'PUT' }
  ).then((response) => response.json());

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const eventWaiters = new Map();

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
      return;
    }
    const listeners = eventWaiters.get(message.method);
    if (listeners) {
      listeners.forEach((listener) => listener(message.params));
      eventWaiters.delete(message.method);
    }
  });

  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  function waitEvent(method, timeout) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Таймаут события ' + method)), timeout || 15000);
      const list = eventWaiters.get(method) || [];
      list.push((params) => {
        clearTimeout(timer);
        resolve(params);
      });
      eventWaiters.set(method, list);
    });
  }

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || 'JS error');
    }
    return result.result ? result.result.value : undefined;
  }

  async function setViewport(width, height, mobile) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
      screenWidth: width,
      screenHeight: height,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
  }

  async function navigate(url) {
    const loaded = waitEvent('Page.loadEventFired', 20000);
    await send('Page.navigate', { url });
    await loaded;
    await evaluate('document.fonts ? document.fonts.ready.then(function(){return true;}) : true');
    await sleep(180);
  }

  async function capture(name, fullPage) {
    await evaluate('window.scrollTo(0, 0); true');
    await sleep(160);
    const params = {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: Boolean(fullPage)
    };
    if (fullPage) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize;
      params.clip = {
        x: 0,
        y: 0,
        width: Math.ceil(size.width),
        height: Math.ceil(size.height),
        scale: 1
      };
    }
    const shot = await send('Page.captureScreenshot', params);
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log('screenshot:', path.relative(process.cwd(), file));
  }

  async function choose(type) {
    await evaluate("var button = document.querySelector('#choice-" + type + "'); if (button && !button.disabled) button.click(); true");
    await sleep(260);
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
    eventsEnabled: true
  });

  /* ---------- Desktop ---------- */
  await setViewport(1440, 900, false);
  await navigate(BASE);

  await capture('desktop-age-gate', false);

  await evaluate("document.querySelector('#age-yes').click(); true");
  await sleep(220);
  await capture('desktop-age-confirm', false);

  await evaluate("document.querySelector('#age-confirm-yes').click(); true");
  await sleep(400);

  await navigate(BASE);
  await capture('desktop-home', true);

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(250);

  await evaluate(`
    const names = ['Аня', 'Марк', 'Лера', 'Дима'];
    document.querySelectorAll('.player-input').forEach(function (input, index) {
      input.value = names[index] || '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const level = document.querySelector('input[name="level"][value="2"]');
    level.checked = true;
    level.dispatchEvent(new Event('change', { bubbles: true }));
    const consent = document.querySelector('#consent');
    consent.checked = true;
    true;
  `);
  await sleep(200);
  await capture('desktop-setup', true);

  await evaluate("document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  await capture('desktop-game-choice', false);

  await choose('dare');

  for (let i = 0; i < 8; i += 1) {
    const current = await evaluate("({type: document.querySelector('#card-type').textContent, text: document.querySelector('#card-text').textContent})");
    if (current.type === 'Действие' && current.text.length < 72) break;
    await evaluate("document.querySelector('#btn-swap').click(); true");
    await sleep(180);
  }

  await capture('desktop-game', false);

  for (const action of ['done', 'skip', 'swap', 'done', 'done']) {
    await choose('dare');
    if (action === 'done') await evaluate("document.querySelector('#btn-done').click(); true");
    else if (action === 'skip') await evaluate("document.querySelector('#btn-skip').click(); true");
    else await evaluate("document.querySelector('#btn-swap').click(); true");
    await sleep(180);
  }
  await evaluate("document.querySelector('#game-stop').click(); true");
  await sleep(400);
  await capture('desktop-summary', true);

  await evaluate(`
    window.__dl = null;
    (function () {
      var original = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        var link = this;
        if (!link.download) return original.call(link);
        fetch(link.href)
          .then(function (response) { return response.blob(); })
          .then(function (blob) {
            var reader = new FileReader();
            reader.onload = function () {
              window.__dl = {
                name: link.download,
                data: String(reader.result).split(',')[1]
              };
            };
            reader.readAsDataURL(blob);
          });
      };
    })();
    true;
  `);
  await evaluate("document.querySelector('#download-card').click(); true");

  let downloaded = null;
  for (let i = 0; i < 30; i += 1) {
    downloaded = await evaluate('window.__dl');
    if (downloaded && downloaded.data) break;
    await sleep(200);
  }
  if (downloaded && downloaded.data) {
    fs.writeFileSync(path.join(OUT, 'share-card.png'), Buffer.from(downloaded.data, 'base64'));
    console.log('screenshot: screenshots/share-card.png (' + downloaded.name + ')');
  } else {
    console.warn('PNG-итог не сформировался, пропускаю share-card.png');
  }
  await sleep(1600);

  await evaluate("document.querySelector('.site-nav [data-go=\"safety\"]').click(); true");
  await sleep(300);
  await capture('desktop-safety', true);

  /* ---------- Обычная версия (desktop) ---------- */
  await evaluate("document.querySelector('#mode-toggle').click(); true");
  await sleep(2800);
  await evaluate("document.querySelector('.site-nav [data-go=\"home\"]').click(); true");
  await sleep(300);
  await capture('desktop-classic-home', true);

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(300);
  await capture('desktop-classic-setup', true);

  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  await choose('truth');
  await capture('desktop-classic-game', false);

  for (const action of ['done', 'skip', 'done']) {
    await choose('dare');
    if (action === 'done') await evaluate("document.querySelector('#btn-done').click(); true");
    else await evaluate("document.querySelector('#btn-skip').click(); true");
    await sleep(180);
  }
  await evaluate("document.querySelector('#game-stop').click(); true");
  await sleep(420);
  await capture('desktop-classic-summary', true);

  await evaluate('window.__dl = null; true');
  await evaluate("document.querySelector('#download-card').click(); true");
  let classicDownload = null;
  for (let i = 0; i < 30; i += 1) {
    classicDownload = await evaluate('window.__dl');
    if (classicDownload && classicDownload.data) break;
    await sleep(200);
  }
  if (classicDownload && classicDownload.data) {
    fs.writeFileSync(path.join(OUT, 'share-card-classic.png'), Buffer.from(classicDownload.data, 'base64'));
    console.log('screenshot: screenshots/share-card-classic.png (' + classicDownload.name + ')');
  } else {
    console.warn('Классический PNG-итог не сформировался, пропускаю share-card-classic.png');
  }

  /* ---------- Mobile (18+) ---------- */
  await evaluate(`
    var saved = JSON.parse(localStorage.getItem('tod.settings.v1') || '{}');
    saved.mode = 'adult';
    localStorage.setItem('tod.settings.v1', JSON.stringify(saved));
    localStorage.setItem('tod.age', 'adult');
    location.reload();
    true;
  `);
  await sleep(500);
  await setViewport(390, 844, true);
  await navigate(BASE);
  await capture('mobile-home', true);

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(250);
  await evaluate("document.querySelector('#consent').checked = true; true");
  await sleep(150);
  await capture('mobile-setup', true);

  await evaluate("document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  await capture('mobile-game-choice', false);
  await choose('dare');
  await capture('mobile-game', false);

  for (const action of ['done', 'skip', 'done']) {
    await choose('dare');
    if (action === 'done') await evaluate("document.querySelector('#btn-done').click(); true");
    else await evaluate("document.querySelector('#btn-skip').click(); true");
    await sleep(180);
  }
  await evaluate("document.querySelector('#game-stop').click(); true");
  await sleep(400);
  await capture('mobile-summary', true);

  await evaluate("document.querySelector('.site-nav [data-go=\"safety\"]').click(); true");
  await sleep(300);
  await capture('mobile-safety', true);

  await evaluate("localStorage.removeItem('tod.age'); location.reload(); true");
  await sleep(450);
  await capture('mobile-age-gate', false);

  await evaluate("document.querySelector('#age-yes').click(); true");
  await sleep(220);
  await capture('mobile-age-confirm', false);

  await evaluate("document.querySelector('#age-confirm-classic').click(); true");
  await sleep(500);
  await capture('mobile-classic-home', true);

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(300);
  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  await choose('truth');
  await capture('mobile-classic-game', false);

  /* ---------- Narrow 320px (18+) ---------- */
  await setViewport(320, 640, true);
  await evaluate(`
    var saved = JSON.parse(localStorage.getItem('tod.settings.v1') || '{}');
    saved.mode = 'adult';
    localStorage.setItem('tod.settings.v1', JSON.stringify(saved));
    localStorage.setItem('tod.age', 'adult');
    location.reload();
    true;
  `);
  await sleep(500);
  const overflowHome = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  await capture('mobile-320-home', true);

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(250);
  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  const overflowChoice = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  await choose('dare');
  const overflowGame = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  await capture('mobile-320-game', false);
  console.log('Горизонтальный overflow на 320px (должно быть 0):', overflowHome, overflowChoice, overflowGame);

  /* ---------- Narrow 320px (обычная) ---------- */
  await evaluate("document.querySelector('#mode-toggle').click(); true");
  await sleep(2800);
  await evaluate("document.querySelector('.site-nav [data-go=\"home\"]').click(); true");
  await sleep(300);
  const overflowClassic = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  await capture('mobile-320-classic-home', true);
  console.log('Горизонтальный overflow обычной версии на 320px (должно быть 0):', overflowClassic);

  console.log('Готово. Скриншоты в папке screenshots/.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sleep(200);
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true });
      fs.rmSync(downloads, { recursive: true, force: true });
    } catch (error) { /* ignore */ }
    process.exit(process.exitCode || 0);
  });
