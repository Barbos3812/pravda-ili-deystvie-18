(function () {
  'use strict';

  var adultContent = window.TOD_CONTENT;
  var classicContent = window.TOD_CLASSIC;

  if (!adultContent || !Array.isArray(adultContent.CARDS) || !classicContent || !Array.isArray(classicContent.CARDS)) {
    console.error('Не удалось загрузить карточки: проверьте cards.js и cards-classic.js');
    return;
  }

  var PACKS = {
    adult: adultContent,
    classic: classicContent
  };

  var MODE_COPY = {
    adult: {
      note: 'Флирт и взрослые темы',
      lead: 'Коктейль-бар, а не экзамен. Разговоры, комплименты и маленькие рискованные сцены — в вашей компании и только по согласию.',
      consent: 'Всем участникам есть 18, и все согласны играть. Я понимаю, что любой раунд можно пропустить без объяснений.',
      title: 'Правда или действие 18+ — игра для взрослого вечера',
      description: 'Правда или действие 18+ — взрослая игра для компании: 200 карточек, флирт, намёки и откровенные вопросы. Стоп-слово, пропуск без штрафа, без регистрации и трекеров.',
      badge: '18+',
      hero: {
        frontText: 'Что для тебя идеальное свидание?',
        frontLevel: 'Мягко · 01',
        midText: 'Изобрази человека, который впервые влюбился.',
        midLevel: 'Мягко · 25 заданий'
      }
    },
    classic: {
      note: 'Без взрослых тем · для любой компании',
      lead: 'Не экзамен, а вечер разговоров. Смешные истории, импровизации и задания на смелость — только по согласию.',
      consent: 'Все участники согласны играть. Я понимаю, что любой раунд можно пропустить без объяснений.',
      title: 'Правда или действие — игра для любой компании',
      description: 'Правда или действие без взрослых тем: 200 карточек для друзей и семьи. Смешные истории, импровизации и вопросы, на которые интересно отвечать.',
      badge: 'П/Д',
      hero: {
        frontText: 'Какой самый странный сон тебе снился?',
        frontLevel: 'Лёгкий · 01',
        midText: 'Изобрази кошку или собаку.',
        midLevel: 'Лёгкий · 25 заданий'
      }
    }
  };

  var STORAGE = {
    age: 'tod.age',
    settings: 'tod.settings.v1',
    history: 'tod.history.v1'
  };

  var CATEGORY_LABELS = {
    truth: 'Правда',
    dare: 'Действие',
    mix: 'Микс'
  };

  var DEFAULT_SETTINGS = {
    mode: 'adult',
    level: 1,
    category: 'mix',
    timer: 60,
    sound: true,
    stopWord: 'Стоп',
    playerCount: 4,
    names: ['', '', '', '', '', '', '', '', '', '']
  };

  function activePack() {
    return PACKS[settings.mode] || PACKS.adult;
  }

  function screenTitle(name) {
    var base = settings.mode === 'classic' ? 'Правда или действие' : 'Правда или действие 18+';
    var suffix = {
      home: settings.mode === 'classic' ? ' — игра для любой компании' : ' — игра для взрослого вечера',
      setup: ' — настройка вечера',
      game: ' — игра',
      summary: ' — итог вечера',
      safety: ' — безопасность'
    };
    return base + (suffix[name] || suffix.home);
  }

  var $ = function (selector, root) {
    return (root || document).querySelector(selector);
  };

  var $$ = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function reduceMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function plural(number, forms) {
    var abs = Math.abs(number) % 100;
    var last = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (last > 1 && last < 5) return forms[1];
    if (last === 1) return forms[0];
    return forms[2];
  }

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return memoryStorage[key] || null;
    }
  }

  function safeSet(key, value) {
    memoryStorage[key] = value;
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      /* Приватный режим: значение живёт до перезагрузки. */
    }
  }

  function safeRemove(key) {
    delete memoryStorage[key];
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      /* ignore */
    }
  }

  function loadJSON(key, fallback) {
    var raw = safeGet(key);
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (error) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      safeSet(key, JSON.stringify(value));
    } catch (error) {
      /* ignore */
    }
  }

  function normalizeSettings(input) {
    var raw = input && typeof input === 'object' ? input : {};
    var level = Number(raw.level);
    var timer = Number(raw.timer);
    var count = Number(raw.playerCount);
    var names = Array.isArray(raw.names) ? raw.names : [];
    var normalizedNames = [];

    for (var i = 0; i < 10; i += 1) {
      normalizedNames.push(typeof names[i] === 'string' ? names[i].trim().slice(0, 24) : '');
    }

    return {
      mode: raw.mode === 'classic' ? 'classic' : 'adult',
      level: [1, 2, 3, 4].indexOf(level) !== -1 ? level : DEFAULT_SETTINGS.level,
      category: ['truth', 'dare', 'mix'].indexOf(raw.category) !== -1 ? raw.category : DEFAULT_SETTINGS.category,
      timer: [0, 30, 60, 90].indexOf(timer) !== -1 ? timer : DEFAULT_SETTINGS.timer,
      sound: typeof raw.sound === 'boolean' ? raw.sound : true,
      stopWord: typeof raw.stopWord === 'string' && raw.stopWord.trim()
        ? raw.stopWord.trim().slice(0, 24)
        : DEFAULT_SETTINGS.stopWord,
      playerCount: Number.isFinite(count) ? clamp(Math.round(count), 2, 10) : DEFAULT_SETTINGS.playerCount,
      names: normalizedNames
    };
  }

  var memoryStorage = {};
  var settings = normalizeSettings(loadJSON(STORAGE.settings, DEFAULT_SETTINGS));
  var setupDraft = null;
  var game = null;
  var currentScreen = 'home';
  var toastTimer = null;
  var modalAction = null;
  var audioContext = null;
  var appInitialized = false;

  var ageGate = $('#age-gate');
  var app = $('#app');
  var modal = $('#modal');
  var safetyDialog = $('#safety-dialog');

  /* ---------------- Возраст ---------------- */

  function getAgeChoice() {
    return safeGet(STORAGE.age);
  }

  function setAgeChoice(choice) {
    safeSet(STORAGE.age, choice);
  }

  function enterApp(shouldFocus) {
    document.documentElement.classList.add('age-ok');
    if (ageGate) ageGate.hidden = true;
    if (app) app.hidden = false;
    initApp();
    applyModeUI();
    showScreen('home', { focus: shouldFocus });
  }

  function showGateChoice(shouldFocus) {
    var choice = $('#age-choice');
    var confirm = $('#age-confirm');
    if (choice) choice.hidden = false;
    if (confirm) confirm.hidden = true;
    if (ageGate) {
      ageGate.hidden = false;
      ageGate.setAttribute('aria-labelledby', 'age-title');
    }
    if (app) app.hidden = true;
    if (shouldFocus) {
      var button = $('#age-classic');
      if (button) button.focus({ preventScroll: true });
    }
  }

  function showGateAdult(shouldFocus) {
    var choice = $('#age-choice');
    var confirm = $('#age-confirm');
    if (choice) choice.hidden = true;
    if (confirm) confirm.hidden = false;
    if (ageGate) {
      ageGate.hidden = false;
      ageGate.setAttribute('aria-labelledby', 'age-confirm-title');
    }
    if (app) app.hidden = true;
    if (shouldFocus) {
      var button = $('#age-confirm-yes');
      if (button) button.focus({ preventScroll: true });
    }
  }

  function enterClassic() {
    settings.mode = 'classic';
    saveJSON(STORAGE.settings, settings);
    enterApp(true);
  }

  function bindAgeEvents() {
    var adult = $('#age-yes');
    var classic = $('#age-classic');
    var confirmYes = $('#age-confirm-yes');
    var confirmClassic = $('#age-confirm-classic');
    var confirmBack = $('#age-confirm-back');

    if (adult) {
      adult.addEventListener('click', function () {
        showGateAdult(true);
      });
    }

    if (classic) {
      classic.addEventListener('click', enterClassic);
    }

    if (confirmClassic) {
      confirmClassic.addEventListener('click', enterClassic);
    }

    if (confirmYes) {
      confirmYes.addEventListener('click', function () {
        setAgeChoice('adult');
        settings.mode = 'adult';
        saveJSON(STORAGE.settings, settings);
        enterApp(true);
      });
    }

    if (confirmBack) {
      confirmBack.addEventListener('click', function () {
        showGateChoice(true);
      });
    }
  }

  function bootAge() {
    var choice = getAgeChoice();
    if (settings.mode === 'classic') {
      enterApp(false);
    } else if (choice === 'adult') {
      enterApp(false);
    } else {
      showGateChoice(false);
      window.requestAnimationFrame(function () {
        var button = $('#age-classic');
        if (button) button.focus();
      });
    }
  }

  /* ---------------- Инициализация приложения ---------------- */

  function initApp() {
    if (appInitialized) return;
    appInitialized = true;
    renderModes();
    renderSetup();
    renderHistory();
    bindAppEvents();
    applySoundUI();
    applyModeUI();
    if (ageGate) ageGate.hidden = true;
  }

  /* ---------------- Версия игры ---------------- */

  function applyModeUI() {
    var mode = settings.mode === 'classic' ? 'classic' : 'adult';
    var copy = MODE_COPY[mode];

    document.body.dataset.mode = mode;

    $$('.age-tag').forEach(function (tag) {
      tag.hidden = mode === 'classic';
    });

    $$('.mode-switch__btn').forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-mode') === mode ? 'true' : 'false');
    });

    var note = $('#mode-note');
    if (note) note.textContent = copy.note;

    var toggle = $('#mode-toggle');
    if (toggle) toggle.textContent = mode === 'adult' ? 'Обычная версия' : 'Версия 18+';

    var lead = $('#hero-lead');
    if (lead) lead.textContent = copy.lead;

    var frontText = $('#hero-front-text');
    if (frontText) frontText.textContent = copy.hero.frontText;
    var frontLevel = $('#hero-front-level');
    if (frontLevel) frontLevel.textContent = copy.hero.frontLevel;
    var midText = $('#hero-mid-text');
    if (midText) midText.textContent = copy.hero.midText;
    var midLevel = $('#hero-mid-level');
    if (midLevel) midLevel.textContent = copy.hero.midLevel;
    var heroBadge = $('#hero-badge');
    if (heroBadge) heroBadge.textContent = copy.badge;

    var consentText = $('#consent-text');
    if (consentText) consentText.textContent = copy.consent;

    var meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', copy.description);

    if (ageGate && ageGate.hidden) {
      document.title = screenTitle(currentScreen);
    }
  }

  function applyMode(mode) {
    var next = mode === 'classic' ? 'classic' : 'adult';
    settings.mode = next;
    saveJSON(STORAGE.settings, settings);
    if (setupDraft) setupDraft.mode = next;

    applyModeUI();

    if (appInitialized) {
      renderModes();
      if (setupDraft) {
        renderLevels();
        updateAside();
      }
    }
  }

  function requestMode(mode) {
    var next = mode === 'classic' ? 'classic' : 'adult';
    if (next === settings.mode) return;

    if (next === 'adult' && getAgeChoice() !== 'adult') {
      openModal({
        kicker: 'Версия 18+',
        title: 'Подтвердите возраст',
        text: 'Версия 18+ содержит флирт, намёки и взрослые темы. Она доступна только совершеннолетним.',
        confirmLabel: 'Мне есть 18',
        cancelLabel: 'Обычная версия',
        onConfirm: function () {
          setAgeChoice('adult');
          applyMode('adult');
          playSound('save');
          showToast('Включена версия 18+.');
        }
      });
      return;
    }

    if (setupDraft) collectPlayerNames();
    applyMode(next);
    playSound('save');
    showToast(next === 'adult' ? 'Включена версия 18+.' : 'Включена обычная версия.');
  }

  /* ---------------- Экраны ---------------- */

  function showScreen(name, options) {
    var opts = options || {};
    var target = $('#screen-' + name);
    if (!target) return;

    $$('.screen').forEach(function (screen) {
      screen.hidden = screen !== target;
    });

    currentScreen = name;
    document.body.dataset.screen = name;
    document.title = screenTitle(name);

    if (opts.scroll !== false) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }

    if (name === 'safety') {
      renderSafety();
    }

    if (opts.focus !== false) {
      window.requestAnimationFrame(function () {
        var heading = target.querySelector('h1');
        if (heading) {
          if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
          heading.focus({ preventScroll: true });
        }
      });
    }
  }

  function navigate(target, level) {
    if (target === 'setup') {
      openSetup(level);
      return;
    }
    if (target === 'safety') {
      renderSafety();
      showScreen('safety');
      return;
    }
    if (target === 'home') {
      showScreen('home');
      return;
    }
    if (target === 'summary' && game) {
      showScreen('summary');
    }
  }

  function openSetup(level) {
    if (level && activePack().LEVEL_BY_NUMBER[level]) {
      settings.level = level;
      saveJSON(STORAGE.settings, settings);
    }
    renderSetup();
    showScreen('setup');
  }

  /* ---------------- Звук ---------------- */

  function ensureAudio() {
    if (!audioContext) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        audioContext = new Ctx();
      } catch (error) {
        return null;
      }
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(function () {});
    }
    return audioContext;
  }

  function playTone(frequency, duration, delay, type, level) {
    var ctx = ensureAudio();
    if (!ctx) return;
    try {
      var oscillator = ctx.createOscillator();
      var gain = ctx.createGain();
      var start = ctx.currentTime + (delay || 0);
      oscillator.type = type || 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(level || 0.035, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.03);
    } catch (error) {
      /* ignore */
    }
  }

  function playSound(kind) {
    if (!settings.sound) return;
    if (kind === 'done') {
      playTone(523.25, 0.12, 0, 'sine', 0.035);
      playTone(659.25, 0.18, 0.1, 'sine', 0.03);
    } else if (kind === 'skip') {
      playTone(220, 0.14, 0, 'triangle', 0.025);
    } else if (kind === 'swap') {
      playTone(329.63, 0.12, 0, 'sine', 0.025);
    } else if (kind === 'time') {
      playTone(196, 0.3, 0, 'sine', 0.03);
    } else if (kind === 'save') {
      playTone(440, 0.1, 0, 'sine', 0.025);
    } else if (kind === 'start') {
      playTone(392, 0.12, 0, 'sine', 0.03);
      playTone(523.25, 0.2, 0.1, 'sine', 0.028);
    }
  }

  function setSound(value, persist) {
    settings.sound = Boolean(value);
    if (setupDraft) setupDraft.sound = settings.sound;
    applySoundUI();
    if (persist !== false) saveJSON(STORAGE.settings, settings);
  }

  function applySoundUI() {
    var on = Boolean(settings.sound);
    var button = $('#sound-button');
    if (button) {
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
      button.setAttribute('aria-label', on ? 'Выключить звук' : 'Включить звук');
    }
    var setupSound = $('#setup-sound');
    if (setupSound) setupSound.checked = on;
    var safetySound = $('#safety-sound');
    if (safetySound) safetySound.checked = on;
  }

  /* ---------------- Главная и режимы ---------------- */

  function makeDots(activeCount) {
    var html = '<span class="mode-dots" aria-hidden="true">';
    for (var i = 1; i <= 4; i += 1) {
      html += '<i class="' + (i <= activeCount ? 'is-on' : '') + '"></i>';
    }
    html += '</span>';
    return html;
  }

  function renderModes() {
    var grid = $('#mode-grid');
    if (!grid) return;
    grid.textContent = '';

    activePack().TIERS.forEach(function (tier) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'mode-card';
      button.dataset.go = 'setup';
      button.dataset.level = String(tier.level);
      button.setAttribute('aria-label', 'Выбрать уровень «' + tier.label + '»');

      var dots = makeDots(tier.level).replace('class="mode-dots"', 'class="mode-dots"');

      button.innerHTML =
        '<span class="mode-top">' +
          '<span class="mode-kicker">' + tier.name + ' · 0' + tier.level + '</span>' +
          dots +
        '</span>' +
        '<span class="mode-name">' + tier.label + '</span>' +
        '<span class="mode-desc">' + tier.description + '</span>' +
        '<span class="mode-sample">«' + tier.sample + '»</span>' +
        '<span class="mode-foot">' +
          '<span>25 правд · 25 действий</span>' +
          '<span class="mode-cta">Выбрать' +
            '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"></path></svg>' +
          '</span>' +
        '</span>';

      grid.appendChild(button);
    });
  }

  /* ---------------- Настройка ---------------- */

  function renderSetup() {
    if (!activePack().LEVEL_BY_NUMBER[settings.level]) settings.level = 1;

    setupDraft = {
      mode: settings.mode,
      count: settings.playerCount,
      names: settings.names.slice(0, 10),
      level: settings.level,
      category: settings.category,
      timer: settings.timer,
      sound: settings.sound,
      stopWord: settings.stopWord
    };

    while (setupDraft.names.length < 10) setupDraft.names.push('');

    renderLevels();
    renderPlayers();

    $$('input[name="category"]').forEach(function (input) {
      input.checked = input.value === setupDraft.category;
    });
    $$('input[name="timer"]').forEach(function (input) {
      input.checked = Number(input.value) === setupDraft.timer;
    });

    var stopWord = $('#stop-word');
    if (stopWord) stopWord.value = setupDraft.stopWord;

    var consent = $('#consent');
    if (consent) consent.checked = false;
    var error = $('#form-error');
    if (error) {
      error.hidden = true;
      error.classList.remove('is-visible');
    }

    applySoundUI();
    updateAside();
  }

  function renderLevels() {
    var wrap = $('#level-options');
    if (!wrap || !setupDraft) return;
    wrap.textContent = '';

    activePack().TIERS.forEach(function (tier) {
      var label = document.createElement('label');
      label.className = 'level-choice';

      var input = document.createElement('input');
      input.type = 'radio';
      input.name = 'level';
      input.value = String(tier.level);
      input.checked = tier.level === setupDraft.level;
      input.setAttribute('aria-label', tier.label + ' — уровень ' + tier.level + ' из 4');

      var body = document.createElement('span');
      body.className = 'level-choice__body';

      var top = document.createElement('span');
      top.className = 'level-top';
      var kicker = document.createElement('span');
      kicker.className = 'level-kicker';
      kicker.textContent = tier.name + ' · 0' + tier.level;
      var dots = document.createElement('span');
      dots.className = 'level-dots';
      dots.setAttribute('aria-hidden', 'true');
      for (var i = 1; i <= 4; i += 1) {
        var dot = document.createElement('i');
        if (i <= tier.level) dot.className = 'is-on';
        dots.appendChild(dot);
      }
      top.appendChild(kicker);
      top.appendChild(dots);

      var name = document.createElement('span');
      name.className = 'level-name';
      name.textContent = tier.label;

      var desc = document.createElement('span');
      desc.className = 'level-desc';
      desc.textContent = tier.description;

      body.appendChild(top);
      body.appendChild(name);
      body.appendChild(desc);
      label.appendChild(input);
      label.appendChild(body);
      wrap.appendChild(label);
    });
  }

  function renderPlayers() {
    var wrap = $('#player-names');
    if (!wrap || !setupDraft) return;
    wrap.textContent = '';

    for (var i = 0; i < setupDraft.count; i += 1) {
      var label = document.createElement('label');
      label.className = 'player-field';

      var index = document.createElement('span');
      index.className = 'player-index';
      index.setAttribute('aria-hidden', 'true');
      index.textContent = String(i + 1).padStart(2, '0');

      var input = document.createElement('input');
      input.className = 'player-input';
      input.type = 'text';
      input.maxLength = 24;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'Игрок ' + (i + 1);
      input.value = setupDraft.names[i] || '';
      input.setAttribute('aria-label', 'Имя игрока ' + (i + 1));
      input.addEventListener('input', function (event) {
        var field = event.currentTarget;
        var fields = $$('#player-names .player-input');
        var position = fields.indexOf(field);
        if (position !== -1) setupDraft.names[position] = field.value;
      });

      label.appendChild(index);
      label.appendChild(input);
      wrap.appendChild(label);
    }

    var countLabel = $('#players-value');
    if (countLabel) countLabel.textContent = String(setupDraft.count);
    var word = $('#players-word');
    if (word) word.textContent = plural(setupDraft.count, ['игрок', 'игрока', 'игроков']);
    var live = $('#players-live');
    if (live) live.textContent = setupDraft.count + ' ' + plural(setupDraft.count, ['игрок', 'игрока', 'игроков']);

    var minus = $('#players-minus');
    var plus = $('#players-plus');
    if (minus) minus.disabled = setupDraft.count <= 2;
    if (plus) plus.disabled = setupDraft.count >= 10;
  }

  function collectPlayerNames() {
    if (!setupDraft) return;
    $$('#player-names .player-input').forEach(function (input, index) {
      setupDraft.names[index] = input.value;
    });
  }

  function setPlayerCount(next) {
    if (!setupDraft) return;
    collectPlayerNames();
    setupDraft.count = clamp(next, 2, 10);
    while (setupDraft.names.length < 10) setupDraft.names.push('');
    renderPlayers();
    updateAside();
  }

  function updateAside() {
    if (!setupDraft) return;
    var tier = activePack().LEVEL_BY_NUMBER[setupDraft.level] || activePack().TIERS[0];
    var asidePlayers = $('#aside-players');
    var asideLevel = $('#aside-level');
    var asideCategory = $('#aside-category');
    var asideTimer = $('#aside-timer');
    var asideStop = $('#aside-stop');

    if (asidePlayers) asidePlayers.textContent = String(setupDraft.count);
    if (asideLevel) asideLevel.textContent = tier.label;
    if (asideCategory) asideCategory.textContent = CATEGORY_LABELS[setupDraft.category] || 'Микс';
    if (asideTimer) asideTimer.textContent = setupDraft.timer === 0 ? 'Без таймера' : setupDraft.timer + ' сек';
    if (asideStop) asideStop.textContent = setupDraft.stopWord.trim() || 'Стоп';
  }

  /* ---------------- Игра ---------------- */

  function shuffle(list) {
    var copy = list.slice();
    for (var i = copy.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var temp = copy[i];
      copy[i] = copy[j];
      copy[j] = temp;
    }
    return copy;
  }

  function buildDecks(pack, level, category) {
    var pool = pack.CARDS.filter(function (card) {
      return card.level === level && (category === 'mix' || card.type === category);
    });
    return {
      truth: shuffle(pool.filter(function (card) { return card.type === 'truth'; })),
      dare: shuffle(pool.filter(function (card) { return card.type === 'dare'; }))
    };
  }

  function takeCard(type) {
    if (!game || !game.decks) return null;
    var deck = game.decks[type];
    if (!deck || !deck.length) {
      var pool = game.pack.CARDS.filter(function (card) {
        return card.level === game.level && card.type === type && card.id !== game.lastId;
      });
      game.decks[type] = shuffle(pool);
      deck = game.decks[type];
    }
    if (!deck.length) return null;
    var card = deck.pop();
    if (deck.length && card.id === game.lastId) {
      var other = deck.pop();
      deck.push(card);
      card = other;
    }
    return card;
  }

  function availableTypes() {
    if (!game) return [];
    if (game.category === 'truth') return ['truth'];
    if (game.category === 'dare') return ['dare'];
    return ['truth', 'dare'];
  }

  function typeLabel(type) {
    return type === 'truth' ? 'Правда' : 'Действие';
  }

  function startGame(source) {
    var names = source.names.slice(0, source.playerCount).map(function (name, index) {
      var clean = typeof name === 'string' ? name.trim().slice(0, 24) : '';
      return clean || 'Игрок ' + (index + 1);
    });

    var mode = source.mode === 'classic' ? 'classic' : 'adult';
    var pack = PACKS[mode];

    clearTimer();
    clearPending();

    game = {
      id: Date.now(),
      active: true,
      ended: false,
      locked: false,
      players: names,
      mode: mode,
      pack: pack,
      level: source.level,
      category: source.category,
      timer: source.timer,
      stopWord: source.stopWord,
      decks: buildDecks(pack, source.level, source.category),
      lastId: null,
      lastTypeByPlayer: names.map(function () { return null; }),
      typeRollback: null,
      choosing: true,
      current: null,
      playerIndex: 0,
      completed: 0,
      skipped: 0,
      swaps: 0,
      perPlayer: names.map(function () { return 0; }),
      startedAt: Date.now(),
      endedAt: null,
      stopReason: null,
      historySaved: false,
      remaining: 0,
      timerId: null,
      pendingId: null
    };

    var stopword = $('#card-stopword');
    if (stopword) stopword.textContent = game.stopWord;
    var levelLabel = $('#game-level');
    if (levelLabel) levelLabel.textContent = game.pack.LEVEL_BY_NUMBER[game.level].label;

    showScreen('game', { focus: false });
    showChoice({ focus: true });
    playSound('start');
    setGameStatus('Игра началась. ' + game.players[0] + ' выбирает: правда или действие.');
  }

  function showChoice(options) {
    if (!game || !game.active) return;
    clearTimer();
    clearPending();

    var timer = $('#timer');
    if (timer) timer.hidden = true;
    var choice = $('#choice-stage');
    var cardStage = $('#card-stage');
    var hint = $('#swipe-hint');
    var actions = $('#game-actions');

    game.choosing = true;
    game.current = null;
    game.locked = false;

    if (choice) choice.hidden = false;
    if (cardStage) cardStage.hidden = true;
    if (hint) hint.hidden = true;
    if (actions) actions.hidden = true;

    var player = game.players[game.playerIndex];
    var round = game.completed + game.skipped + 1;
    var kicker = $('#choice-kicker');
    if (kicker) kicker.textContent = 'Раунд ' + round + ' · Отвечает ' + player;

    var types = availableTypes();
    var hasTruth = types.indexOf('truth') !== -1;
    var hasDare = types.indexOf('dare') !== -1;
    /* Лимит персональный: у кого прошлая карточка была «Действием» — тому сейчас правда. */
    var blockDare = hasDare && hasTruth && game.lastTypeByPlayer[game.playerIndex] === 'dare';

    var truthBtn = $('#choice-truth');
    var dareBtn = $('#choice-dare');
    var note = $('#choice-note');

    if (truthBtn) truthBtn.disabled = !hasTruth;
    if (dareBtn) dareBtn.disabled = !hasDare || blockDare;

    var truthMeta = $('#choice-truth-meta');
    if (truthMeta) {
      truthMeta.textContent = !hasTruth
        ? 'Категория «Действие»'
        : game.decks.truth.length + ' ' + plural(game.decks.truth.length, ['вопрос', 'вопроса', 'вопросов']);
    }
    var dareMeta = $('#choice-dare-meta');
    if (dareMeta) {
      dareMeta.textContent = !hasDare
        ? 'Категория «Правда»'
        : blockDare
          ? 'Недоступно: было действие'
          : game.decks.dare.length + ' ' + plural(game.decks.dare.length, ['задание', 'задания', 'заданий']);
    }

    var noteText = '';
    if (!hasTruth) {
      noteText = 'Выбрана категория «Действие» — в этом вечере только задания.';
    } else if (!hasDare) {
      noteText = 'Выбрана категория «Правда» — в этом вечере только вопросы.';
    } else if (blockDare) {
      noteText = 'Два действия подряд нельзя: ' + player + ', сейчас — правда.';
    }
    if (note) {
      note.textContent = noteText;
      note.hidden = !noteText;
    }

    updateHUD();
    setGameStatus('Выбор: правда или действие. Отвечает ' + player + '.');

    if (options && options.focus) {
      window.requestAnimationFrame(function () {
        var target = !hasTruth ? dareBtn : truthBtn;
        if (target && !target.disabled) target.focus({ preventScroll: true });
      });
    }
  }

  function chooseType(type) {
    if (!game || !game.active || !game.choosing) return;

    var types = availableTypes();
    if (types.indexOf(type) === -1) {
      showToast('В выбранной категории нет карточек этого типа.');
      return;
    }
    if (type === 'dare' && types.indexOf('truth') !== -1 && game.lastTypeByPlayer[game.playerIndex] === 'dare') {
      showToast('Два действия подряд нельзя — выберите правду.');
      return;
    }

    var card = takeCard(type);
    if (!card) {
      showToast('Для этого типа пока нет карточек.');
      return;
    }

    game.choosing = false;
    game.current = card;
    game.lastId = card.id;
    game.typeRollback = {
      index: game.playerIndex,
      previous: game.lastTypeByPlayer[game.playerIndex]
    };
    game.lastTypeByPlayer[game.playerIndex] = type;
    game.locked = false;

    var choice = $('#choice-stage');
    var cardStage = $('#card-stage');
    var hint = $('#swipe-hint');
    var actions = $('#game-actions');
    if (choice) choice.hidden = true;
    if (cardStage) cardStage.hidden = false;
    if (hint) hint.hidden = false;
    if (actions) actions.hidden = false;

    renderCard(card);
    startTimer();
    updateHUD();
    setGameStatus('Карточка «' + typeLabel(type) + '». Отвечает ' + game.players[game.playerIndex] + '.');
  }

  function renderCard(card) {
    var cardEl = $('#game-card');
    var inner = $('#game-card-inner');
    if (!cardEl || !inner) return;

    resetDrag();
    cardEl.classList.remove('is-leaving-left', 'is-leaving-right', 'is-swapping');
    inner.classList.remove('card-enter');
    void inner.offsetWidth;

    var type = $('#card-type');
    if (type) {
      type.textContent = card.type === 'truth' ? 'Правда' : 'Действие';
      type.dataset.type = card.type;
    }
    var level = $('#card-level');
    if (level) level.textContent = 'Уровень ' + card.level + ' · ' + game.pack.LEVEL_BY_NUMBER[card.level].label;

    var text = $('#card-text');
    if (text) {
      text.textContent = card.text;
      text.setAttribute('aria-live', 'polite');
    }

    updateHUD();
    inner.classList.add('card-enter');
  }

  function updateHUD() {
    if (!game) return;
    var player = game.players[game.playerIndex];
    var playerName = $('#player-name');
    var avatar = $('#player-avatar');
    var round = $('#round-label');
    var level = $('#game-level');
    var stopword = $('#card-stopword');

    if (playerName) playerName.textContent = player;
    if (avatar) {
      var first = Array.from(player.trim())[0];
      avatar.textContent = first ? first.toUpperCase() : '•';
    }
    if (round) round.textContent = 'Раунд ' + (game.completed + game.skipped + 1);
    if (level) level.textContent = game.pack.LEVEL_BY_NUMBER[game.level].label;
    if (stopword) stopword.textContent = game.stopWord;

    document.title = 'Раунд ' + (game.completed + game.skipped + 1) + ' — Правда или действие' + (game.mode === 'adult' ? ' 18+' : '');
  }

  function startTimer() {
    clearTimer();
    if (!game || !game.active || !game.timer) {
      var timer = $('#timer');
      if (timer) timer.hidden = true;
      return;
    }

    var timerEl = $('#timer');
    if (timerEl) {
      timerEl.hidden = false;
      timerEl.classList.remove('is-over');
    }
    game.remaining = game.timer;
    updateTimerUI();

    game.timerId = window.setInterval(function () {
      if (!game || !game.active) return;
      game.remaining = Math.max(0, game.remaining - 1);
      updateTimerUI();
      if (game.remaining === 0) {
        clearTimer();
        var el = $('#timer');
        if (el) el.classList.add('is-over');
        playSound('time');
      }
    }, 1000);
  }

  function updateTimerUI() {
    if (!game) return;
    var value = $('#timer-value');
    var ring = $('#timer-ring');
    var timer = $('#timer');
    if (value) value.textContent = String(game.remaining);
    if (ring) {
      var circumference = 2 * Math.PI * 24;
      var progress = game.timer ? game.remaining / game.timer : 0;
      ring.style.strokeDashoffset = String(circumference * (1 - progress));
    }
    if (timer) timer.setAttribute('aria-label', 'Таймер раунда: ' + game.remaining + ' секунд');
  }

  function clearTimer() {
    if (game && game.timerId) {
      window.clearInterval(game.timerId);
      game.timerId = null;
    }
  }

  function clearPending() {
    if (game && game.pendingId) {
      window.clearTimeout(game.pendingId);
      game.pendingId = null;
    }
  }

  function resolveCard(action) {
    if (!game || !game.active || game.locked || !game.current) return;
    game.locked = true;
    clearTimer();

    var cardEl = $('#game-card');
    var playerName = game.players[game.playerIndex];
    var isDone = action === 'done';

    if (isDone) {
      game.completed += 1;
      game.perPlayer[game.playerIndex] += 1;
    } else {
      game.skipped += 1;
      /* Пропуск без штрафа: карточка не выполнена — прежний тип возвращается. */
      if (game.typeRollback && game.typeRollback.index === game.playerIndex) {
        game.lastTypeByPlayer[game.playerIndex] = game.typeRollback.previous;
      }
    }
    game.typeRollback = null;

    clearPending();
    if (cardEl) {
      resetDrag();
      cardEl.classList.remove('is-swapping', 'is-leaving-left', 'is-leaving-right');
      cardEl.classList.add(isDone ? 'is-leaving-right' : 'is-leaving-left');
    }
    playSound(isDone ? 'done' : 'skip');

    var sessionId = game.id;
    var delay = reduceMotion() ? 30 : 290;

    game.pendingId = window.setTimeout(function () {
      if (!game || game.id !== sessionId || !game.active) return;
      if (cardEl) cardEl.classList.remove('is-leaving-left', 'is-leaving-right');
      game.playerIndex = (game.playerIndex + 1) % game.players.length;
      game.locked = false;
      showChoice({ focus: true });
      if (isDone) {
        setGameStatus('Записано. Дальше — ' + game.players[game.playerIndex] + ' выбирает тип карточки.');
      } else {
        setGameStatus('Пропуск без штрафа. Дальше — ' + game.players[game.playerIndex] + ' выбирает тип карточки.');
      }
    }, delay);
  }

  function swapCard() {
    if (!game || !game.active || game.locked || !game.current) return;
    game.locked = true;
    game.swaps += 1;
    clearTimer();
    clearPending();
    playSound('swap');

    var type = game.current.type;
    var cardEl = $('#game-card');
    if (cardEl) {
      resetDrag();
      cardEl.classList.remove('is-leaving-left', 'is-leaving-right');
      cardEl.classList.add('is-swapping');
    }

    var sessionId = game.id;
    var delay = reduceMotion() ? 30 : 300;

    game.pendingId = window.setTimeout(function () {
      if (!game || game.id !== sessionId || !game.active) return;
      if (cardEl) cardEl.classList.remove('is-swapping');
      game.locked = false;
      var next = takeCard(type);
      if (!next) {
        showToast('Других карточек этого типа нет.');
        startTimer();
        return;
      }
      game.current = next;
      game.lastId = next.id;
      renderCard(next);
      startTimer();
      setGameStatus('Другая карточка «' + typeLabel(type) + '». Без штрафа.');
    }, delay);
  }

  function setGameStatus(message) {
    var status = $('#game-status');
    if (status) status.textContent = message;
  }

  function stopGame(reason) {
    if (!game || !game.active) return;
    game.active = false;
    game.ended = true;
    game.stopReason = reason || 'stopped';
    game.endedAt = Date.now();
    clearTimer();
    clearPending();
    if (safetyDialog && safetyDialog.open) safetyDialog.close();
    renderSummary();
    saveHistory();
    showScreen('summary');
  }

  /* ---------------- Свайпы и наклон ---------------- */

  var drag = null;

  function resetDrag() {
    var cardEl = $('#game-card');
    if (!cardEl) return;
    cardEl.classList.remove('is-dragging');
    cardEl.style.setProperty('--drag-x', '0px');
    cardEl.style.setProperty('--drag-rot', '0deg');
    cardEl.style.setProperty('--done-op', '0');
    cardEl.style.setProperty('--skip-op', '0');
  }

  function bindSwipe() {
    var cardEl = $('#game-card');
    if (!cardEl) return;

    cardEl.addEventListener('pointerdown', function (event) {
      if (!game || !game.active || game.locked) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dx: 0,
        dy: 0,
        active: false,
        cancelled: false
      };
    });

    cardEl.addEventListener('pointermove', function (event) {
      if (!drag || drag.id !== event.pointerId) return;

      var dx = event.clientX - drag.startX;
      var dy = event.clientY - drag.startY;
      drag.dx = dx;
      drag.dy = dy;

      if (!drag.active) {
        if (drag.cancelled) return;
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          drag.cancelled = true;
          return;
        }
        drag.active = true;
        cardEl.classList.add('is-dragging');
        try {
          cardEl.setPointerCapture(event.pointerId);
        } catch (error) {
          /* ignore */
        }
      }

      if (event.cancelable) event.preventDefault();

      var eased = dx > 0 ? Math.min(dx, 180) : Math.max(dx, -180);
      cardEl.style.setProperty('--drag-x', eased + 'px');
      cardEl.style.setProperty('--drag-rot', (eased / 26) + 'deg');
      cardEl.style.setProperty('--done-op', String(clamp(eased / 100, 0, 1)));
      cardEl.style.setProperty('--skip-op', String(clamp(-eased / 100, 0, 1)));
    });

    function finishDrag(event) {
      if (!drag || drag.id !== event.pointerId) return;
      var wasActive = drag.active;
      var dx = drag.dx;
      var dy = drag.dy;
      drag = null;

      if (!wasActive) return;

      if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        resolveCard(dx > 0 ? 'done' : 'skip');
        return;
      }

      resetDrag();
    }

    cardEl.addEventListener('pointerup', finishDrag);
    cardEl.addEventListener('pointercancel', function (event) {
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      resetDrag();
    });
  }

  function bindHeroTilt() {
    var art = $('.hero-art');
    var deck = $('#hero-deck');
    if (!art || !deck) return;
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    art.addEventListener('pointermove', function (event) {
      if (reduceMotion()) return;
      var rect = art.getBoundingClientRect();
      var px = (event.clientX - rect.left) / rect.width - 0.5;
      var py = (event.clientY - rect.top) / rect.height - 0.5;
      deck.style.setProperty('--tilt-x', (-py * 7).toFixed(2) + 'deg');
      deck.style.setProperty('--tilt-y', (px * 9).toFixed(2) + 'deg');
    });

    art.addEventListener('pointerleave', function () {
      deck.style.setProperty('--tilt-x', '0deg');
      deck.style.setProperty('--tilt-y', '0deg');
    });
  }

  /* ---------------- Итоги ---------------- */

  function leaderText() {
    if (!game) return '';
    var max = Math.max.apply(null, game.perPlayer);
    if (!max) return 'В этот раз — без выполненных карточек.';
    var leaders = game.players.filter(function (_, index) {
      return game.perPlayer[index] === max;
    });
    if (leaders.length === 1) return 'Больше всех выполнил(а): ' + leaders[0] + '.';
    return 'Больше всех выполнили: ' + leaders.join(', ') + '.';
  }

  function durationSeconds() {
    if (!game || !game.endedAt) return 0;
    return Math.max(1, Math.round((game.endedAt - game.startedAt) / 1000));
  }

  function renderSummary() {
    if (!game) return;
    var rounds = game.completed + game.skipped;
    var seconds = durationSeconds();
    var minutes = Math.max(1, Math.round(seconds / 60));
    var tier = game.pack.LEVEL_BY_NUMBER[game.level] || game.pack.TIERS[0];
    var dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date());
    var leader = leaderText();

    var previewRounds = $('#preview-rounds');
    var previewDone = $('#preview-done');
    var previewSkipped = $('#preview-skipped');
    var previewTime = $('#preview-time');
    var previewLevel = $('#preview-level');
    var previewLeader = $('#preview-leader');
    var previewDate = $('#preview-date');
    var previewBadge = $('#preview-badge');
    var summaryLead = $('#summary-lead');
    var summaryLeader = $('#summary-leader');
    var summaryNote = $('#summary-note');

    if (previewBadge) previewBadge.textContent = game.mode === 'adult' ? '18+' : 'П/Д';

    if (previewRounds) previewRounds.textContent = String(rounds);
    if (previewDone) previewDone.textContent = String(game.completed);
    if (previewSkipped) previewSkipped.textContent = String(game.skipped);
    if (previewTime) previewTime.textContent = String(minutes);
    if (previewLevel) previewLevel.textContent = tier.label + ' · ' + (CATEGORY_LABELS[game.category] || 'Микс');
    if (previewLeader) previewLeader.textContent = leader;
    if (previewDate) previewDate.textContent = dateLabel;
    if (summaryLeader) summaryLeader.textContent = rounds
      ? 'Пропуск — тоже ответ. Без штрафов и проигравших.'
      : 'Вечер только начался. Всё впереди.';

    if (summaryLead) {
      summaryLead.textContent = game.stopReason === 'stopped'
        ? 'Вы остановились — и это часть правил.'
        : 'Спасибо, что играли по согласию.';
    }

    if (summaryNote) {
      if (game.stopReason === 'stopped') {
        summaryNote.hidden = false;
        summaryNote.textContent = 'Игра остановлена. Это нормально — границы важнее темпа.';
      } else {
        summaryNote.hidden = true;
        summaryNote.textContent = '';
      }
    }
  }

  function formatHistoryDate(iso) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date);
  }

  function loadHistory() {
    var history = loadJSON(STORAGE.history, []);
    if (!Array.isArray(history)) return [];
    return history.filter(function (entry) {
      return entry && typeof entry === 'object' && typeof entry.date === 'string';
    }).slice(0, 8);
  }

  function saveHistory() {
    if (!game || game.historySaved) return;
    var rounds = game.completed + game.skipped;
    if (!rounds) return;
    game.historySaved = true;
    var history = loadHistory();
    history.unshift({
      date: new Date().toISOString(),
      mode: game.mode,
      level: game.level,
      category: game.category,
      rounds: rounds,
      completed: game.completed,
      skipped: game.skipped,
      seconds: durationSeconds(),
      players: game.players.length
    });
    saveJSON(STORAGE.history, history.slice(0, 8));
    renderHistory();
  }

  function renderHistory() {
    var list = $('#safety-history');
    if (!list) return;
    var history = loadHistory();
    list.textContent = '';

    if (!history.length) {
      var empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = 'Пока нет записей. Сыграйте первый вечер.';
      list.appendChild(empty);
      return;
    }

    history.forEach(function (entry) {
      var item = document.createElement('li');
      item.className = 'history-item';

      var strong = document.createElement('strong');
      strong.textContent = formatHistoryDate(entry.date);

      var span = document.createElement('span');
      var historyPack = PACKS[entry.mode === 'classic' ? 'classic' : 'adult'];
      var tier = historyPack.LEVEL_BY_NUMBER[Number(entry.level)];
      var levelLabel = tier ? tier.label : 'Игра';
      var rounds = Number(entry.rounds) || 0;
      var completed = Number(entry.completed) || 0;
      span.textContent = levelLabel + ' · ' + rounds + ' ' + plural(rounds, ['раунд', 'раунда', 'раундов']) +
        ' · ' + completed + ' ' + plural(completed, ['выполнено', 'выполнено', 'выполнено']);

      item.appendChild(strong);
      item.appendChild(span);
      list.appendChild(item);
    });
  }

  function renderSafety() {
    var stopword = $('#safety-stopword');
    if (stopword) stopword.value = settings.stopWord;
    var sound = $('#safety-sound');
    if (sound) sound.checked = settings.sound;
    renderHistory();
  }

  /* ---------------- Canvas: карточка-итог ---------------- */

  function roundedRect(ctx, x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function fitText(ctx, text, maxWidth, startSize, fontTemplate) {
    var size = startSize;
    while (size > 14) {
      ctx.font = fontTemplate.replace('{size}', String(size));
      if (ctx.measureText(text).width <= maxWidth) return size;
      size -= 2;
    }
    ctx.font = fontTemplate.replace('{size}', String(size));
    return size;
  }

  function downloadSummary() {
    if (!game) return;
    var canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    var ctx = canvas.getContext('2d');
    if (!ctx) {
      showToast('Не удалось подготовить карточку.');
      return;
    }

    var rounds = game.completed + game.skipped;
    var seconds = durationSeconds();
    var minutes = Math.max(1, Math.round(seconds / 60));
    var tier = game.pack.LEVEL_BY_NUMBER[game.level] || game.pack.TIERS[0];
    var dateLabel = new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(new Date());
    var leader = leaderText();

    ctx.fillStyle = '#0B0B0F';
    ctx.fillRect(0, 0, 1080, 1350);

    var glow = ctx.createRadialGradient(930, 70, 0, 930, 70, 850);
    glow.addColorStop(0, 'rgba(122, 31, 61, 0.58)');
    glow.addColorStop(1, 'rgba(122, 31, 61, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1080, 900);

    var glow2 = ctx.createRadialGradient(70, 1290, 0, 70, 1290, 680);
    glow2.addColorStop(0, 'rgba(232, 176, 75, 0.10)');
    glow2.addColorStop(1, 'rgba(232, 176, 75, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 700, 1080, 650);

    roundedRect(ctx, 50, 50, 980, 1250, 42);
    ctx.strokeStyle = 'rgba(232, 176, 75, 0.42)';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundedRect(ctx, 68, 68, 944, 1214, 32);
    ctx.strokeStyle = 'rgba(232, 176, 75, 0.11)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#E8B04B';
    ctx.font = '30px Georgia, serif';
    ctx.fillText('П/Д', 104, 148);

    ctx.strokeStyle = 'rgba(232, 176, 75, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(948, 138, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#E8B04B';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(game.mode === 'adult' ? '18+' : 'П/Д', 948, 144);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#A49C92';
    ctx.font = '700 14px system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '5px';
    ctx.fillText('ИТОГ ВЕЧЕРА', 104, 224);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.fillStyle = '#F5F0E8';
    ctx.font = '92px Georgia, serif';
    ctx.fillText('Правда', 100, 330);

    ctx.fillStyle = '#E8B04B';
    ctx.font = 'italic 92px Georgia, serif';
    ctx.fillText('или действие', 100, 426);

    ctx.fillStyle = '#E8B04B';
    ctx.font = '700 17px system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
    ctx.fillText((tier.label + ' · ' + (CATEGORY_LABELS[game.category] || 'Микс')).toUpperCase(), 104, 482);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.strokeStyle = 'rgba(232, 176, 75, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(104, 520);
    ctx.lineTo(976, 520);
    ctx.stroke();

    var stats = [
      { value: rounds, label: 'РАУНДОВ' },
      { value: game.completed, label: 'ВЫПОЛНЕНО' },
      { value: game.skipped, label: 'ПРОПУЩЕНО' },
      { value: minutes, label: 'МИНУТ' }
    ];

    stats.forEach(function (stat, index) {
      var col = index % 2;
      var row = Math.floor(index / 2);
      var x = 100 + col * 452;
      var y = 552 + row * 178;
      roundedRect(ctx, x, y, 428, 154, 20);
      ctx.fillStyle = 'rgba(245, 240, 232, 0.035)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(232, 176, 75, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#F5F0E8';
      ctx.font = '58px Georgia, serif';
      ctx.fillText(String(stat.value), x + 28, y + 86);

      ctx.fillStyle = '#A49C92';
      ctx.font = '700 13px system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
      ctx.fillText(stat.label, x + 30, y + 120);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    });

    var leaderSize = fitText(ctx, leader, 872, 27, '{size}px system-ui, sans-serif');
    ctx.fillStyle = '#D8D1C7';
    ctx.font = leaderSize + 'px system-ui, sans-serif';
    ctx.fillText(leader, 104, 1002);

    ctx.strokeStyle = 'rgba(232, 176, 75, 0.24)';
    ctx.beginPath();
    ctx.moveTo(104, 1042);
    ctx.lineTo(976, 1042);
    ctx.stroke();

    ctx.fillStyle = '#F5F0E8';
    ctx.font = 'italic 38px Georgia, serif';
    ctx.fillText('Согласие важнее смелости.', 104, 1112);

    ctx.fillStyle = '#A49C92';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('Пропуск — тоже ответ. Без давления и штрафов.', 104, 1152);

    ctx.fillStyle = '#A49C92';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(dateLabel, 104, 1232);

    ctx.fillStyle = '#E8B04B';
    ctx.font = '700 13px system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
    ctx.fillText(game.mode === 'adult' ? 'ПРАВДА ИЛИ ДЕЙСТВИЕ · 18+' : 'ПРАВДА ИЛИ ДЕЙСТВИЕ', 612, 1232);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    canvas.toBlob(function (blob) {
      if (!blob) {
        showToast('Не удалось сохранить карточку.');
        return;
      }
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'pravda-ili-deystvie-itog.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      showToast('Карточка-итог сохранена.');
    }, 'image/png');
  }

  /* ---------------- Модальные окна и тосты ---------------- */

  function showToast(message) {
    var toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 2300);
  }

  function openModal(options) {
    if (!modal) return;
    if (modal.open) modal.close();
    var kicker = $('#modal-kicker');
    var title = $('#modal-title');
    var text = $('#modal-text');
    var cancel = $('#modal-cancel');
    var confirm = $('#modal-confirm');

    if (kicker) kicker.textContent = options.kicker || 'Подтверждение';
    if (title) title.textContent = options.title || '';
    if (text) text.textContent = options.text || '';
    if (cancel) {
      cancel.textContent = options.cancelLabel || 'Отмена';
      cancel.hidden = options.cancelLabel === null;
    }
    if (confirm) {
      confirm.textContent = options.confirmLabel || 'Продолжить';
      confirm.className = 'btn ' + (options.danger ? 'btn-wine' : 'btn-primary');
    }

    modalAction = typeof options.onConfirm === 'function' ? options.onConfirm : null;
    modal.showModal();
  }

  /* ---------------- События ---------------- */

  function bindAppEvents() {
    var modeToggle = $('#mode-toggle');
    if (modeToggle) {
      modeToggle.addEventListener('click', function () {
        requestMode(settings.mode === 'adult' ? 'classic' : 'adult');
      });
    }

    document.addEventListener('click', function (event) {
      var modeButton = event.target.closest('.mode-switch__btn[data-mode]');
      if (!modeButton) return;
      event.preventDefault();
      requestMode(modeButton.getAttribute('data-mode'));
    });

    document.addEventListener('click', function (event) {
      var trigger = event.target.closest('[data-go]');
      if (!trigger) return;
      event.preventDefault();
      var target = trigger.getAttribute('data-go');
      var level = trigger.getAttribute('data-level');
      navigate(target, level ? Number(level) : null);
    });

    var soundButton = $('#sound-button');
    if (soundButton) {
      soundButton.addEventListener('click', function () {
        setSound(!settings.sound);
        if (settings.sound) playSound('save');
      });
    }

    var setupForm = $('#setup-form');
    if (setupForm) {
      setupForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (!setupDraft) return;
        collectPlayerNames();
        var stopInput = $('#stop-word');
        if (stopInput) setupDraft.stopWord = stopInput.value;

        var consent = $('#consent');
        var error = $('#form-error');
        if (!consent || !consent.checked) {
          if (error) {
            error.hidden = false;
            error.classList.add('is-visible');
            window.setTimeout(function () { error.classList.remove('is-visible'); }, 400);
          }
          if (consent) consent.focus();
          return;
        }
        if (error) {
          error.hidden = true;
          error.classList.remove('is-visible');
        }

        settings = normalizeSettings({
          mode: setupDraft.mode,
          level: setupDraft.level,
          category: setupDraft.category,
          timer: setupDraft.timer,
          sound: setupDraft.sound,
          stopWord: setupDraft.stopWord,
          playerCount: setupDraft.count,
          names: setupDraft.names
        });
        saveJSON(STORAGE.settings, settings);
        applySoundUI();
        startGame(settings);
      });

      setupForm.addEventListener('change', function (event) {
        var input = event.target;
        if (!setupDraft) return;
        if (input.name === 'level') {
          setupDraft.level = Number(input.value);
          updateAside();
        } else if (input.name === 'category') {
          setupDraft.category = input.value;
          updateAside();
        } else if (input.name === 'timer') {
          setupDraft.timer = Number(input.value);
          updateAside();
        } else if (input.id === 'setup-sound') {
          setSound(input.checked);
        }
      });
    }

    var stopInput = $('#stop-word');
    if (stopInput) {
      stopInput.addEventListener('input', function () {
        if (!setupDraft) return;
        setupDraft.stopWord = stopInput.value;
        updateAside();
      });
    }

    var minus = $('#players-minus');
    var plus = $('#players-plus');
    if (minus) {
      minus.addEventListener('click', function () {
        if (!setupDraft) return;
        setPlayerCount(setupDraft.count - 1);
      });
    }
    if (plus) {
      plus.addEventListener('click', function () {
        if (!setupDraft) return;
        setPlayerCount(setupDraft.count + 1);
      });
    }

    var done = $('#btn-done');
    var skip = $('#btn-skip');
    var swap = $('#btn-swap');
    if (done) done.addEventListener('click', function () { resolveCard('done'); });
    if (skip) skip.addEventListener('click', function () { resolveCard('skip'); });
    if (swap) swap.addEventListener('click', swapCard);

    var choiceTruth = $('#choice-truth');
    var choiceDare = $('#choice-dare');
    if (choiceTruth) choiceTruth.addEventListener('click', function () { chooseType('truth'); });
    if (choiceDare) choiceDare.addEventListener('click', function () { chooseType('dare'); });

    var gameStop = $('#game-stop');
    if (gameStop) {
      gameStop.addEventListener('click', function () { stopGame('stopped'); });
    }

    var gameSafety = $('#game-safety');
    if (gameSafety) {
      gameSafety.addEventListener('click', function () {
        var stopword = $('#modal-stopword');
        if (stopword) stopword.textContent = game ? game.stopWord : settings.stopWord;
        if (safetyDialog) safetyDialog.showModal();
      });
    }

    var safetyContinue = $('#safety-continue');
    if (safetyContinue && safetyDialog) {
      safetyContinue.addEventListener('click', function () { safetyDialog.close(); });
    }

    var safetyStop = $('#safety-stop');
    if (safetyStop) {
      safetyStop.addEventListener('click', function () {
        if (safetyDialog && safetyDialog.open) safetyDialog.close();
        stopGame('stopped');
      });
    }

    if (safetyDialog) {
      safetyDialog.addEventListener('click', function (event) {
        if (event.target === safetyDialog) safetyDialog.close();
      });
    }

    var modalCancel = $('#modal-cancel');
    if (modalCancel && modal) {
      modalCancel.addEventListener('click', function () { modal.close(); });
    }

    var modalConfirm = $('#modal-confirm');
    if (modalConfirm && modal) {
      modalConfirm.addEventListener('click', function () {
        var action = modalAction;
        modalAction = null;
        modal.close();
        if (action) action();
      });
    }

    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) modal.close();
      });
    }

    var safetyForm = $('#safety-form');
    if (safetyForm) {
      safetyForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var input = $('#safety-stopword');
        settings.stopWord = input && input.value.trim() ? input.value.trim().slice(0, 24) : 'Стоп';
        saveJSON(STORAGE.settings, settings);
        if (game && game.active) {
          game.stopWord = settings.stopWord;
          var cardStopword = $('#card-stopword');
          if (cardStopword) cardStopword.textContent = game.stopWord;
        }
        if (setupDraft) setupDraft.stopWord = settings.stopWord;
        renderSafety();
        playSound('save');
        showToast('Стоп-слово сохранено.');
      });
    }

    var safetySound = $('#safety-sound');
    if (safetySound) {
      safetySound.addEventListener('change', function () {
        setSound(safetySound.checked);
      });
    }

    var deleteButton = $('#delete-data');
    if (deleteButton) {
      deleteButton.addEventListener('click', function () {
        openModal({
          kicker: 'Данные',
          title: 'Удалить всё?',
          text: 'Возрастная отметка, настройки, имена и история вечеров будут удалены из этого браузера. Игра начнётся с возрастного гейта.',
          confirmLabel: 'Удалить данные',
          danger: true,
          onConfirm: function () {
            safeRemove(STORAGE.age);
            safeRemove(STORAGE.settings);
            safeRemove(STORAGE.history);
            window.location.reload();
          }
        });
      });
    }

    var playAgain = $('#play-again');
    if (playAgain) {
      playAgain.addEventListener('click', function () {
        openSetup(null);
      });
    }

    var download = $('#download-card');
    if (download) {
      download.addEventListener('click', downloadSummary);
    }

    bindSwipe();
    bindHeroTilt();

    document.addEventListener('keydown', function (event) {
      if (currentScreen !== 'game' || !game || !game.active) return;
      if (document.querySelector('dialog[open]')) return;
      var tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (game.choosing) {
        if (event.key === '1' || event.key === 'ArrowLeft') {
          event.preventDefault();
          chooseType('truth');
        } else if (event.key === '2' || event.key === 'ArrowRight') {
          event.preventDefault();
          chooseType('dare');
        }
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        resolveCard('done');
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        resolveCard('skip');
      }
    });
  }

  /* ---------------- Старт ---------------- */

  bindAgeEvents();
  bootAge();
})();
