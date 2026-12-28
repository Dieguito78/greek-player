import { parseUnit, choices, tiles, gapWords, wordsOf, shuffle, streak } from './exercises.js';
import { nextReview } from './tracks.js';
import { withStore } from './store.js';

const KEY = 'greek-learn';
const $ = id => document.getElementById(id);
const today = () => new Date().toLocaleDateString('sv'); // sv gives YYYY-MM-DD
const withUnits = (mode, action) => withStore(KEY, 'units', mode, action);

function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

let units = [];
// done: finished lessons. days: minutes per day. review: missed exercises and when they return.
let progress = { done: [], days: {}, review: {}, sounds: true };
try { progress = { ...progress, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* start fresh */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); }
  catch { $('status').textContent = 'Could not save your progress. Your phone may be full.'; }
}

// ---- Sound ----

const player = new Audio();
const clips = new Map(); // made once per phrase, so a tap can play without waiting (iPhones require that)

const greekVoice = () => window.speechSynthesis?.getVoices().find(voice => voice.lang.replace('_', '-').startsWith('el'));
const hasSound = phrase => Boolean(phrase.audio || greekVoice());

function play(phrase, speed = 1) {
  player.pause();
  window.speechSynthesis?.cancel();
  if (phrase.audio) {
    if (!clips.has(phrase)) {
      const bytes = Uint8Array.from(atob(phrase.audio), character => character.charCodeAt(0));
      clips.set(phrase, URL.createObjectURL(new Blob([bytes], { type: 'audio/mp4' })));
    }
    player.src = clips.get(phrase);
    player.defaultPlaybackRate = player.playbackRate = speed;
    player.play().catch(() => { /* the Listen button is there */ });
  } else if (greekVoice()) {
    const speech = new SpeechSynthesisUtterance(phrase.el);
    speech.voice = greekVoice();
    speech.lang = 'el-GR';
    speech.rate = .85 * speed;
    window.speechSynthesis.speak(speech);
  }
}
function soundButtons(phrase) {
  if (!hasSound(phrase)) return make('p', { className: 'dim', textContent: 'No Greek voice on this device, so this one has no sound.' });
  return make('div', { className: 'row wide' },
    make('button', { textContent: '🔊 Listen', onclick: () => play(phrase) }),
    make('button', { textContent: 'Slowly', onclick: () => play(phrase, .7) }));
}

// ---- Greek text ----

function greek(unit, sentence, className = 'greek') {
  const sound = sentence.replace(/\p{L}+/gu, word => unit.words[word.toLowerCase()]).replaceAll(';', '?');
  return make('div', {}, make('p', { className, lang: 'el', textContent: sentence }),
    ...(progress.sounds ? [make('p', { className: 'dim', textContent: sound })] : []));
}
function wordButton(unit, word) {
  return make('button', {}, make('span', { lang: 'el', textContent: word }),
    ...(progress.sounds ? [make('small', { textContent: unit.words[word] })] : []));
}

// ---- Home ----

const lessonKey = (unit, index) => `${unit.id}/${index}`;
const stepKey = ({ unit, lesson, step }) => `${lessonKey(unit, lesson)}/${unit.lessons[lesson].steps.indexOf(step)}`;

function findStep(key) {
  const [id, lesson, index] = key.split('/');
  const unit = units.find(other => other.id === id);
  const step = unit?.lessons[lesson]?.steps[index];
  return step && { unit, lesson: Number(lesson), step };
}
const dueSteps = () => Object.entries(progress.review)
  .filter(([, { due }]) => due <= today()).map(([key]) => findStep(key)).filter(Boolean);

function showHome() {
  lesson = null;
  player.pause();
  window.speechSynthesis?.cancel();
  $('lesson').hidden = true;
  $('home').hidden = false;
  const days = streak(progress.days, today());
  $('streak').textContent = `${days} ${days === 1 ? 'day' : 'days'}`;
  $('minutes').textContent = Math.floor(progress.days[today()] ?? 0);
  $('stats').hidden = !units.length;
  $('sounds').checked = progress.sounds;
  const due = dueSteps().length;
  $('review').hidden = !due;
  $('review').textContent = `Practise ${due} missed ${due === 1 ? 'exercise' : 'exercises'}`;

  let open = true; // each lesson opens the next
  $('path').replaceChildren(...units.flatMap(unit => [
    make('h2', { textContent: unit.title }),
    ...unit.lessons.map(({ title, steps }, index) => {
      const done = progress.done.includes(lessonKey(unit, index));
      const state = done ? 'done' : open ? 'next' : 'locked';
      open = done;
      return make('button', {
        className: `lesson ${state}`, disabled: state === 'locked',
        onclick: () => begin(steps.map(step => ({ unit, lesson: index, step })), lessonKey(unit, index)),
      }, make('i', { textContent: done ? '✓' : index + 1, ariaHidden: true }),
      make('span', {}, title, make('small', {
        textContent: { done: 'Finished. Tap to repeat', next: `Start · ${steps.length} exercises`, locked: 'Finish the lesson above first' }[state],
      })));
    }),
  ]));
  if (!units.length) $('path').append(make('p', { className: 'note',
    textContent: 'Welcome! Tap “Add lesson file”, then choose greek-unit-1.json in the Greek folder in iCloud Drive.' }));
}
$('review').onclick = () => begin(dueSteps(), null);
$('sounds').onchange = event => { progress.sounds = event.target.checked; save(); };

$('file').onchange = async event => {
  const [file] = event.target.files;
  if (!file) return;
  let message;
  try {
    const source = await file.text();
    let unit;
    try { unit = parseUnit(source); } catch { throw new Error('That isn’t a lesson file. Choose greek-unit-1.json.'); }
    await withUnits('readwrite', store => store.put(unit, unit.id));
    navigator.storage?.persist?.();
    await readUnits();
    message = `Added ${unit.title}.`;
  } catch (error) { message = error.name === 'QuotaExceededError' ? 'Your phone is out of space.' : error.message; }
  event.target.value = '';
  showHome();
  $('status').textContent = message;
};
async function readUnits() { units = await withUnits('readonly', store => store.getAll()); }

// ---- Lesson ----

let lesson = null; // { queue, total, passed, first, missed, key, since }

function begin(steps, key) {
  lesson = { queue: [...steps], total: steps.length, passed: 0, asked: 0, right: 0, missed: new Set(), key, since: Date.now() };
  $('status').textContent = '';
  $('home').hidden = true;
  $('lesson').hidden = false;
  showStep();
}

// Counts at most 2 minutes per exercise, so a phone left on the table doesn't fill the daily goal.
function countTime() {
  const now = Date.now();
  progress.days[today()] = (progress.days[today()] ?? 0) + Math.min(now - lesson.since, 120000) / 60000;
  lesson.since = now;
}

function actions(...buttons) {
  $('actions').replaceChildren(...buttons.map(([textContent, onclick, className = 'main']) => make('button', { textContent, onclick, className })));
}
function body(title, ...children) {
  const heading = make('h1', { textContent: title, tabIndex: -1 });
  $('body').replaceChildren(heading, ...children);
  heading.focus({ preventScroll: true });
}

function showStep() {
  $('foot').className = '';
  $('feedback').replaceChildren();
  $('progress').max = lesson.total;
  $('progress').value = lesson.passed;
  window.scrollTo(0, 0);
  if (!lesson.queue.length) return finish();
  const now = lesson.queue[0];
  SHOW[now.step.type](now, now.unit.phrases[now.step.id]);
}

function next(ok) {
  countTime();
  save();
  const now = lesson.queue.shift();
  if (ok) lesson.passed++; else lesson.queue.push(now); // missed ones come back at the end
  showStep();
}

function settle(ok, phrase) {
  const now = lesson.queue[0], key = stepKey(now);
  // Only the first try counts: repeating it a minute later isn't remembering.
  if (!lesson.missed.has(key)) {
    lesson.asked++;
    if (ok) lesson.right++; else lesson.missed.add(key);
    const entry = progress.review[key];
    if (!ok || (!lesson.key && entry)) {
      const again = nextReview(entry?.step ?? 0, ok, today());
      if (again) progress.review[key] = again; else delete progress.review[key];
    }
    save();
  }
  if (!phrase) return next(ok);
  $('foot').className = ok ? 'good' : 'bad';
  $('feedback').replaceChildren(make('b', { textContent: ok ? 'Correct!' : 'Not quite. The answer is:' }),
    greek(now.unit, phrase.el, 'english'), make('p', { textContent: phrase.en }));
  actions(['Continue', () => next(ok)]);
  $('actions').firstChild.focus({ preventScroll: true });
  play(phrase);
}

// One answer from a list; `right` is the correct one.
function pickOne(buttons, right, phrase) {
  let picked = null;
  for (const [value, button] of buttons) button.onclick = () => {
    picked = value;
    for (const [other, element] of buttons) {
      element.classList.toggle('picked', other === value);
      element.ariaPressed = other === value;
    }
    $('actions').firstChild.disabled = false;
  };
  actions(['Check', () => {
    for (const [value, button] of buttons) {
      button.disabled = true;
      if (value === right) button.classList.add('right'); else if (value === picked) button.classList.add('wrong');
    }
    settle(picked === right, phrase);
  }]);
  $('actions').firstChild.disabled = true;
}

const SHOW = {
  new({ unit }, phrase) {
    body('New', greek(unit, phrase.el), make('p', { className: 'english', textContent: phrase.en }), soundButtons(phrase),
      ...(phrase.note ? [make('p', { className: 'note', textContent: phrase.note })] : []),
      make('p', { className: 'dim', textContent: 'Listen, then say it aloud.' }));
    actions(['Continue', () => next(true)]);
    play(phrase);
  },

  choose({ unit, lesson: index, step }, phrase) {
    const buttons = choices(unit, index, step.id).map(en => [en, make('button', { textContent: en })]);
    const written = greek(unit, phrase.el);
    written.hidden = hasSound(phrase);
    const reveal = make('button', { textContent: 'Show the Greek', hidden: !written.hidden,
      onclick: () => { written.hidden = false; reveal.hidden = true; } });
    body('What does this mean?', soundButtons(phrase), written, reveal,
      make('div', { className: 'list' }, ...buttons.map(([, button]) => button)));
    pickOne(buttons, phrase.en, phrase);
    play(phrase);
  },

  gap({ unit, lesson: index, step }, phrase) {
    const buttons = gapWords(unit, index, step).map(word => [word, wordButton(unit, word)]);
    let used = false;
    const sentence = phrase.el.replace(/\p{L}+/gu, word => {
      if (used || word.toLowerCase() !== step.word) return word;
      used = true;
      return '____';
    });
    body('Which word is missing?', make('p', { className: 'english', textContent: phrase.en }),
      make('p', { className: 'greek', lang: 'el', textContent: sentence }),
      make('div', { className: 'row tiles' }, ...buttons.map(([, button]) => button)));
    pickOne(buttons, step.word, phrase);
  },

  build({ unit, lesson: index, step }, phrase) {
    const chosen = [];
    const answer = make('div', { id: 'answer', className: 'row tiles', ariaLabel: 'Your sentence', role: 'group' });
    const bank = tiles(unit, index, step.id).map(word => {
      const button = wordButton(unit, word);
      button.onclick = () => { chosen.push({ word, button }); draw(); };
      return button;
    });
    function draw() {
      answer.replaceChildren(...chosen.map((tile, place) => {
        const copy = wordButton(unit, tile.word);
        copy.onclick = () => { chosen.splice(place, 1); draw(); };
        return copy;
      }));
      for (const button of bank) button.classList.toggle('used', chosen.some(tile => tile.button === button));
      $('actions').firstChild.disabled = !chosen.length;
    }
    body('Say it in Greek', make('p', { className: 'english', textContent: phrase.en }), answer,
      make('div', { className: 'row tiles' }, ...bank));
    actions(['Check', () => {
      const ok = chosen.map(tile => tile.word).join(' ') === wordsOf(phrase.el).join(' ');
      for (const button of [...answer.children, ...bank]) button.disabled = true;
      for (const button of answer.children) button.classList.add(ok ? 'right' : 'wrong');
      settle(ok, phrase);
    }]);
    draw();
  },

  match({ unit, step }) {
    let picked = null, left = step.ids.length;
    const side = greekSide => shuffle(step.ids).map(id => {
      const phrase = unit.phrases[id];
      const button = greekSide
        ? make('button', {}, make('span', { lang: 'el', textContent: phrase.el }),
          ...(progress.sounds ? [make('small', { textContent: wordsOf(phrase.el).map(word => unit.words[word]).join(' ') })] : []))
        : make('button', { textContent: phrase.en });
      button.onclick = () => {
        if (greekSide) play(phrase);
        for (const element of document.querySelectorAll('.pairs .wrong')) element.classList.remove('wrong');
        if (!picked || picked.greekSide === greekSide) {
          picked?.button.classList.remove('picked');
          picked = { id, button, greekSide };
          return button.classList.add('picked');
        }
        const both = [button, picked.button];
        picked.button.classList.remove('picked');
        for (const element of both) element.classList.add(picked.id === id ? 'right' : 'wrong');
        if (picked.id === id) {
          for (const element of both) element.disabled = true;
          left--;
        }
        picked = null;
        $('actions').firstChild.disabled = left > 0;
      };
      return button;
    });
    const greekButtons = side(true), englishButtons = side(false);
    body('Match the pairs', make('div', { className: 'pairs' }, ...greekButtons.flatMap((button, i) => [button, englishButtons[i]])));
    actions(['Continue', () => next(true)]);
    $('actions').firstChild.disabled = true;
  },

  say({ unit }, phrase) {
    body('Say it aloud in Greek', make('p', { className: 'english', textContent: phrase.en }),
      make('p', { className: 'dim', textContent: 'Speak first, then check yourself.' }));
    actions(['Hear the answer', () => {
      $('body').append(greek(unit, phrase.el), soundButtons(phrase));
      play(phrase);
      actions(['Missed it', () => settle(false), ''], ['Got it', () => settle(true)]);
    }]);
  },
};

function finish() {
  const wasNew = lesson.key && !progress.done.includes(lesson.key);
  if (wasNew) progress.done.push(lesson.key);
  save();
  const { right, asked } = lesson, missed = asked - right;
  body(lesson.key ? 'Lesson finished!' : 'Practice finished!',
    make('p', { className: 'greek', textContent: `${right} of ${asked} right first time` }),
    make('p', { textContent: missed && lesson.key ? 'The ones you missed will come back tomorrow.' : 'Bravo! Μπράβο!' }),
    make('p', { className: 'note', textContent: `${Math.floor(progress.days[today()] ?? 0)} of 10 minutes today` }));
  actions(['Continue', showHome]);
}

$('close').onclick = () => {
  if (!lesson.queue.length || confirm('Leave this lesson? You’ll start it again next time.')) showHome();
};

// ---- Start ----

navigator.serviceWorker?.register('sw.js').catch(() => { $('status').textContent = 'Offline use isn’t set up yet. Reopen the app while online.'; });
window.speechSynthesis?.getVoices(); // the list loads in the background
try { await readUnits(); } catch (error) { $('status').textContent = `Could not open your lessons: ${error.message}`; }
showHome();
