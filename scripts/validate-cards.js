'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const errors = [];

function loadPack(file, globalName) {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
  const pack = sandbox.window[globalName];
  if (!pack) {
    errors.push(`${file}: не найден window.${globalName}`);
    return null;
  }
  return pack;
}

const banned = [
  /порно/i,
  /секс(?!уальн)/i,
  /оргазм/i,
  /насили/i,
  /изнасил/i,
  /несовершеннолет/i,
  /школьниц/i,
  /подрост/i,
  /принужд/i,
  /алкогол/i,
  /вождени/i,
  /изнасилован/i,
  /обнаж[её]н/i
];

const packs = [
  { key: 'adult', title: 'Версия 18+', pack: loadPack('cards.js', 'TOD_CONTENT') },
  { key: 'classic', title: 'Обычная версия', pack: loadPack('cards-classic.js', 'TOD_CLASSIC') }
];

const summary = [];

for (const { key, title, pack } of packs) {
  if (!pack) continue;

  const { TIERS, CARDS } = pack;

  if (!Array.isArray(TIERS) || TIERS.length !== 4) {
    errors.push(`${title}: ожидается 4 уровня интенсивности.`);
  }
  if (!Array.isArray(CARDS) || CARDS.length !== 200) {
    errors.push(`${title}: ожидается 200 карточек, найдено: ${Array.isArray(CARDS) ? CARDS.length : 0}.`);
  }

  const ids = new Set();
  const texts = new Set();
  const counts = {};

  for (const card of CARDS || []) {
    if (!/^(classic-)?[a-z]+-(truth|dare)-\d{2}$/.test(card.id)) errors.push(`${title}: некорректный id ${card.id}`);
    if (ids.has(card.id)) errors.push(`${title}: дублирующийся id ${card.id}`);
    ids.add(card.id);

    if (card.type !== 'truth' && card.type !== 'dare') errors.push(`${title}: некорректный type у ${card.id}`);
    if (![1, 2, 3, 4].includes(card.level)) errors.push(`${title}: некорректный level у ${card.id}`);
    if (typeof card.category !== 'string' || !card.category) errors.push(`${title}: нет category у ${card.id}`);
    if (typeof card.text !== 'string' || card.text.trim().length < 10) errors.push(`${title}: слишком короткий текст у ${card.id}`);
    if (!Array.isArray(card.tags) || card.tags.length === 0) errors.push(`${title}: нет tags у ${card.id}`);

    if (texts.has(card.text)) errors.push(`${title}: повтор текста ${card.id}`);
    texts.add(card.text);

    const countKey = `${card.level}:${card.type}`;
    counts[countKey] = (counts[countKey] || 0) + 1;
  }

  for (let level = 1; level <= 4; level += 1) {
    for (const type of ['truth', 'dare']) {
      const count = counts[`${level}:${type}`] || 0;
      if (count !== 25) errors.push(`${title}: уровень ${level}, ${type} — ожидается 25 карточек, найдено ${count}.`);
    }
  }

  for (const card of CARDS || []) {
    for (const pattern of banned) {
      if (pattern.test(card.text)) errors.push(`${title}: контент-фильтр — ${card.id}: «${card.text}» (${pattern})`);
    }
    if (card.text.length > 150) errors.push(`${title}: длинный текст (${card.text.length}) — ${card.id}`);
  }

  summary.push(`${title}: ${CARDS.length} карточек, ${TIERS.length} уровня, по 25 «правд» и 25 «действий» на уровень`);
}

if (errors.length) {
  console.error('Проверка карточек не пройдена:');
  errors.forEach((error) => console.error(' - ' + error));
  process.exit(1);
}

summary.forEach((line) => console.log('OK — ' + line));
console.log('Контент-фильтр: запрещённая лексика не найдена.');
