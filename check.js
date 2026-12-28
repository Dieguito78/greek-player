// Run from the browser console on the app's page: await import('./check.js')
import { parseTrack, describe, parseBackup } from './tracks.js';

function same(actual, expected) {
  const [a, e] = [actual, expected].map(value => JSON.stringify(value));
  if (a !== e) throw new Error(`Expected ${e}, got ${a}`);
}
function refuses(text) {
  try { parseBackup(text); } catch { return; }
  throw new Error(`Accepted a bad backup: ${text}`);
}

same(parseTrack('Greek Foundation CD2-03.mp3'), { id: '1-02-03', label: 'Foundation · CD 2 · Track 3' });
same(parseTrack('greek advanced cd4-12.MP3').id, '2-04-12');
for (const name of ['song.mp3', '.DS_Store', 'Greek Foundation CD2-03 2.mp3', 'Greek Foundation CD2-03.txt'])
  same(parseTrack(name), null);
same(describe('2-01-10'), { course: 'Advanced', cd: 1, track: 10 });

same(['Greek Advanced CD1-01.mp3', 'Greek Foundation CD1-10.mp3', 'Greek Foundation CD1-02.mp3', 'Greek Foundation CD8-01.mp3']
  .map(name => parseTrack(name).id).sort(), ['1-01-02', '1-01-10', '1-08-01', '2-01-01']);

const good = { app: 'greek-player', version: 1, finished: ['1-01-01'], place: { id: '1-01-02', time: 12.5 } };
same(parseBackup(JSON.stringify(good)), good);
same(parseBackup(JSON.stringify({ ...good, place: null })).place, null);
for (const bad of [{ app: 'other' }, { version: 2 }, { finished: 'all' }, { finished: ['x'] },
  { place: { id: 'x', time: 1 } }, { place: { id: '1-01-02', time: -1 } }, { place: { id: '1-01-02' } }, { place: undefined }])
  refuses(JSON.stringify({ ...good, ...bad }));
for (const text of ['', 'null', '[]', 'not json']) refuses(text);

export default 'All checks passed';
