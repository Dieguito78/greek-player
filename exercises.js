const TYPES = ['new', 'choose', 'match', 'build', 'gap', 'say'];
const STRESS = ['εγώ', 'εσείς', 'αυτός', 'αυτή']; // “I”, “you”, “he”, “she”: allowed even when they can be left out
const text = value => typeof value === 'string' && value !== '';
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

export const wordsOf = sentence => sentence.toLowerCase().match(/\p{L}+/gu) ?? [];
export const phrasesOf = step => step.ids ?? [step.id];

export function shuffle(list, random = Math.random) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function parseUnit(source) {
  const unit = JSON.parse(source);
  const phraseOk = phrase => text(phrase?.el) && text(phrase.en)
    && wordsOf(phrase.el).every(word => Object.hasOwn(unit.words, word) && text(unit.words[word]))
    && [phrase.note, phrase.audio].every(value => value === undefined || text(value));
  const stepOk = step => TYPES.includes(step?.type)
    && (step.type === 'match' ? Array.isArray(step.ids) && step.ids.length > 1 : text(step.id))
    && phrasesOf(step).every(id => Object.hasOwn(unit.phrases, id))
    && (step.type !== 'gap' || wordsOf(unit.phrases[step.id].el).includes(step.word));
  const itemOk = item => phraseOk(item) && Number.isInteger(item.key)
    && [item.ask, item.stop, item.reply, item.end].every(Number.isFinite)
    && 0 <= item.ask && item.ask < item.stop && item.stop < item.reply && item.reply < item.end;
  const talkOk = talk => text(talk?.title) && text(talk.audio) && Object.hasOwn(unit.lessons, talk.lesson)
    && Array.isArray(talk.items) && talk.items.length && talk.items.every(itemOk);
  const topicOk = topic => text(topic?.name) && text(topic.tip) && Array.isArray(topic.words) && topic.words.every(text);
  const turnOk = turn => phraseOk(turn) && phraseOk(turn.waiter) && text(turn.task) && Array.isArray(turn.also) && turn.also.every(text);
  const missionOk = mission => text(mission?.title) && text(mission.scene)
    && [mission.who, mission.icon, mission.win].every(value => value === undefined || text(value))
    && Array.isArray(mission.turns) && mission.turns.length && mission.turns.every(turnOk);
  const { talks = [], topics = [], mission = null } = unit ?? {};
  if (unit?.app !== 'greek-player' || unit.kind !== 'unit' || unit.version !== 1 || !text(unit.id) || !text(unit.title)
    || !isObject(unit.words) || !isObject(unit.phrases) || !Object.values(unit.phrases).every(phraseOk)
    || !Array.isArray(unit.lessons) || !unit.lessons.length
    || !unit.lessons.every(lesson => text(lesson?.title) && Array.isArray(lesson.steps) && lesson.steps.length && lesson.steps.every(stepOk))
    || !Array.isArray(talks) || !talks.every(talkOk) || !Array.isArray(topics) || !topics.every(topicOk)
    || (mission !== null && !missionOk(mission)))
    throw new Error('Not a Greek unit file');
  return { ...unit, talks, topics, mission };
}

export function parseProgress(source) {
  const data = JSON.parse(source);
  const { done, scores, days, review, words, skills } = data?.progress ?? {};
  const each = (object, ok) => isObject(object) && Object.values(object).every(ok);
  const results = list => Array.isArray(list) && list.every(result => result === 0 || result === 1);
  if (data?.app !== 'greek-player' || data.kind !== 'progress' || data.version !== 1
    || !Array.isArray(done) || !done.every(text) || !each(scores, Number.isFinite) || !each(days, Number.isFinite)
    || !each(review, entry => [0, 1, 2].includes(entry?.step) && /^\d{4}-\d\d-\d\d$/.test(entry.due))
    || !each(words, results) || !each(skills, results))
    throw new Error('Not a Greek progress backup');
  return { done, scores, days, review, words, skills };
}

// ---- Answers to choose from ----

// Everything taught up to and including this lesson, so wrong answers never use unknown words.
function taught(unit, lesson) {
  return [...new Set(unit.lessons.slice(0, lesson + 1).flatMap(({ steps }) => steps).flatMap(phrasesOf))].map(id => unit.phrases[id]);
}
// The most similar sentences make the best wrong answers.
function similar(phrases, own, random) {
  const score = other => other.filter(word => own.includes(word)).length - Math.abs(other.length - own.length) + random();
  return phrases.map(phrase => [score(wordsOf(phrase.el)), phrase]).sort((a, b) => b[0] - a[0]).map(([, phrase]) => phrase);
}

export function choices(unit, lesson, id, random = Math.random) {
  const right = unit.phrases[id];
  const wrong = similar(taught(unit, lesson).filter(phrase => phrase.en !== right.en), wordsOf(right.el), random);
  return shuffle([...new Set([right, ...wrong].map(phrase => phrase.en))].slice(0, 3), random);
}

export function greekChoices(unit, lesson, items, right, random = Math.random) {
  // Θέλω and Εγώ θέλω, or a sentence and the same words as a question, can both be right: never offer both.
  const meaning = phrase => wordsOf(phrase.el).filter(word => !STRESS.includes(word)).join(' ');
  const result = [right];
  for (const phrase of similar([...items, ...taught(unit, lesson)], wordsOf(right.el), random))
    if (result.length < 3 && result.every(other => meaning(other) !== meaning(phrase))) result.push(phrase);
  return shuffle(result.map(phrase => phrase.el), random);
}

const otherWords = (unit, lesson, sentence, random, most = 2) => {
  const words = wordsOf(sentence);
  // So they're only wrong answers when the sentence already has one.
  const own = words.some(word => STRESS.includes(word)) ? words : [...words, ...STRESS];
  const all = new Set(taught(unit, lesson).flatMap(phrase => wordsOf(phrase.el)));
  return shuffle([...all].filter(word => !own.includes(word)), random).slice(0, most);
};
export const tiles = (unit, lesson, sentence, random = Math.random, extra = 2) =>
  shuffle([...wordsOf(sentence), ...otherWords(unit, lesson, sentence, random, extra)], random);
export const gapWords = (unit, lesson, { id, word }, random = Math.random) =>
  shuffle([word, ...otherWords(unit, lesson, unit.phrases[id].el, random)], random);

// “Please” can go anywhere, and is only needed when the answer has it.
export function isRight(given, { el, also = [] }) {
  const please = 'παρακαλώ', plain = words => words.filter(word => word !== please).join(' ');
  return [el, ...also].map(wordsOf).some(right =>
    plain(right) === plain(given) && (given.includes(please) || !right.includes(please)));
}

// How to answer a question on the CD. One you've had before, you say.
export function talkMode(items, index) {
  const same = item => wordsOf(item.el).join(' ') === wordsOf(items[index].el).join(' ');
  if (items.findIndex(same) < index) return 'say';
  if (wordsOf(items[index].el).length === 1) return 'pick';
  return ['build', 'say', 'pick'][index % 3];
}

// ---- Progress ----

export const remember = (list = [], ok, most) => [...list, ok ? 1 : 0].slice(-most);

// Which words of the right answer were the problem?
export function missedWords(right, given) {
  const missing = right.filter(word => !given.includes(word));
  return [...new Set(missing.length ? missing : right.filter((word, i) => given[i] !== undefined && given[i] !== word))];
}

export function strength(recent = []) {
  if (!recent.length) return 'new';
  return recent.length >= 4 && recent.slice(-4).every(Boolean) ? 'strong' : 'learning';
}

export function weakSpots(topics, words) {
  return topics.map(topic => {
    const results = topic.words.flatMap(word => words[word] ?? []);
    return { ...topic, right: results.filter(Boolean).length, total: results.length };
  }).filter(({ right, total }) => total - right >= 2 && right / total < .85)
    .sort((a, b) => a.right / a.total - b.right / b.total);
}

const dayBefore = (day, count) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
};
export const lastDays = (today, count) => Array.from({ length: count }, (_, i) => dayBefore(today, count - 1 - i));

export function streak(days, today) {
  let day = days[today] ? today : dayBefore(today, 1); // today isn't over yet
  let count = 0;
  for (; days[day]; day = dayBefore(day, 1)) count++;
  return count;
}
