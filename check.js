// Run from the browser console on the app's page: await import('./check.js')
import { parseTrack, describe, parseBackup, parseLesson, nextReview } from './tracks.js';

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

export default 'All checks passed';
