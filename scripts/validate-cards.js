'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const file = path.join(__dirname, '..', 'cards.js');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'cards.js' });

const { TIERS, CARDS } = sandbox.window.TOD_CONTENT;
const errors = [];

if (!Array.isArray(TIERS) || TIERS.length !== 4) {
  errors.push('Ожидается 4 уровня интенсивности.');
}
if (!Array.isArray(CARDS) || CARDS.length !== 200) {
  errors.push(`Ожидается 200 карточек, найдено: ${Array.isArray(CARDS) ? CARDS.length : 0}.`);
}

const ids = new Set();
const texts = new Set();
const counts = {};

for (const card of CARDS || []) {
  if (!/^[a-z]+-(truth|dare)-\d{2}$/.test(card.id)) errors.push(`Некорректный id: ${card.id}`);
  if (ids.has(card.id)) errors.push(`Дублирующийся id: ${card.id}`);
  ids.add(card.id);

  if (card.type !== 'truth' && card.type !== 'dare') errors.push(`Некорректный type у ${card.id}`);
  if (![1, 2, 3, 4].includes(card.level)) errors.push(`Некорректный level у ${card.id}`);
  if (typeof card.category !== 'string' || !card.category) errors.push(`Нет category у ${card.id}`);
  if (typeof card.text !== 'string' || card.text.trim().length < 10) errors.push(`Слишком короткий текст у ${card.id}`);
  if (!Array.isArray(card.tags) || card.tags.length === 0) errors.push(`Нет tags у ${card.id}`);

  if (texts.has(card.text)) errors.push(`Повтор текста: ${card.id}`);
  texts.add(card.text);

  const key = `${card.level}:${card.type}`;
  counts[key] = (counts[key] || 0) + 1;
}

for (let level = 1; level <= 4; level += 1) {
  for (const type of ['truth', 'dare']) {
    const count = counts[`${level}:${type}`] || 0;
    if (count !== 25) errors.push(`Уровень ${level}, ${type}: ожидается 25 карточек, найдено ${count}.`);
  }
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

for (const card of CARDS || []) {
  for (const pattern of banned) {
    if (pattern.test(card.text)) errors.push(`Контент-фильтр: ${card.id} — «${card.text}» (${pattern})`);
  }
  if (card.text.length > 150) errors.push(`Длинный текст (${card.text.length}): ${card.id}`);
}

if (errors.length) {
  console.error('Проверка карточек не пройдена:');
  errors.forEach((error) => console.error(' - ' + error));
  process.exit(1);
}

console.log(`OK: ${CARDS.length} карточек, ${TIERS.length} уровня, по 25 «правд» и 25 «действий» на уровень.`);
console.log('Контент-фильтр: запрещённая лексика не найдена.');
