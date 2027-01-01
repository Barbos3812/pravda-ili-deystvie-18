'use strict';

/* Тест реальных касаний на мобильном вьюпорте.
   Проверяет, что по каждой кнопке можно попасть пальцем и что нажатие
   действительно переключает экран.
   Запуск: node scripts/tap-test.js (нужен Chrome/Edge и сервер на :5173). */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 9336;
const BASE = process.env.TOD_BASE || 'http://localhost:5173';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tod-tap-'));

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

const chrome = spawn(chromePath, [
  '--headless=new',
  '--remote-debugging-port=' + PORT,
  '--remote-allow-origins=*',
  '--user-data-dir=' + profile,
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
  '--window-size=390,844',
  'about:blank'
], { stdio: 'ignore' });

const problems = [];
const logs = [];

function check(name, condition, details) {
  if (condition) {
    console.log('OK — ' + name);
  } else {
    problems.push(name + (details ? ' (' + details + ')' : ''));
    console.error('FAIL — ' + name + (details ? ' — ' + details : ''));
  }
}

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
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      logs.push(message.params.args.map((arg) => arg.value || arg.description || '').join(' '));
    }
    if (message.method === 'Runtime.exceptionThrown') {
      logs.push('Исключение: ' + (message.params.exceptionDetails.text || ''));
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
      const details = result.exceptionDetails;
      const text = (details.exception && (details.exception.description || details.exception.value)) || details.text || 'JS error';
      throw new Error(text);
    }
    return result.result ? result.result.value : undefined;
  }

  async function setViewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: width,
      screenHeight: height,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
  }

  async function navigate(url) {
    const loaded = waitEvent('Page.loadEventFired', 20000);
    await send('Page.navigate', { url });
    await loaded;
    await evaluate('document.fonts ? document.fonts.ready.then(function(){return true;}) : true');
    await sleep(220);
  }

  /* Реальное касание по центру элемента. */
  async function tap(selector) {
    const found = await evaluate(`(function () {
      var el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      var previous = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = 'auto';
      el.scrollIntoView({ block: 'center', inline: 'center' });
      document.documentElement.style.scrollBehavior = previous;
      return true;
    })()`);

    if (!found) {
      check('Тап ' + selector + ': элемент найден', false, 'нет элемента');
      return false;
    }

    await sleep(280);

    const point = await evaluate(`(function () {
      var el = document.querySelector(${JSON.stringify(selector)});
      var rect = el.getBoundingClientRect();
      var x = rect.left + rect.width / 2;
      var y = rect.top + rect.height / 2;
      var node = document.elementFromPoint(x, y);
      return {
        x: x,
        y: y,
        w: rect.width,
        h: rect.height,
        hit: !node ? 'null' : (node === el || el.contains(node) ? 'ok' : 'перекрыт ' + (node.id ? '#' + node.id : node.tagName + '.' + node.className))
      };
    })()`);

    check('Тап ' + selector + ': элемент не перекрыт', point.hit === 'ok', String(point.hit));

    await send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: point.x, y: point.y, radiusX: 12, radiusY: 12, force: 1, id: 1 }]
    });
    await sleep(70);
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(380);
    return true;
  }

  /* Все кнопки активного экрана, попадающие в текущий вьюпорт. */
  async function hitReport() {
    return evaluate(`(function () {
      var gate = document.querySelector('#age-gate');
      var root = gate && !gate.hidden ? gate : document.querySelector('.screen:not([hidden])');
      if (!root) return ['нет активного экрана'];
      var nodes = Array.from(root.querySelectorAll('button, a[href], input, label'));
      var out = [];
      nodes.forEach(function (node) {
        var rect = node.getBoundingClientRect();
        var style = getComputedStyle(node);
        if (rect.width < 4 || rect.height < 4) return;
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return;
        if (node.closest('[hidden]')) return;
        var x = rect.left + rect.width / 2;
        var y = rect.top + rect.height / 2;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return;
        var hit = document.elementFromPoint(x, y);
        if (!hit || !(hit === node || node.contains(hit))) {
          var name = (node.id ? '#' + node.id : node.tagName.toLowerCase()) + ' «' + (node.textContent || '').trim().slice(0, 20) + '»';
          out.push(name + ' — перекрыт ' + (hit ? (hit.id ? '#' + hit.id : hit.tagName + '.' + hit.className) : 'null'));
        }
      });
      return out;
    })()`);
  }

  async function checkHits(screenName) {
    const blocked = await hitReport();
    check(screenName + ': все кнопки доступны для тапа', blocked.length === 0, blocked.join(' | '));
  }

  await send('Page.enable');
  await send('Runtime.enable');

  /* ---------- 390 × 844, стартовый экран ---------- */
  await setViewport(390, 844);
  await navigate(BASE);
  await evaluate("localStorage.clear(); true");
  await navigate(BASE);

  await checkHits('Стартовый экран');
  await tap('#age-classic');
  await sleep(420);
  check('Тап по «Обычная» открывает игру', await evaluate("document.body.dataset.mode === 'classic' && document.querySelector('#app').hidden === false"));

  /* ---------- Главная ---------- */
  await checkHits('Главная');
  await tap('.hero-actions [data-go="setup"]');
  await sleep(450);
  check('Тап по «Настроить игру» открывает настройку', await evaluate("document.querySelector('#screen-setup').hidden === false"));

  /* ---------- Настройка ---------- */
  await checkHits('Настройка');
  const playersBefore = await evaluate("document.querySelectorAll('#player-names .player-input').length");
  await tap('#players-plus');
  check('Тап по «+» добавляет игрока', await evaluate("document.querySelectorAll('#player-names .player-input').length === " + (playersBefore + 1)), 'было ' + playersBefore);
  await tap('#players-minus');
  check('Тап по «−» убирает игрока', await evaluate("document.querySelectorAll('#player-names .player-input').length === " + playersBefore));
  await tap('#level-options .level-choice:nth-child(3)');
  check('Тап по уровню выбирает его', await evaluate("document.querySelector('input[name=\"level\"][value=\"3\"]').checked === true"));
  check('Тап по уровню не переключает версию', await evaluate("document.body.dataset.mode === 'classic'"));
  await tap('label[for="consent"]');
  check('Тап по галочке согласия включает её', await evaluate("document.querySelector('#consent').checked === true"));
  await tap('#start-game');
  await sleep(500);
  check('Тап по «Начать игру» запускает игру', await evaluate("document.querySelector('#screen-game').hidden === false"));

  /* ---------- Выбор карточки ---------- */
  await checkHits('Выбор карточки');
  await tap('#choice-truth');
  await sleep(420);
  check('Тап по «Правда» открывает карточку', await evaluate("document.querySelector('#card-stage').hidden === false && document.querySelector('#card-type').dataset.type === 'truth'"));

  /* ---------- Карточка ---------- */
  await checkHits('Карточка');
  await tap('#btn-swap');
  await sleep(420);
  check('Тап по «Другая карточка» меняет карточку и сохраняет тип', await evaluate("document.querySelector('#card-stage').hidden === false && document.querySelector('#card-type').dataset.type === 'truth'"));

  await tap('#btn-done');
  await sleep(500);
  check('Тап по «Выполнено» возвращает выбор', await evaluate("document.querySelector('#choice-stage').hidden === false"));
  check('Правда остаётся доступной следующему игроку', await evaluate("document.querySelector('#choice-truth').disabled === false"));
  check('Действие доступно следующему игроку', await evaluate("document.querySelector('#choice-dare').disabled === false"));

  /* Кто уже получил «Действие» — тому в следующий ход оно закрыто. */
  const dareByPlayer = {};
  const dareOwner = await evaluate("document.querySelector('#player-name').textContent.trim()");
  await tap('#choice-dare');
  await sleep(420);
  check('Тап по «Действие» открывает задание', await evaluate("document.querySelector('#card-stage').hidden === false && document.querySelector('#card-type').dataset.type === 'dare'"));
  dareByPlayer[dareOwner] = true;

  /* ---------- Безопасность во время игры ---------- */
  await tap('#game-safety');
  await sleep(320);
  check('Тап по щиту открывает окно безопасности', await evaluate("document.querySelector('#safety-dialog').open === true"));
  await tap('#safety-continue');
  await sleep(280);
  check('Тап по «Продолжить» закрывает окно', await evaluate("document.querySelector('#safety-dialog').open === false"));

  /* ---------- Персональный лимит «Действия» ---------- */
  let ruleTappedSeen = false;
  let ruleOnlyOwner = true;

  await tap('#btn-done');
  await sleep(460);

  for (let round = 0; round < 12; round += 1) {
    const state = await evaluate(`(function () {
      return {
        choosing: document.querySelector('#choice-stage').hidden === false,
        player: document.querySelector('#player-name').textContent.trim(),
        truthDisabled: document.querySelector('#choice-truth').disabled,
        dareDisabled: document.querySelector('#choice-dare').disabled,
        note: document.querySelector('#choice-note').hidden ? '' : document.querySelector('#choice-note').textContent.trim()
      };
    })()`);
    if (!state.choosing) break;

    const expectedBlock = dareByPlayer[state.player] === true;
    check('Раунд ' + (round + 1) + ': «Действие» ' + (expectedBlock ? 'закрыто' : 'открыто') + ' у ' + state.player, state.dareDisabled === expectedBlock, 'disabled=' + state.dareDisabled);
    if (state.truthDisabled) ruleOnlyOwner = false;
    if (expectedBlock) {
      ruleTappedSeen = true;
      if (state.note.indexOf('Два действия подряд') === -1 || state.note.indexOf(state.player) === -1) ruleOnlyOwner = false;
      break;
    }

    await tap('#choice-dare');
    await sleep(340);
    const type = await evaluate("document.querySelector('#card-type').dataset.type");
    if (type === 'dare') dareByPlayer[state.player] = true;
    await tap('#btn-done');
    await sleep(420);
  }

  check('Лимит «Действия» срабатывает тапом через круг игроков', ruleTappedSeen === true);
  check('Лимит «Действия» закрывает только виновника', ruleOnlyOwner === true);

  await tap('#choice-truth');
  await sleep(420);
  check('Вместо закрытого действия открывается правда', await evaluate("document.querySelector('#card-stage').hidden === false && document.querySelector('#card-type').dataset.type === 'truth'"));

  /* ---------- Стоп и итог ---------- */
  await tap('#game-stop');
  await sleep(500);
  check('Тап по «Стоп» открывает итог', await evaluate("document.querySelector('#screen-summary').hidden === false"));
  await checkHits('Итог');
  await tap('#play-again');
  await sleep(450);
  check('Тап по «Сыграть ещё» открывает настройку', await evaluate("document.querySelector('#screen-setup').hidden === false"));

  /* ---------- 320 × 640 ---------- */
  await setViewport(320, 640);
  await sleep(320);
  await checkHits('Настройка 320px');
  /* После «Сыграть ещё» галочка согласия сбрасывается — ставим её снова тапом. */
  await tap('label[for="consent"]');
  check('На 320px галочка согласия ставится тапом', await evaluate("document.querySelector('#consent').checked === true"));
  await tap('#start-game');
  await sleep(520);
  check('На 320px «Начать игру» запускает игру', await evaluate("document.querySelector('#screen-game').hidden === false"));
  await checkHits('Выбор карточки 320px');
  const skipper = await evaluate("document.querySelector('#player-name').textContent.trim()");
  await tap('#choice-dare');
  await sleep(420);
  await checkHits('Карточка 320px');
  await tap('#btn-skip');
  await sleep(500);
  check('Тап по «Пропустить» на 320px возвращает выбор', await evaluate("document.querySelector('#choice-stage').hidden === false"));

  /* Пропуск без штрафа: игрок снова может взять «Действие». */
  let backToSkipper = false;
  for (let i = 0; i < 6; i += 1) {
    const name = await evaluate("document.querySelector('#player-name').textContent.trim()");
    if (name === skipper) {
      backToSkipper = true;
      break;
    }
    await tap('#choice-truth');
    await sleep(340);
    await tap('#btn-done');
    await sleep(400);
  }
  check('После пропуска игрок снова может выбрать «Действие»', backToSkipper === true && (await evaluate("document.querySelector('#choice-dare').disabled === false")));

  /* ---------- Консоль ---------- */
  check('Нет ошибок в консоли', logs.length === 0, logs.join(' | '));

  if (problems.length) {
    console.error('\nПроблемы (' + problems.length + '):');
    problems.forEach((problem) => console.error(' - ' + problem));
    process.exitCode = 1;
  } else {
    console.log('\nВсе проверки тапов пройдены.');
  }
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
    } catch (error) { /* ignore */ }
    process.exit(process.exitCode || 0);
  });
