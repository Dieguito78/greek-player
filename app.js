import { parseTrack, describe, parseBackup, parseLesson, nextReview } from './tracks.js';

const KEY = 'greek-player';
const LESSONS_KEY = 'greek-player-lessons';
const $ = id => document.getElementById(id);
const audio = $('audio');
const say = text => { $('status').textContent = text; };
const label = id => { const { course, cd, track } = describe(id); return `${course} · CD ${cd} · Track ${track}`; };
const today = () => new Date().toLocaleDateString('sv'); // sv gives YYYY-MM-DD

// ---- Recordings (IndexedDB) ----

// Opens a new connection each time: iOS can drop a held one while the app is in the background.
async function withTracks(mode, action) {
  const db = await new Promise((ok, fail) => {
    const request = indexedDB.open(KEY, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('tracks');
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  try {
    return await new Promise((ok, fail) => {
      const transaction = db.transaction('tracks', mode);
      const request = action(transaction.objectStore('tracks'));
      // Wait for the whole transaction: a full phone can fail it after the request succeeds.
      transaction.oncomplete = () => ok(request.result);
      transaction.onabort = () => fail(transaction.error ?? new Error('Storage failed'));
    });
  } finally { db.close(); }
}
const savedIds = () => withTracks('readonly', store => store.getAllKeys());
const readTrack = async id => ({ id, blob: await withTracks('readonly', store => store.get(id)) });

// ---- Lessons and progress (localStorage) ----

let lessons = {};
try { lessons = JSON.parse(localStorage.getItem(LESSONS_KEY)) ?? {}; } catch { /* add the lesson file again */ }

let progress = { app: KEY, version: 1, finished: [], place: null, review: {} };
try { progress = parseBackup(localStorage.getItem(KEY)); } catch { /* first visit */ }

function saveProgress() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); }
  catch { say('Could not save your progress. Your phone may be full.'); }
}
function savePlace() {
  if (!ready || queue) return;
  // Mid-question, come back to the start of the question.
  const time = phase === 'ask' || phase === 'answer' ? items[index].ask : audio.currentTime;
  progress.place = { id: current, time };
  saveProgress();
}
function setFinished(id, finished) {
  progress.finished = progress.finished.filter(other => other !== id);
  if (finished) progress.finished.push(id);
  saveProgress();
  refresh();
}

// ---- List ----

let ids = [];

function buildList() {
  const groups = new Map();
  for (const id of ids) {
    const group = id.slice(0, 4);
    groups.set(group, [...(groups.get(group) ?? []), id]);
  }
  const openGroup = (current ?? ids[0])?.slice(0, 4);
  const parts = [];
  let course;
  for (const [group, members] of groups) {
    const info = describe(members[0]);
    if (info.course !== course) {
      course = info.course;
      const heading = document.createElement('h2');
      heading.textContent = course;
      parts.push(heading);
    }
    const details = document.createElement('details');
    details.open = group === openGroup;
    const summary = document.createElement('summary');
    summary.textContent = `CD ${info.cd}`;
    const list = document.createElement('ul');
    for (const id of members) {
      const row = document.createElement('li');
      const track = document.createElement('button');
      track.className = 'track';
      track.dataset.id = id;
      const questions = lessons[id]?.length;
      track.textContent = `Track ${describe(id).track}${questions ? ` · ${questions} questions` : ''}`;
      track.onclick = () => play(id);
      const done = document.createElement('button');
      done.className = 'done';
      done.dataset.done = id;
      done.setAttribute('aria-label', `${label(id)} finished`);
      done.onclick = () => setFinished(id, !progress.finished.includes(id));
      row.append(track, done);
      list.append(row);
    }
    details.append(summary, list);
    parts.push(details);
  }
  $('tracks').replaceChildren(...parts);
  refresh();
}

function refresh() {
  for (const button of document.querySelectorAll('[data-id]'))
    button.setAttribute('aria-current', button.dataset.id === current);
  for (const button of document.querySelectorAll('[data-done]'))
    button.setAttribute('aria-pressed', progress.finished.includes(button.dataset.done));
  const finished = ids.filter(id => progress.finished.includes(id)).length;
  $('count').textContent = ids.length
    ? `${finished} of ${ids.length} finished`
    : 'Tap “Add files”, then choose your MP3s and the lesson file from iCloud Drive.';
  $('practise').hidden = !queue && !items.length;
  $('practise').textContent = queue ? 'Stop' : `Practise these ${items.length} questions, no lecture`;
  const due = dueReviews().length;
  $('review').hidden = !due || queue !== null;
  $('review').textContent = `Review ${due} missed ${due === 1 ? 'question' : 'questions'}`;
}

// ---- Playback ----

let current = null, next = null, url = null, wanted = null;
let ready = false; // false until the saved second is restored, so loading can't overwrite it

const problem = error => { if (error.name !== 'AbortError') say(`Could not play this track: ${error.message}`); };

function start(track, time = 0) {
  if (url) URL.revokeObjectURL(url);
  ready = moving = false;
  wanted = current = track.id;
  items = lessons[current] ?? [];
  url = URL.createObjectURL(track.blob);
  audio.onloadedmetadata = () => { jump(time); ready = true; };
  audio.src = url;
  findQuestion(time);
  $('now').textContent = label(current);
  $('back').disabled = $('toggle').disabled = false;
  if ('mediaSession' in navigator)
    navigator.mediaSession.metadata = new MediaMetadata({
      title: label(current), artist: 'Greek', artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
  prepareNext();
  refresh();
}

const following = () => ids[ids.indexOf(current) + 1];

// Fetched early, so nothing has to load when a track ends on a locked phone.
async function prepareNext() {
  next = null;
  const id = following(), after = current;
  if (!id) return;
  try {
    const track = await readTrack(id);
    if (current === after) next = track;
  } catch { /* the ended handler reads it again */ }
}

async function load(id, time) {
  wanted = id;
  const track = await readTrack(id);
  if (wanted !== id) return false; // another track was tapped meanwhile
  start(track, time);
  return true;
}
async function play(id) {
  queue = null;
  try { if (await load(id)) await audio.play(); } catch (error) { problem(error); }
}

// Opens the saved place without playing. If its recording isn't here yet, the place is left alone.
async function openPlace() {
  const { place } = progress;
  if (place && ids.includes(place.id)) await load(place.id, place.time);
  else if (!place && ids.length) await load(ids[0]);
}

// ---- Speaking lesson ----
// listen: playing up to the next question's pause. ask: stopped, your turn to speak.
// answer: playing the reply. mark: stopped, did you get it?

let items = [], index = 0, phase = 'listen';
let target = null; // where the app itself last moved to, to tell that apart from you moving the slider
let moving = false;
let queue = null; // questions left in a review or practice, or null outside one

function findQuestion(time) {
  phase = 'listen';
  index = items.findIndex(item => item.stop > time);
  if (index < 0) index = items.length;
  render();
}
function jump(time) {
  target = time;
  audio.currentTime = time;
}

function render() {
  const item = items[index];
  const waiting = phase === 'ask' || phase === 'mark';
  $('card').hidden = !current;
  $('skip').hidden = !item || phase !== 'listen' || queue !== null;
  if (!item) {
    $('step').textContent = items.length ? 'No more questions in this track' : 'No exercises here yet';
    $('english').textContent = items.length || Object.keys(lessons).length ? ''
      : 'The lesson file is missing. Tap “Add files” and choose greek-cd1-lesson.json, in the Greek Foundation CD1 folder in iCloud Drive.';
    $('greek').textContent = '';
  } else {
    $('step').textContent = {
      listen: queue ? `Listen to the question · ${queue.length} more after this` : `Question ${index + 1} of ${items.length} is coming up`,
      ask: 'Your turn: say it aloud in Greek',
      answer: 'Listen and compare',
      mark: 'Did you say it right?',
    }[phase];
    $('english').textContent = phase === 'listen' && !queue
      ? 'The teacher explains, then asks you. The sound stops by itself so you can answer.' : item.en;
    $('greek').textContent = phase === 'answer' || phase === 'mark' ? item.el : '';
  }
  $('back').textContent = { ask: 'Repeat question', mark: 'Missed it' }[phase] ?? 'Back 10 s';
  $('toggle').textContent = { ask: 'Hear answer', mark: 'Got it' }[phase] ?? (audio.paused ? 'Play' : 'Pause');
  $('card').classList.toggle('waiting', waiting);
}

function mark(gotIt) {
  const id = `${current}/${items[index].key}`;
  const entry = progress.review[id];
  // Misses are always noted. A right answer only counts when a missed question was due again.
  if (!gotIt || (queue && entry?.due <= today())) {
    const again = nextReview(entry?.step ?? 0, gotIt, today());
    if (again) progress.review[id] = again; else delete progress.review[id];
    saveProgress();
  }
  if (queue) nextInReview(); else audio.play().catch(problem);
}

const dueReviews = () => Object.entries(progress.review)
  .filter(([id, { due }]) => {
    const [track, key] = id.split('/');
    return due <= today() && ids.includes(track) && lessons[track]?.some(item => item.key === Number(key));
  })
  .map(([id]) => id).sort();

async function nextInReview() {
  const id = queue.shift();
  try {
    if (!id) {
      queue = null;
      await openPlace();
      refresh();
      return say('Practice finished.');
    }
    const [track, key] = id.split('/');
    const { ask } = lessons[track].find(item => item.key === Number(key));
    if (track === current) { findQuestion(ask); jump(ask); }
    else if (!await load(track, ask)) return;
    await audio.play();
  } catch (error) { problem(error); }
}
function practise(questions) {
  savePlace();
  queue = questions;
  refresh();
  say('');
  nextInReview();
}
$('review').onclick = () => practise(dueReviews());
$('practise').onclick = () => {
  if (!queue) return practise(items.map(item => `${current}/${item.key}`));
  audio.pause();
  queue = [];
  nextInReview();
};
$('skip').onclick = () => {
  // Already hearing this question? Then go to the one after it.
  const item = audio.currentTime < items[index].ask - .5 ? items[index] : items[index + 1];
  if (!item) return say('That was the last question in this track.');
  findQuestion(item.ask);
  jump(item.ask);
  audio.play().catch(problem);
};

const skip = seconds => { audio.currentTime = Math.min(audio.duration || 0, Math.max(0, audio.currentTime + seconds)); };
$('back').onclick = () => {
  if (phase === 'mark') return mark(false);
  if (phase !== 'ask') return skip(-10);
  const { ask } = items[index];
  phase = 'listen';
  jump(ask);
  audio.play().catch(problem);
};
$('toggle').onclick = () => {
  if (phase === 'mark') mark(true);
  else if (audio.paused) audio.play().catch(problem);
  else audio.pause();
};
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('seekbackward', () => skip(-10));
  navigator.mediaSession.setActionHandler('seekforward', () => skip(10));
}

// A move reports its new time before it reports being finished, so wait for that:
// otherwise dragging forward looks like reaching the current question's pause.
audio.onseeking = () => { moving = true; };
audio.ontimeupdate = () => {
  if (moving) return;
  const time = audio.currentTime, item = items[index];
  if (target !== null && Math.abs(time - target) > 1) target = null;
  if (item && !audio.paused) {
    if (phase === 'listen' && time >= item.stop) { phase = 'ask'; audio.pause(); }
    else if (phase === 'answer' && time >= item.end) { phase = 'mark'; audio.pause(); }
  }
  savePlace();
};
audio.onseeked = () => {
  moving = false;
  if (target === null || Math.abs(audio.currentTime - target) > .5) findQuestion(audio.currentTime);
};
// Also reached from the lock screen or headphones, so pressing play there moves the lesson on.
audio.onplay = () => {
  // After restoring a place whose recording is missing, playing something else starts a new place.
  if (audio.readyState > 0) ready = true;
  if (phase === 'ask') { phase = 'answer'; jump(items[index].reply); }
  else if (phase === 'mark') {
    if (queue) return audio.pause(); // a review needs your answer
    jump(items[index].end);
    phase = 'listen';
    index++;
  }
  render();
};
audio.onpause = render;
audio.onerror = () => problem(audio.error);
audio.onended = () => {
  if (queue) return;
  setFinished(current, true);
  if (next) { start(next); audio.play().catch(problem); }
  else if (following()) play(following());
};

// ---- Add recordings and lessons ----

$('files').onchange = async event => {
  const input = event.target, files = [...input.files], skipped = [];
  let added = 0, questions = 0, trouble = '';
  input.disabled = true;
  navigator.storage?.persist?.();
  for (const file of files) {
    if (/\.json$/i.test(file.name)) {
      let tracks;
      try { tracks = parseLesson(await file.text()); } catch { skipped.push(file.name); continue; }
      const merged = { ...lessons, ...tracks };
      try { localStorage.setItem(LESSONS_KEY, JSON.stringify(merged)); }
      catch { trouble = ' There wasn’t room to save the lesson file.'; continue; }
      lessons = merged;
      questions += Object.values(tracks).flat().length;
      continue;
    }
    const track = parseTrack(file.name);
    if (!track) { skipped.push(file.name); continue; }
    say(`Saving ${track.label}…`);
    try {
      await withTracks('readwrite', store => store.put(file, track.id));
      added++;
    } catch (error) {
      trouble += error.name === 'QuotaExceededError'
        ? ` Your phone is out of space, so it stopped at ${track.label}.`
        : ` It stopped at ${track.label}: ${error.message}.`;
      break;
    }
  }
  input.value = '';
  input.disabled = false;
  try {
    ids = await savedIds();
    if (current) {
      prepareNext();
      if (questions && !queue) { items = lessons[current] ?? []; findQuestion(audio.currentTime); }
    } else await openPlace();
    buildList();
  } catch (error) { trouble += ` ${error.message}`; }
  const what = [added && `${added} ${added === 1 ? 'track' : 'tracks'}`, questions && `${questions} questions`].filter(Boolean);
  say(`Added ${what.join(' and ') || 'nothing'}.${trouble}${skipped.length ? ` Skipped, not part of the course: ${skipped.join(', ')}.` : ''}`);
};

// ---- Back up and restore ----

$('backup').onclick = async () => {
  const name = `greek-progress-${today()}.json`;
  const file = new File([JSON.stringify(progress)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (error) { if (error.name !== 'AbortError') say(`Could not back up: ${error.message}`); }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
};

$('restore').onchange = async event => {
  const [file] = event.target.files;
  if (!file) return;
  let backup;
  try { backup = parseBackup(await file.text()); }
  catch { return say('That file isn’t a Greek player backup. Nothing was changed.'); }
  finally { event.target.value = ''; }
  if (!confirm(`Replace your current progress with this backup (${backup.finished.length} finished)?`)) return;
  audio.pause();
  ready = false;
  queue = null;
  progress = backup;
  say('Progress restored.');
  saveProgress();
  refresh();
  await openPlace().catch(problem);
};

// ---- Start ----

navigator.serviceWorker?.register('sw.js').catch(() => say('Offline use isn’t set up yet. Reopen the app while online.'));
try {
  ids = await savedIds();
  await openPlace();
  buildList();
} catch (error) { say(`Could not open your recordings: ${error.message}`); }
