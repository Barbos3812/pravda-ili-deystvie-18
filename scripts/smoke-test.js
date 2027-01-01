'use strict';

/* Дымовой тест двух версий игры через headless Chrome CDP.
   Запуск: node scripts/smoke-test.js (нужен Chrome/Edge и сервер на :5173). */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 9334;
const BASE = process.env.TOD_BASE || 'http://localhost:5173';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tod-smoke-'));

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
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--window-size=1440,900',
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
    await sleep(220);
  }

  await send('Page.enable');
  await send('Runtime.enable');

  /* ---------- Чистый старт ---------- */
  await setViewport(1440, 900, false);
  await navigate(BASE);
  await evaluate("localStorage.clear(); location.reload(); true");
  await sleep(500);

  check('Гейт возраста виден на чистом старте', await evaluate("!document.querySelector('.age-gate').hidden"));
  const versionCards = await evaluate("Array.from(document.querySelectorAll('#age-choice .version-card')).map(function (node) { return { name: node.querySelector('.version-card__name').textContent.trim(), cta: node.querySelector('.version-card__cta').textContent.trim() }; })");
  check('На старте ровно два варианта', versionCards.length === 2 && versionCards[0].name === 'Обычная' && versionCards[1].name === '18+', JSON.stringify(versionCards));
  check('У обычной версии понятная кнопка', versionCards[0] && versionCards[0].cta === 'Играть', versionCards[0] && versionCards[0].cta);
  check('У версии 18+ подтверждение возраста', versionCards[1] && versionCards[1].cta === 'Мне есть 18', versionCards[1] && versionCards[1].cta);

  await evaluate("document.querySelector('#age-yes').click(); true");
  await sleep(220);
  check('Выбор 18+ открывает подтверждение', await evaluate("document.querySelector('#age-confirm').hidden === false && document.querySelector('#age-choice').hidden === true"));
  check('В подтверждении есть кнопка «Мне есть 18»', await evaluate("document.querySelector('#age-confirm-yes').textContent.trim() === 'Да, мне есть 18'"));

  await evaluate("document.querySelector('#age-confirm-back').click(); true");
  await sleep(180);
  check('Можно вернуться к двум вариантам', await evaluate("document.querySelector('#age-choice').hidden === false && document.querySelector('#age-confirm').hidden === true"));

  /* ---------- Обычная версия ---------- */
  await evaluate("document.querySelector('#age-classic').click(); true");
  await sleep(450);

  check('Обычная версия открывается без подтверждения 18+', await evaluate("document.body.dataset.mode === 'classic' && document.querySelector('#app').hidden === false"));
  check('Тег 18+ скрыт в обычной версии', await evaluate("document.querySelector('.age-tag').hidden === true"));
  check('Заголовок обычной версии', await evaluate("/для любой компании/.test(document.title)"), await evaluate('document.title'));
  check('Переключатель предлагает 18+', await evaluate("document.querySelector('#mode-toggle').textContent.trim() === 'Версия 18+'"));
  check('Текст согласия без 18+', await evaluate("/18/.test(document.querySelector('#consent-text').textContent) === false"));

  const classicLabels = await evaluate("Array.from(document.querySelectorAll('#mode-grid .mode-name')).map(function (node) { return node.textContent.trim(); })");
  check('Уровни обычной версии на главной', JSON.stringify(classicLabels) === JSON.stringify(['Лёгкий', 'Средний', 'Сложный', 'Максимальный']), JSON.stringify(classicLabels));

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(300);
  const setupLabels = await evaluate("Array.from(document.querySelectorAll('#level-options .level-name')).map(function (node) { return node.textContent.trim(); })");
  check('Уровни обычной версии в настройке', setupLabels.join('|').includes('Лёгкий') && setupLabels.join('|').includes('Максимальный'), JSON.stringify(setupLabels));
  check('В настройке выбрана обычная версия', await evaluate("document.querySelector('.setup-main [data-mode=\"classic\"]').getAttribute('aria-pressed') === 'true'"));

  /* ---------- Игра в обычной версии ---------- */
  await evaluate(`
    const names = ['Аня', 'Марк', 'Лера', 'Дима'];
    document.querySelectorAll('.player-input').forEach(function (input, index) {
      input.value = names[index] || '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const level = document.querySelector('input[name="level"][value="2"]');
    level.checked = true;
    level.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#consent').checked = true;
    document.querySelector('#setup-form').requestSubmit();
    true;
  `);
  await sleep(500);

  check('Игра обычной версии запустилась', await evaluate("document.querySelector('#screen-game').hidden === false"));
  check('В игре указан уровень обычной версии', await evaluate("document.querySelector('#game-level').textContent.trim() === 'Средний'"), await evaluate("document.querySelector('#game-level').textContent"));
  check('Перед карточкой — выбор правда или действие', await evaluate("document.querySelector('#choice-stage').hidden === false && document.querySelector('#card-stage').hidden === true && document.querySelector('#game-actions').hidden === true"));
  check('В выборе две доступные кнопки', await evaluate("document.querySelector('#choice-truth').disabled === false && document.querySelector('#choice-dare').disabled === false"));

  const seen = new Set();
  const outside = [];
  const drawnTypes = [];
  const lastTypeByPlayer = {};
  let blockSeen = false;
  let blockOnlyForOwner = true;
  let truthAlwaysOpen = true;

  for (let i = 0; i < 14; i += 1) {
    const choice = await evaluate(`(function () {
      return {
        choosing: document.querySelector('#choice-stage').hidden === false,
        player: document.querySelector('#player-name').textContent.trim(),
        truthDisabled: document.querySelector('#choice-truth').disabled,
        dareDisabled: document.querySelector('#choice-dare').disabled,
        note: document.querySelector('#choice-note').hidden ? '' : document.querySelector('#choice-note').textContent.trim()
      };
    })()`);
    check('Раунд ' + (i + 1) + ': показан выбор типа карточки', choice.choosing === true);

    /* Правило персональное: «Действие» закрыто только тому, у кого оно было прошлым. */
    const expectedBlock = lastTypeByPlayer[choice.player] === 'dare';
    check(
      'Раунд ' + (i + 1) + ': «Действие» ' + (expectedBlock ? 'закрыто' : 'открыто') + ' у ' + choice.player,
      choice.dareDisabled === expectedBlock,
      'disabled=' + choice.dareDisabled
    );
    if (choice.truthDisabled) truthAlwaysOpen = false;
    if (expectedBlock) {
      blockSeen = true;
      if (choice.note.indexOf('Два действия подряд') === -1 || choice.note.indexOf(choice.player) === -1) {
        blockOnlyForOwner = false;
      }
    }

    const want = choice.dareDisabled ? 'truth' : 'dare';
    await evaluate("document.querySelector('#choice-" + want + "').click(); true");
    await sleep(240);

    const state = await evaluate(`(function () {
      var card = document.querySelector('#card-text').textContent.trim();
      return {
        text: card,
        type: document.querySelector('#card-type').dataset.type,
        classic: window.TOD_CLASSIC.CARDS.some(function (item) { return item.text === card; }),
        adult: window.TOD_CONTENT.CARDS.some(function (item) { return item.text === card; })
      };
    })()`);
    check('Раунд ' + (i + 1) + ': карточка соответствует выбору', state.type === want, want + ' → ' + state.type);
    drawnTypes.push(state.type);
    lastTypeByPlayer[choice.player] = state.type;
    seen.add(state.text);
    if (!state.classic || state.adult) outside.push(state.text);
    await evaluate("document.querySelector('#btn-done').click(); true");
    await sleep(220);
  }
  check('Все вытянутые карточки — из обычной версии', outside.length === 0, outside.join(' | '));
  check('Карточки не повторяются подряд', seen.size >= 12, 'уникальных: ' + seen.size);
  check('Лимит «Действия» действительно срабатывал', blockSeen === true);
  check('Лимит «Действия» касается только своего игрока', blockOnlyForOwner === true);
  check('Правда доступна в каждом раунде', truthAlwaysOpen === true);

  await evaluate("document.querySelector('#game-stop').click(); true");
  await sleep(450);
  check('Итог обычной версии', await evaluate("document.querySelector('#screen-summary').hidden === false && document.querySelector('#preview-badge').textContent === 'П/Д'"));

  /* ---------- Переключение на 18+ ---------- */
  await evaluate("document.querySelector('#mode-toggle').click(); true");
  await sleep(300);
  check('Переход в 18+ просит подтверждение', await evaluate("document.querySelector('#modal').open === true"));
  await evaluate("document.querySelector('#modal-confirm').click(); true");
  await sleep(400);

  check('После подтверждения включилась версия 18+', await evaluate("document.body.dataset.mode === 'adult'"));
  check('Тег 18+ снова виден', await evaluate("document.querySelector('.age-tag').hidden === false"));
  check('Возраст сохранён', await evaluate("localStorage.getItem('tod.age') === 'adult'"));
  check('Режим сохранён', await evaluate("JSON.parse(localStorage.getItem('tod.settings.v1')).mode === 'adult'"));

  await evaluate("document.querySelector('.site-nav [data-go=\"setup\"]').click(); true");
  await sleep(320);
  const adultLabels = await evaluate("Array.from(document.querySelectorAll('#level-options .level-name')).map(function (node) { return node.textContent.trim(); })");
  check('В настройке 18+ взрослые уровни', adultLabels.join('|') === 'Мягко|Средне|Дерзко|Максимум', JSON.stringify(adultLabels));

  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  await evaluate("document.querySelector('#choice-truth').click(); true");
  await sleep(300);
  const adultCard = await evaluate(`(function () {
    var card = document.querySelector('#card-text').textContent.trim();
    return {
      adult: window.TOD_CONTENT.CARDS.some(function (item) { return item.text === card; }),
      classic: window.TOD_CLASSIC.CARDS.some(function (item) { return item.text === card; }),
      level: document.querySelector('#game-level').textContent.trim()
    };
  })()`);
  check('Карточка в игре 18+ — из взрослого набора', adultCard.adult === true && adultCard.classic === false, JSON.stringify(adultCard));
  check('В игре 18+ взрослый уровень', adultLabels.includes(adultCard.level), adultCard.level);
  await evaluate("document.querySelector('#game-stop').click(); true");
  await sleep(420);
  check('Итог 18+ с бейджем 18+', await evaluate("document.querySelector('#preview-badge').textContent === '18+'"));

  await evaluate("location.reload(); true");
  await sleep(650);
  check('После перезагрузки 18+ открывается без гейта', await evaluate("document.querySelector('#app').hidden === false && document.querySelector('.age-gate').hidden === true"));

  /* ---------- Обратно в обычную ---------- */
  await evaluate("document.querySelector('#mode-toggle').click(); true");
  await sleep(350);
  check('Обратное переключение без модалки', await evaluate("document.querySelector('#modal').open === false && document.body.dataset.mode === 'classic'"));

  await evaluate("location.reload(); true");
  await sleep(650);
  check('Обычная версия сохраняется после перезагрузки', await evaluate("document.body.dataset.mode === 'classic' && document.querySelector('.age-gate').hidden === true"));

  /* ---------- Мобильные ширины ---------- */
  await setViewport(390, 844, true);
  await navigate(BASE);
  const overflow390 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 390px (главная)', overflow390 === 0, String(overflow390));

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(300);
  const overflowSetup390 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 390px (настройка)', overflowSetup390 === 0, String(overflowSetup390));

  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(450);
  const overflowGame390 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 390px (игра)', overflowGame390 === 0, String(overflowGame390));

  await setViewport(320, 640, true);
  await navigate(BASE);
  const overflow320 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 320px (главная)', overflow320 === 0, String(overflow320));

  await evaluate("document.querySelector('.hero-actions [data-go=\"setup\"]').click(); true");
  await sleep(300);
  const overflowSetup320 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 320px (настройка)', overflowSetup320 === 0, String(overflowSetup320));

  await evaluate("document.querySelector('#consent').checked = true; document.querySelector('#setup-form').requestSubmit(); true");
  await sleep(420);
  const overflowChoice320 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 320px (выбор карточки)', overflowChoice320 === 0, String(overflowChoice320));
  await evaluate("document.querySelector('#choice-dare').click(); true");
  await sleep(280);
  const overflowGame320 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на 320px (карточка)', overflowGame320 === 0, String(overflowGame320));

  /* ---------- Вход в 18+ через гейт ---------- */
  await setViewport(320, 640, true);
  await navigate(BASE);
  await evaluate("localStorage.clear(); location.reload(); true");
  await sleep(500);
  const overflowGate320 = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на гейте 320px', overflowGate320 === 0, String(overflowGate320));

  await setViewport(1440, 900, false);
  await sleep(220);
  const overflowGate = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
  check('Нет горизонтального overflow на гейте', overflowGate === 0, String(overflowGate));
  await evaluate("document.querySelector('#age-yes').click(); true");
  await sleep(200);
  await evaluate("document.querySelector('#age-confirm-yes').click(); true");
  await sleep(450);
  check('Подтверждение на гейте открывает 18+', await evaluate("document.body.dataset.mode === 'adult' && localStorage.getItem('tod.age') === 'adult' && document.querySelector('#app').hidden === false"));

  /* ---------- Запуск из файла ---------- */
  await setViewport(1440, 900, false);
  const fileUrl = require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
  await navigate(fileUrl);
  check('Игра открывается из файла', await evaluate("document.querySelector('.age-gate').hidden === false"));
  check('Обе колоды загрузились из файла', await evaluate("window.TOD_CONTENT.CARDS.length === 200 && window.TOD_CLASSIC.CARDS.length === 200"));
  await evaluate("document.querySelector('#age-classic').click(); true");
  await sleep(400);
  check('Обычная версия работает из файла', await evaluate("document.body.dataset.mode === 'classic' && document.querySelector('#app').hidden === false"));

  /* ---------- Ошибки консоли ---------- */
  check('Нет ошибок в консоли', logs.length === 0, logs.join(' | '));

  if (problems.length) {
    console.error('\nПроблемы (' + problems.length + '):');
    problems.forEach((problem) => console.error(' - ' + problem));
    process.exitCode = 1;
  } else {
    console.log('\nВсе проверки пройдены.');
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
