const COURSES = ['Foundation', 'Advanced'];
const ID = /^[12]-\d\d-\d\d$/;

// Zero-padded ids, so sorting them as text gives course order.
export function parseTrack(filename) {
  const match = /^Greek (Foundation|Advanced) CD(\d{1,2})-(\d{1,2})\.mp3$/i.exec(filename);
  if (!match) return null;
  const course = COURSES.findIndex(name => name.toLowerCase() === match[1].toLowerCase()) + 1;
  const id = [course, match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-');
  const { cd, track } = describe(id);
  return { id, label: `${COURSES[course - 1]} · CD ${cd} · Track ${track}` };
}

export function describe(id) {
  const [course, cd, track] = id.split('-').map(Number);
  return { course: COURSES[course - 1], cd, track };
}

export function parseBackup(text) {
  const data = JSON.parse(text);
  const { app, version, finished, place } = data ?? {};
  const isId = id => typeof id === 'string' && ID.test(id);
  const placeOk = place === null || (isId(place?.id) && Number.isFinite(place.time) && place.time >= 0);
  if (app !== 'greek-player' || version !== 1 || !Array.isArray(finished) || !finished.every(isId) || !placeOk)
    throw new Error('Not a Greek player backup');
  return { app, version, finished, place: place && { id: place.id, time: place.time } };
}
