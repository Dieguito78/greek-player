import { parseTrack, describe, parseBackup } from './tracks.js';

const KEY = 'greek-player';
const $ = id => document.getElementById(id);
const audio = $('audio');
const say = text => { $('status').textContent = text; };
const label = id => { const { course, cd, track } = describe(id); return `${course} · CD ${cd} · Track ${track}`; };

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

// ---- Progress (localStorage, same format as a backup) ----

let progress = { app: KEY, version: 1, finished: [], place: null };
try { progress = parseBackup(localStorage.getItem(KEY)); } catch { /* first visit */ }

function saveProgress() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); }
  catch { say('Could not save your progress. Your phone may be full.'); }
}
function savePlace() {
  if (!ready) return;
  progress.place = { id: current, time: audio.currentTime };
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
      track.textContent = `Track ${describe(id).track}`;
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
    : 'Tap “Add recordings”, then choose your MP3s from iCloud Drive.';
}

// ---- Playback ----

let current = null, next = null, url = null, wanted = null;
let ready = false; // false until the saved second is restored, so loading can't overwrite it

const problem = error => { if (error.name !== 'AbortError') say(`Could not play this track: ${error.message}`); };

function start(track, time = 0) {
  if (url) URL.revokeObjectURL(url);
  ready = false;
  wanted = current = track.id;
  url = URL.createObjectURL(track.blob);
  audio.onloadedmetadata = () => { audio.currentTime = time; ready = true; };
  audio.src = url;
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
  try { if (await load(id)) await audio.play(); } catch (error) { problem(error); }
}

// Opens the saved place without playing. If its recording isn't here yet, the place is left alone.
async function openPlace() {
  const { place } = progress;
  if (place && ids.includes(place.id)) await load(place.id, place.time);
  else if (!place && ids.length) await load(ids[0]);
}

const skip = seconds => { audio.currentTime = Math.min(audio.duration || 0, Math.max(0, audio.currentTime + seconds)); };
$('back').onclick = () => skip(-10);
$('toggle').onclick = () => audio.paused ? audio.play().catch(problem) : audio.pause();
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('seekbackward', () => skip(-10));
  navigator.mediaSession.setActionHandler('seekforward', () => skip(10));
}
audio.ontimeupdate = savePlace;
audio.onplay = () => {
  $('toggle').textContent = 'Pause';
  // After restoring a place whose recording is missing, playing something else starts a new place.
  if (audio.readyState > 0) ready = true;
};
audio.onpause = () => { $('toggle').textContent = 'Play'; };
audio.onerror = () => problem(audio.error);
audio.onended = () => {
  setFinished(current, true);
  if (next) { start(next); audio.play().catch(problem); }
  else if (following()) play(following());
};

// ---- Add recordings ----

$('files').onchange = async event => {
  const input = event.target, files = [...input.files], skipped = [];
  let added = 0, trouble = '';
  input.disabled = true;
  navigator.storage?.persist?.();
  for (const file of files) {
    const track = parseTrack(file.name);
    if (!track) { skipped.push(file.name); continue; }
    say(`Saving ${track.label} (${added + 1} of ${files.length - skipped.length})…`);
    try {
      await withTracks('readwrite', store => store.put(file, track.id));
      added++;
    } catch (error) {
      trouble = error.name === 'QuotaExceededError'
        ? ` Your phone is out of space, so it stopped at ${track.label}.`
        : ` It stopped at ${track.label}: ${error.message}.`;
      break;
    }
  }
  input.value = '';
  input.disabled = false;
  try {
    ids = await savedIds();
    if (current) prepareNext(); else await openPlace();
    buildList();
  } catch (error) { trouble += ` ${error.message}`; }
  say(`Added ${added}.${trouble}${skipped.length ? ` Skipped, not a course track: ${skipped.join(', ')}.` : ''}`);
};

// ---- Back up and restore ----

$('backup').onclick = async () => {
  const name = `greek-progress-${new Date().toLocaleDateString('sv')}.json`; // sv gives YYYY-MM-DD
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
