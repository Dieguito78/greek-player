const COURSES = ['Foundation', 'Advanced'];
const ID = /^[12]-\d\d-\d\d$/;
const REVIEW_ID = /^[12]-\d\d-\d\d\/\d+$/;
const REVIEW_DAYS = [1, 3, 7]; // days until a missed question returns; after the last one it's done

const isId = id => typeof id === 'string' && ID.test(id);
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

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
  const { app, version, finished, place, review = {} } = data ?? {};
  const placeOk = place === null || (isId(place?.id) && Number.isFinite(place.time) && place.time >= 0);
  const reviewOk = isObject(review) && Object.entries(review).every(([id, entry]) =>
    REVIEW_ID.test(id) && Number.isInteger(entry?.step) && entry.step >= 0 && entry.step < REVIEW_DAYS.length
    && /^\d{4}-\d\d-\d\d$/.test(entry.due));
  if (app !== 'greek-player' || version !== 1 || !Array.isArray(finished) || !finished.every(isId) || !placeOk || !reviewOk)
    throw new Error('Not a Greek player backup');
  return { app, version, finished, place: place && { id: place.id, time: place.time }, review };
}

// A lesson file: for each track, when each question starts and stops, and when its answer starts and ends.
export function parseLesson(text) {
  const data = JSON.parse(text);
  const good = item => Number.isInteger(item?.key) && typeof item.en === 'string' && typeof item.el === 'string'
    && [item.ask, item.stop, item.reply, item.end].every(Number.isFinite)
    && 0 <= item.ask && item.ask < item.stop && item.stop < item.reply && item.reply < item.end;
  if (data?.app !== 'greek-player' || data.kind !== 'lesson' || data.version !== 1 || !isObject(data.tracks)
    || !Object.entries(data.tracks).every(([id, items]) => isId(id) && Array.isArray(items) && items.every(good)))
    throw new Error('Not a Greek lesson file');
  return data.tracks;
}

// When a question comes back, or null once it has been remembered often enough.
export function nextReview(step, gotIt, today) {
  const next = gotIt ? step + 1 : 0;
  if (next >= REVIEW_DAYS.length) return null;
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + REVIEW_DAYS[next]);
  return { step: next, due: date.toISOString().slice(0, 10) };
}
