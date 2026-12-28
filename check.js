// Run from the browser console on the app's page: await import('./check.js')
import { parseTrack, describe, parseBackup, parseLesson, nextReview } from './tracks.js';
import { parseUnit, parseProgress, choices, greekChoices, tiles, gapWords, wordsOf, streak, talkMode, isRight, missedWords, strength, weakSpots, lastDays, remember } from './exercises.js';

function same(actual, expected) {
  const [a, e] = [actual, expected].map(value => JSON.stringify(value));
  if (a !== e) throw new Error(`Expected ${e}, got ${a}`);
}
function refuses(parse, text) {
  try { parse(text); } catch { return; }
  throw new Error(`Accepted a bad file: ${text}`);
}

same(parseTrack('Greek Foundation CD2-03.mp3'), { id: '1-02-03', label: 'Foundation · CD 2 · Track 3' });
same(parseTrack('greek advanced cd4-12.MP3').id, '2-04-12');
for (const name of ['song.mp3', '.DS_Store', 'Greek Foundation CD2-03 2.mp3', 'Greek Foundation CD2-03.txt'])
  same(parseTrack(name), null);
same(describe('2-01-10'), { course: 'Advanced', cd: 1, track: 10 });

same(['Greek Advanced CD1-01.mp3', 'Greek Foundation CD1-10.mp3', 'Greek Foundation CD1-02.mp3', 'Greek Foundation CD8-01.mp3']
  .map(name => parseTrack(name).id).sort(), ['1-01-02', '1-01-10', '1-08-01', '2-01-01']);

const good = {
  app: 'greek-player', version: 1, finished: ['1-01-01'], place: { id: '1-01-02', time: 12.5 },
  review: { '1-01-02/440': { step: 0, due: '2027-01-01' } },
};
same(parseBackup(JSON.stringify(good)), good);
same(parseBackup(JSON.stringify({ ...good, place: null })).place, null);
same(parseBackup(JSON.stringify({ ...good, review: undefined })).review, {}); // backups made before lessons existed
for (const bad of [{ app: 'other' }, { version: 2 }, { finished: 'all' }, { finished: ['x'] },
  { place: { id: 'x', time: 1 } }, { place: { id: '1-01-02', time: -1 } }, { place: { id: '1-01-02' } }, { place: undefined },
  { review: [] }, { review: { x: { step: 0, due: '2027-01-01' } } }, { review: { '1-01-02/440': { step: 3, due: '2027-01-01' } } },
  { review: { '1-01-02/440': { step: 0, due: 'soon' } } }, { review: { '1-01-02/440': null } }])
  refuses(parseBackup, JSON.stringify({ ...good, ...bad }));
for (const text of ['', 'null', '[]', 'not json']) { refuses(parseBackup, text); refuses(parseLesson, text); }

const item = { key: 10, ask: 1, stop: 2, reply: 4, end: 6, en: 'Yes', el: 'Ναι' };
const lesson = tracks => JSON.stringify({ app: 'greek-player', kind: 'lesson', version: 1, tracks });
same(parseLesson(lesson({ '1-01-02': [item] })), { '1-01-02': [item] });
for (const bad of [{ stop: 5 }, { ask: -1 }, { end: 3 }, { en: 5 }, { key: 'a' }])
  refuses(parseLesson, lesson({ '1-01-02': [{ ...item, ...bad }] }));
refuses(parseLesson, lesson({ x: [item] }));
refuses(parseLesson, JSON.stringify(good));

same(nextReview(2, false, '2026-12-31'), { step: 0, due: '2027-01-01' });
same(nextReview(0, true, '2026-12-28'), { step: 1, due: '2026-12-31' });
same(nextReview(1, true, '2026-12-28'), { step: 2, due: '2027-01-04' });
same(nextReview(2, true, '2026-12-28'), null);

const unit = {
  app: 'greek-player', kind: 'unit', version: 1, id: 't', title: 'Test',
  words: { 'γάτα': 'gáta', 'σκύλος': 'skílos', 'μια': 'mia', 'ένας': 'énas', 'και': 'ke' },
  phrases: { a: { el: 'Μια γάτα;', en: 'A cat?' }, b: { el: 'ένας σκύλος', en: 'a dog' }, c: { el: 'γάτα και σκύλος', en: 'cat and dog' }, d: { el: 'σκύλος', en: 'dog' } },
  lessons: [{ title: 'One', steps: [{ type: 'new', id: 'a' }, { type: 'gap', id: 'a', word: 'γάτα' }, { type: 'match', ids: ['a', 'b'] }] },
    { title: 'Two', steps: [{ type: 'choose', id: 'c' }, { type: 'say', id: 'd' }] }],
};
same(parseUnit(JSON.stringify(unit)), { ...unit, talks: [], topics: [], mission: null });
const talk = { title: 'Talk', lesson: 0, audio: 'AAAA', items: [{ key: 1, ask: 0, stop: 1, reply: 2, end: 3, en: 'a dog', el: 'ένας σκύλος' }] };
const topics = [{ name: 'and', words: ['και'], tip: 'x' }];
same(parseUnit(JSON.stringify({ ...unit, talks: [talk], topics })).talks, [talk]);
for (const bad of [{ talks: [{ ...talk, lesson: 9 }] }, { talks: [{ ...talk, items: [] }] }, { talks: [{ ...talk, audio: 5 }] },
  { talks: [{ ...talk, items: [{ ...talk.items[0], stop: 5 }] }] }, { talks: [{ ...talk, items: [{ ...talk.items[0], el: 'ψωμί' }] }] },
  { talks: {} }, { topics: [{ name: 'x' }] }])
  refuses(parseUnit, JSON.stringify({ ...unit, ...bad }));
for (const bad of [{ kind: 'lesson' }, { words: {} }, { lessons: [] }, { lessons: [{ title: 'x', steps: [] }] },
  { lessons: [{ title: 'x', steps: [{ type: 'fly', id: 'a' }] }] }, { lessons: [{ title: 'x', steps: [{ type: 'say', id: 'z' }] }] },
  { lessons: [{ title: 'x', steps: [{ type: 'gap', id: 'a', word: 'και' }] }] }, { phrases: { ...unit.phrases, a: { el: 'Μια' } } }])
  refuses(parseUnit, JSON.stringify({ ...unit, ...bad }));
for (const text of ['', 'null', '[]']) refuses(parseUnit, text);
same(wordsOf('Μια γάτα;'), ['μια', 'γάτα']);
same(choices(unit, 0, 'a').sort(), ['A cat?', 'a dog']); // lesson two's phrases aren't known yet
same(choices(unit, 1, 'c').length, 3);
same(choices(unit, 1, 'c').includes('cat and dog'), true);
same(tiles(unit, 0, 'Μια γάτα;').sort(), ['γάτα', 'μια', 'ένας', 'σκύλος'].sort());
same(gapWords(unit, 0, { id: 'a', word: 'γάτα' }).sort(), ['γάτα', 'ένας', 'σκύλος'].sort());
const people = { phrases: { a: { el: 'Αυτός είναι' }, b: { el: 'Αυτή είναι' }, c: { el: 'Είναι' } }, lessons: [{ steps: [{ ids: ['a', 'b', 'c'] }] }] };
same(tiles(people, 0, 'Είναι'), ['είναι']); // “he is” can be written with or without αυτός
same(tiles(people, 0, 'Αυτός είναι').sort(), ['αυτός', 'αυτή', 'είναι'].sort());
const line = { el: 'Μια γάτα', en: 'A cat' };
const mission = { title: 'x', scene: 'x', turns: [{ ...line, waiter: line, task: 'x', also: ['γάτα'] }] };
same(parseUnit(JSON.stringify({ ...unit, mission })).mission, mission);
for (const bad of [{}, { ...mission, turns: [] }, { ...mission, who: 5 }, { ...mission, turns: [{ ...mission.turns[0], waiter: null }] }, { ...mission, turns: [{ ...mission.turns[0], also: 'γάτα' }] }])
  refuses(parseUnit, JSON.stringify({ ...unit, mission: bad }));
const cat = { el: 'Μια γάτα, παρακαλώ.', also: ['Γάτα'] };
same([['μια', 'γάτα', 'παρακαλώ'], ['παρακαλώ', 'μια', 'γάτα'], ['γάτα'], ['γάτα', 'παρακαλώ']].map(given => isRight(given, cat)), [true, true, true, true]);
same([['μια', 'γάτα'], ['γάτα', 'μια', 'παρακαλώ'], [], ['παρακαλώ']].map(given => isRight(given, cat)), [false, false, false, false]);
const said = ['Μια γάτα;', 'Εγώ μια γάτα.', 'ένας σκύλος'].map(el => ({ el, en: el }));
same(greekChoices(unit, 1, said, said[0]).includes('Εγώ μια γάτα.'), false); // that would be right too
same(greekChoices(unit, 1, said, said[0]).length, 3);
same([0, 1, 2, 3].map(i => talkMode([{ el: 'μια γάτα' }, { el: 'ένας σκύλος' }, { el: 'γάτα' }, { el: 'Γάτα;' }], i)), ['build', 'say', 'pick', 'say']);
same(missedWords(['δεν', 'το', 'θέλω'], ['δεν', 'θέλω']), ['το']);
same(missedWords(['δεν', 'το', 'θέλω'], ['το', 'δεν', 'θέλω']), ['δεν', 'το']);
same(missedWords(['ένα'], ['ένα', 'και']), []);
same(remember([1, 1, 0], true, 3), [1, 0, 1]);
same([undefined, [1, 1, 1], [0, 1, 1, 1, 1], [1, 1, 1, 1, 0]].map(strength), ['new', 'learning', 'strong', 'learning']);
same(weakSpots(topics, { 'και': [1, 0, 0] }).map(({ right, total }) => [right, total]), [[1, 3]]);
same(weakSpots(topics, { 'και': [1, 0] }), []);
same(weakSpots(topics, {}), []);
same(lastDays('2027-01-01', 3), ['2026-12-30', '2026-12-31', '2027-01-01']);
same(streak({}, '2027-01-01'), 0);
same(streak({ '2026-12-31': 5, '2026-12-30': 5, '2026-12-28': 5 }, '2027-01-01'), 2);
same(streak({ '2027-01-01': 1, '2026-12-31': 5 }, '2027-01-01'), 2);

const saved = { done: ['1/0'], scores: { '1/0': 80 }, days: { '2026-12-31': 2.5 }, review: { '1/0/3': { step: 0, due: '2027-01-01' } }, words: { 'και': [1, 0] }, skills: { build: [1] } };
const backup = progress => JSON.stringify({ app: 'greek-player', kind: 'progress', version: 1, progress });
same(parseProgress(backup({ ...saved, extra: 1 })), saved);
for (const bad of [{ done: 'x' }, { done: [1] }, { scores: { a: 'x' } }, { days: null }, { review: { a: { step: 5, due: '2027-01-01' } } }, { review: { a: null } }, { words: { a: [2] } }, { skills: [] }])
  refuses(parseProgress, backup({ ...saved, ...bad }));
for (const text of ['', 'null', '[]', JSON.stringify(good)]) refuses(parseProgress, text);

export default 'All checks passed';
