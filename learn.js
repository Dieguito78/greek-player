import { parseUnit, choices, greekChoices, tiles, gapWords, talkMode, wordsOf, phrasesOf, shuffle,
  remember, missedWords, strength, weakSpots, streak, lastDays } from './exercises.js';
import { nextReview } from './tracks.js';
import { withStore } from './store.js';

const KEY = 'greek-learn';
const $ = id => document.getElementById(id);
const today = () => new Date().toLocaleDateString('sv'); // sv gives YYYY-MM-DD
const withUnits = (mode, action) => withStore(KEY, 'units', mode, action);
const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

let units = [];
// done: finished lessons. scores: latest % right first time. days: minutes per day.
// review: missed exercises and when they return. words, skills: latest results, 1 right and 0 wrong.
let progress = { done: [], scores: {}, days: {}, review: {}, words: {}, skills: {}, sounds: true };
try { progress = { ...progress, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* start fresh */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); }
  catch { $('status').textContent = 'Could not save your progress. Your phone may be full.'; }
}

// ---- Sound: single phrases ----

const toBlob = base64 => new Blob([Uint8Array.from(atob(base64), character => character.charCodeAt(0))], { type: 'audio/mp4' });
const player = new Audio();
const links = new Map(); // made once per sound, so a tap can play without waiting (iPhones require that)
function link(owner, blob) {
  if (!links.has(owner)) links.set(owner, URL.createObjectURL(blob()));
  return links.get(owner);
}

const greekVoice = () => window.speechSynthesis?.getVoices().find(voice => voice.lang.replace('_', '-').startsWith('el'));
const hasSound = phrase => Boolean(phrase.audio || greekVoice());

function quiet() {
  player.pause();
  window.speechSynthesis?.cancel();
}
function play(phrase, speed = 1) {
  quiet();
  if (phrase.audio) {
    player.src = link(phrase, () => toBlob(phrase.audio));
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

// ---- Sound: the CD ----

const tape = new Audio();
let reel = null; // the talk that is loaded
let part = null; // what is playing: { from, to, then }

// Plays from one second to another, then calls `then`. If the tape is already there, it just keeps rolling.
function runTape(talk, from, to, then) {
  quiet();
  part = { from, to, then };
  if (reel !== talk) {
    reel = talk;
    tape.muted = from > 0; // stay silent until it has moved to the right second
    tape.onloadedmetadata = () => { if (part) tape.currentTime = part.from; };
    tape.src = link(talk, () => talk.audio);
  } else if (tape.paused || Math.abs(tape.currentTime - from) > .6) tape.currentTime = from;
  tape.play().catch(() => { /* the Play button is there */ });
}
function stopTape() {
  part = null;
  tape.pause();
}
function partOver() {
  const { then } = part;
  part = null;
  then();
}
tape.onseeked = () => { tape.muted = false; };
tape.ontimeupdate = () => {
  if (!part || tape.seeking || tape.muted) return;
  const bar = $('tape');
  if (bar) bar.value = (tape.currentTime - part.from) / (part.to - part.from);
  if (tape.currentTime >= part.to) partOver();
};
tape.onended = () => { if (part) partOver(); };
tape.onplay = tape.onpause = () => { if ($('pause')) $('pause').textContent = tape.paused ? 'Play' : 'Pause'; };

// ---- Greek text ----

const soundsLike = (unit, sentence) =>
  sentence.replace(/\p{L}+/gu, word => unit.words[word.toLowerCase()] ?? word).replaceAll(';', '?');
function greek(unit, sentence, className = 'greek') {
  return make('div', {}, make('p', { className, lang: 'el', textContent: sentence }),
    ...(progress.sounds ? [make('p', { className: 'dim', textContent: soundsLike(unit, sentence) })] : []));
}
function greekButton(unit, sentence) {
  return make('button', {}, make('span', { lang: 'el', textContent: sentence }),
    ...(progress.sounds ? [make('small', { textContent: soundsLike(unit, sentence) })] : []));
}

// ---- Lessons and talks as lists of exercises ----

const lessonKey = (unit, index) => `${unit.id}/${index}`;
const talkKey = (unit, index) => `${unit.id}/t${index}`;

const fromLesson = (unit, index) => unit.lessons[index].steps.map((step, i) =>
  ({ unit, lesson: index, step, phrase: unit.phrases[step.id], key: `${lessonKey(unit, index)}/${i}` }));
const fromTalk = (unit, index) => {
  const talk = unit.talks[index];
  return talk.items.map((item, i) => ({
    unit, lesson: talk.lesson, talk, index: i, phrase: item, step: { type: 'talk' },
    from: i ? talk.items[i - 1].end : 0, key: `${talkKey(unit, index)}/${item.key}`,
  }));
};

// On its own, a question from a talk starts at the question, without the explanation before it.
const alone = now => now.talk ? { ...now, from: now.phrase.ask } : now;
function findStep(key) {
  const [id, place] = key.split('/');
  const unit = units.find(other => other.id === id);
  if (!unit) return undefined;
  const index = Number(place.replace('t', ''));
  const list = place.startsWith('t') ? unit.talks[index] && fromTalk(unit, index) : unit.lessons[index] && fromLesson(unit, index);
  const now = list?.find(other => other.key === key);
  return now && alone(now);
}
const missedSteps = () => Object.entries(progress.review).sort(([, a], [, b]) => a.due.localeCompare(b.due))
  .map(([key, { due }]) => ({ due, now: findStep(key) })).filter(({ now }) => now);
const dueSteps = () => missedSteps().filter(({ due }) => due <= today()).map(({ now }) => now);

// Up to six exercises on one weak spot, from lessons already reached. Missed ones come first.
function fixSteps(topic) {
  const keys = [...progress.done, ...Object.keys(progress.review)];
  const all = units.flatMap(unit => {
    const reached = index => keys.some(key => key === lessonKey(unit, index) || key.startsWith(`${lessonKey(unit, index)}/`));
    const heard = index => keys.some(key => key === talkKey(unit, index) || key.startsWith(`${talkKey(unit, index)}/`));
    return [...unit.lessons.keys()].filter(reached).flatMap(index => fromLesson(unit, index))
      .concat([...unit.talks.keys()].filter(heard).flatMap(index => fromTalk(unit, index)));
  }).filter(({ step, phrase }) => !['new', 'match'].includes(step.type)
    && wordsOf(phrase.el).some(word => topic.words.includes(word)) && (step.type !== 'gap' || topic.words.includes(step.word)));
  const seen = new Set();
  return shuffle(all).sort((a, b) => (b.key in progress.review) - (a.key in progress.review))
    .filter(({ phrase }) => !seen.has(phrase.el) && seen.add(phrase.el)).slice(0, 6).map(alone);
}

// ---- Screens ----

function show(screen) {
  for (const id of ['home', 'report', 'lesson']) $(id).hidden = id !== screen;
  if (screen !== 'lesson') { lesson = null; stopTape(); quiet(); }
  window.scrollTo(0, 0);
}

function showHome() {
  show('home');
  $('streak').textContent = count(streak(progress.days, today()), 'day');
  $('minutes').textContent = Math.floor(progress.days[today()] ?? 0);
  $('stats').hidden = $('open-report').hidden = !units.length;
  $('sounds').checked = progress.sounds;
  const due = dueSteps().length;
  $('review').hidden = !due;
  $('review').textContent = `Practise ${count(due, 'missed exercise')}`;

  let open = true; // each one opens the next
  const row = (key, icon, title, amount, steps) => {
    const done = progress.done.includes(key), score = progress.scores[key];
    const state = done ? 'done' : open ? 'next' : 'locked';
    open = done;
    return make('button', { className: `lesson ${state}`, disabled: state === 'locked', onclick: () => begin(steps(), key) },
      make('i', { textContent: done ? '✓' : icon, ariaHidden: true }),
      make('span', {}, title, make('small', { textContent: {
        done: score === undefined ? 'Finished. Tap to repeat' : `Finished · ${score}% right first time`,
        next: `Start · ${amount}`, locked: 'Finish the one above first',
      }[state] })));
  };
  $('path').replaceChildren(...units.flatMap(unit => [
    make('h2', { textContent: unit.title }),
    ...(unit.talks.length ? [] : [make('p', { className: 'note',
      textContent: 'New: lessons where the teacher talks and you answer. Tap “Add lesson file” and choose greek-unit-1-audio.json.' })]),
    ...unit.lessons.flatMap(({ title, steps }, index) => [
      ...[...unit.talks.entries()].filter(([, talk]) => talk.lesson === index).map(([i, talk]) =>
        row(talkKey(unit, i), '🎧', `Listen and answer: ${talk.title}`, count(talk.items.length, 'question'), () => fromTalk(unit, i))),
      row(lessonKey(unit, index), index + 1, `Practice: ${title}`, count(steps.length, 'exercise'), () => fromLesson(unit, index)),
    ]),
  ]));
  if (!units.length) $('path').append(make('p', { className: 'note',
    textContent: 'Welcome! Tap “Add lesson file”, then choose greek-unit-1-audio.json in the Greek folder in iCloud Drive.' }));
}
$('review').onclick = () => begin(dueSteps(), null);
$('sounds').onchange = event => { progress.sounds = event.target.checked; save(); };

const SKILLS = [['understand', 'Understanding'], ['build', 'Building sentences'], ['speak', 'Speaking (your own marks)']];
const percent = list => Math.round(100 * list.filter(Boolean).length / list.length);
function meter(name, value, note) {
  return make('div', { className: 'meter' }, make('span', { textContent: name }), make('span', { className: 'dim', textContent: note }),
    make('progress', { max: 100, value, ariaLabel: name }));
}
function whenBack(due) {
  if (due <= today()) return 'Ready to practise';
  const days = Math.round((new Date(due) - new Date(today())) / 86400000);
  return days === 1 ? 'Comes back tomorrow' : `Comes back in ${days} days`;
}

function showReport() {
  show('report');
  const words = [...new Set(units.flatMap(unit => Object.keys(unit.words)))];
  const groups = { strong: [], learning: [], new: [] };
  for (const word of words) groups[strength(progress.words[word])].push(word);
  const total = units.reduce((sum, unit) => sum + unit.lessons.length + unit.talks.length, 0);
  const done = progress.done.filter(key => units.some(unit => key.startsWith(`${unit.id}/`))).length;

  const days = lastDays(today(), 7), most = Math.max(10, ...days.map(day => progress.days[day] ?? 0));
  const week = make('div', { className: 'week' }, ...days.map(day => {
    const minutes = Math.round(progress.days[day] ?? 0);
    const bar = make('i', { ariaHidden: true });
    bar.style.height = `${Math.max(3, 100 * minutes / most)}%`;
    return make('div', {}, make('small', { textContent: minutes }), make('div', {}, bar),
      make('small', { textContent: new Date(`${day}T12:00:00`).toLocaleDateString('en', { weekday: 'short' }) }));
  }));

  const spots = weakSpots(units.flatMap(unit => unit.topics), progress.words).slice(0, 3);
  const missed = missedSteps(), listed = new Set();
  const translate = word => soundsLike(units.find(unit => word in unit.words), word);

  $('report-body').replaceChildren(
    make('div', { className: 'stats' },
      make('p', {}, make('b', { textContent: `${done} of ${total}` }), make('span', { className: 'dim', textContent: 'lessons finished' })),
      make('p', {}, make('b', { textContent: `${groups.strong.length} of ${words.length}` }), make('span', { className: 'dim', textContent: 'words strong' }))),

    make('h2', { textContent: 'What to improve' }),
    ...(spots.length ? spots.map(spot => {
      const steps = fixSteps(spot);
      return make('div', { className: 'card' }, make('b', { textContent: `${spot.name[0].toUpperCase()}${spot.name.slice(1)}` }),
        make('p', { textContent: `${spot.right} right out of ${spot.total}` }), make('p', { className: 'dim', textContent: spot.tip }),
        ...(steps.length ? [make('button', { className: 'main', textContent: 'Fix this', ariaLabel: `Fix this: ${spot.name}`, onclick: () => begin(steps, null) })] : []));
    }) : [make('p', { className: 'note', textContent: 'No weak spots so far. They appear here after you miss the same thing twice.' })]),

    make('h2', { textContent: 'Your skills' }),
    ...SKILLS.map(([id, name]) => {
      const list = progress.skills[id] ?? [];
      return list.length ? meter(name, percent(list), `${percent(list)}%`) : meter(name, 0, 'Not practised yet');
    }),

    make('h2', { textContent: 'Sentences you missed' }),
    ...(missed.length ? [
      ...missed.filter(({ now }) => !listed.has(now.phrase.el) && listed.add(now.phrase.el)).slice(0, 8).map(({ due, now }) =>
        make('div', { className: 'card' }, greek(now.unit, now.phrase.el, 'english'), make('p', { textContent: now.phrase.en }),
          make('small', { textContent: whenBack(due) }))),
      make('button', { className: 'main', textContent: 'Practise these now', onclick: () => begin(shuffle(missed.map(({ now }) => now)).slice(0, 12), null) }),
    ] : [make('p', { className: 'note', textContent: 'Nothing here. Bravo!' })]),

    make('h2', { textContent: 'Minutes this week' }), week,

    make('h2', { textContent: 'Your words' }),
    ...[['learning', 'Learning'], ['strong', 'Strong'], ['new', 'New']].filter(([id]) => groups[id].length).flatMap(([id, name]) => [
      make('p', { className: 'dim', textContent: `${name} (${groups[id].length})` }),
      make('div', { className: 'chips' }, ...groups[id].map(word =>
        make('span', { className: id }, make('span', { lang: 'el', textContent: word }), make('small', { textContent: translate(word) })))),
    ]),
    make('p', { className: 'dim', textContent: 'A word is strong after four right answers in a row.' }));
}
$('open-report').onclick = showReport;
$('close-report').onclick = showHome;

// ---- Adding a lesson file ----

$('file').onchange = async event => {
  const [file] = event.target.files;
  if (!file) return;
  $('status').textContent = 'Adding the lessons…';
  let message;
  try {
    const source = await file.text();
    let unit;
    try {
      unit = parseUnit(source);
      for (const talk of unit.talks) talk.audio = toBlob(talk.audio); // much lighter to open than text
    } catch { throw new Error('That isn’t a lesson file. Choose greek-unit-1-audio.json.'); }
    await withUnits('readwrite', store => store.put(unit, unit.id));
    navigator.storage?.persist?.();
    await readUnits();
    message = `Added ${unit.title}.`;
  } catch (error) { message = error.name === 'QuotaExceededError' ? 'Your phone is out of space.' : error.message; }
  event.target.value = '';
  showHome();
  $('status').textContent = message;
};
async function readUnits() {
  // Files added before audio lessons existed have no talks or topics.
  units = (await withUnits('readonly', store => store.getAll())).map(unit => ({ talks: [], topics: [], ...unit }));
}

// ---- Doing a lesson ----

let lesson = null;

function begin(steps, key) {
  lesson = { queue: [...steps], total: steps.length, passed: 0, asked: 0, right: 0, missed: new Map(), key, since: Date.now() };
  $('status').textContent = '';
  show('lesson');
  showStep();
}

// Counts at most 2 minutes per exercise, so a phone left on the table doesn't fill the daily goal.
function countTime() {
  const now = Date.now();
  progress.days[today()] = (progress.days[today()] ?? 0) + Math.min(now - lesson.since, 120000) / 60000;
  lesson.since = now;
}

function actions(...buttons) {
  $('actions').replaceChildren(...buttons.map(([textContent, onclick, className = 'main', id = '']) =>
    make('button', { textContent, onclick, className, id })));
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
  const [now] = lesson.queue;
  if (!now?.talk) stopTape();
  if (!now) return finish();
  SHOW[now.step.type](now, now.phrase);
}

function next(ok) {
  countTime();
  save();
  const now = lesson.queue.shift();
  if (ok || now.easier) lesson.passed++;
  // Missed in a talk: hear the teacher again (the last 40 seconds at most), then get an easier question.
  else if (now.talk) lesson.queue.unshift({ ...now, easier: true, from: Math.max(now.from, now.phrase.stop - 40) });
  else lesson.queue.push(now); // others come back at the end
  showStep();
}

// `skill` is what the exercise trains; `blame` the words that went wrong.
function settle(ok, { skill, blame = [], silent = false }) {
  const now = lesson.queue[0], { key, phrase } = now;
  // Only the first try counts: repeating it a minute later isn't remembering.
  if (!lesson.missed.has(key)) {
    lesson.asked++;
    if (ok) lesson.right++; else lesson.missed.set(key, now);
    progress.skills[skill] = remember(progress.skills[skill], ok, 20);
    for (const word of ok ? new Set(wordsOf(phrase.el)) : blame) progress.words[word] = remember(progress.words[word], ok, 10);
    const entry = progress.review[key];
    if (!ok || (!lesson.key && entry?.due <= today())) {
      const again = nextReview(entry?.step ?? 0, ok, today());
      if (again) progress.review[key] = again; else delete progress.review[key];
    }
    save();
  }
  if (silent) return next(ok);
  $('foot').className = ok ? 'good' : 'bad';
  $('feedback').replaceChildren(make('b', { textContent: ok ? 'Correct!' : 'Not quite. The answer is:' }),
    greek(now.unit, phrase.el, 'english'), make('p', { textContent: phrase.en }));
  actions(['Continue', () => next(ok)]);
  $('actions').firstChild.focus({ preventScroll: true });
  // After a right answer the CD just carries on into the next explanation.
  answerSound(now, () => { if (ok) next(true); else tape.pause(); });
}
function answerSound({ talk, phrase }, then) {
  if (talk) runTape(talk, phrase.reply, phrase.end, then); else play(phrase);
}

// One answer from a list; `right` is the correct one.
function pickOne(buttons, right, skill, blameFor) {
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
    settle(picked === right, { skill, blame: blameFor(picked) });
  }]);
  $('actions').firstChild.disabled = true;
}

const english = phrase => make('p', { className: 'english', textContent: phrase.en });
const askAgain = ({ talk, phrase }) => talk ? [make('button', { textContent: '🔊 Hear the question again',
  onclick: () => runTape(talk, phrase.ask, phrase.stop, () => tape.pause()) })] : [];

// Exercises that go from English to Greek, used in lessons and in talks.
const ANSWER = {
  build(now, phrase) {
    const { unit } = now, chosen = [];
    const answer = make('div', { id: 'answer', className: 'row tiles', ariaLabel: 'Your sentence', role: 'group' });
    const bank = tiles(unit, now.lesson, phrase.el).map(word => {
      const button = greekButton(unit, word);
      button.onclick = () => { chosen.push({ word, button }); draw(); };
      return button;
    });
    function draw() {
      answer.replaceChildren(...chosen.map((tile, place) => {
        const copy = greekButton(unit, tile.word);
        copy.onclick = () => { chosen.splice(place, 1); draw(); };
        return copy;
      }));
      for (const button of bank) button.classList.toggle('used', chosen.some(tile => tile.button === button));
      $('actions').firstChild.disabled = !chosen.length;
    }
    body('Build it in Greek', english(phrase), answer, make('div', { className: 'row tiles' }, ...bank), ...askAgain(now));
    actions(['Check', () => {
      const right = wordsOf(phrase.el), given = chosen.map(tile => tile.word);
      const ok = given.join(' ') === right.join(' ');
      for (const button of [...answer.children, ...bank]) button.disabled = true;
      for (const button of answer.children) button.classList.add(ok ? 'right' : 'wrong');
      settle(ok, { skill: 'build', blame: missedWords(right, given) });
    }]);
    draw();
  },

  pick(now, phrase) {
    const buttons = greekChoices(now.unit, now.lesson, now.talk.items, phrase).map(el => [el, greekButton(now.unit, el)]);
    body('How do you say this?', english(phrase), make('div', { className: 'list' }, ...buttons.map(([, button]) => button)), ...askAgain(now));
    pickOne(buttons, phrase.el, 'build', picked => missedWords(wordsOf(phrase.el), wordsOf(picked)));
  },

  say(now, phrase) {
    const { unit, talk } = now, words = wordsOf(phrase.el);
    body('Say it aloud in Greek', english(phrase), make('p', { className: 'dim', textContent: 'Speak first, then check yourself.' }), ...askAgain(now));
    // In a longer sentence we can't know which word was the problem.
    const mark = ok => settle(ok, { skill: 'speak', blame: words.length <= 2 ? words : [], silent: true });
    actions(['Hear the answer', () => {
      const listen = () => answerSound(now, () => tape.pause());
      $('body').append(greek(unit, phrase.el), talk ? make('button', { textContent: '🔊 Hear the answer again', onclick: listen }) : soundButtons(phrase));
      listen();
      actions(['Missed it', () => mark(false), ''], ['Got it', () => mark(true)]);
    }]);
  },
};

const SHOW = {
  talk(now, phrase) {
    const ask = () => { stopTape(); ANSWER[now.easier ? 'pick' : talkMode(now.talk.items, now.index)](now, phrase); };
    body(now.easier ? 'Listen once more' : 'Listen to the teacher',
      make('p', { className: 'ear', textContent: '🎧', ariaHidden: true }),
      make('p', { textContent: now.easier ? 'Then you get an easier question.' : 'The sound stops by itself when it’s your turn.' }),
      make('progress', { id: 'tape', max: 1, value: 0, ariaLabel: 'Time until your turn' }));
    actions(['Pause', () => { if (tape.paused) tape.play().catch(() => {}); else tape.pause(); }, '', 'pause'], ['Skip to question', ask, '']);
    runTape(now.talk, now.from, phrase.stop, ask);
  },

  new({ unit }, phrase) {
    body('New', greek(unit, phrase.el), english(phrase), soundButtons(phrase),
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
    pickOne(buttons, phrase.en, 'understand', picked =>
      missedWords(wordsOf(phrase.el), wordsOf(Object.values(unit.phrases).find(({ en }) => en === picked).el)));
    play(phrase);
  },

  gap({ unit, lesson: index, step }, phrase) {
    const buttons = gapWords(unit, index, step).map(word => [word, greekButton(unit, word)]);
    let used = false;
    const sentence = phrase.el.replace(/\p{L}+/gu, word => {
      if (used || word.toLowerCase() !== step.word) return word;
      used = true;
      return '____';
    });
    body('Which word is missing?', english(phrase), make('p', { className: 'greek', lang: 'el', textContent: sentence }),
      make('div', { className: 'row tiles' }, ...buttons.map(([, button]) => button)));
    pickOne(buttons, step.word, 'build', () => [step.word]);
  },

  build: ANSWER.build,
  say: ANSWER.say,

  match({ unit, step }) {
    let picked = null, left = step.ids.length;
    const side = greekSide => shuffle(step.ids).map(id => {
      const phrase = unit.phrases[id];
      const button = greekSide ? greekButton(unit, phrase.el) : make('button', { textContent: phrase.en });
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
};

function finish() {
  const { key, right, asked, missed } = lesson;
  if (key) {
    if (!progress.done.includes(key)) progress.done.push(key);
    if (asked) progress.scores[key] = Math.round(100 * right / asked);
  }
  save();
  const sentences = [...new Map([...missed.values()].map(now => [now.phrase.el, now])).values()];
  body(key ? 'Lesson finished!' : 'Practice finished!',
    make('p', { className: 'greek', textContent: `${right} of ${asked} right first time` }),
    ...(sentences.length ? [
      make('p', { textContent: 'These need more practice. They come back tomorrow:' }),
      ...sentences.map(({ unit, phrase }) => make('div', { className: 'card' }, greek(unit, phrase.el, 'english'), make('p', { textContent: phrase.en }))),
    ] : [make('p', { textContent: 'Bravo! Μπράβο!' })]),
    make('p', { className: 'note', textContent: `${Math.floor(progress.days[today()] ?? 0)} of 10 minutes today` }));
  actions(['My progress', showReport, ''], ['Continue', showHome]);
}

$('close').onclick = () => {
  if (!lesson.queue.length || confirm('Leave this lesson? You’ll start it again next time.')) showHome();
};

// ---- Start ----

navigator.serviceWorker?.register('sw.js').catch(() => { $('status').textContent = 'Offline use isn’t set up yet. Reopen the app while online.'; });
window.speechSynthesis?.getVoices(); // the list loads in the background
try { await readUnits(); } catch (error) { $('status').textContent = `Could not open your lessons: ${error.message}`; }
showHome();
