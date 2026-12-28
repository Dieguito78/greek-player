const TYPES = ['new', 'choose', 'match', 'build', 'gap', 'say'];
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
  if (unit?.app !== 'greek-player' || unit.kind !== 'unit' || unit.version !== 1 || !text(unit.id) || !text(unit.title)
    || !isObject(unit.words) || !isObject(unit.phrases) || !Object.values(unit.phrases).every(phraseOk)
    || !Array.isArray(unit.lessons) || !unit.lessons.length
    || !unit.lessons.every(lesson => text(lesson?.title) && Array.isArray(lesson.steps) && lesson.steps.length && lesson.steps.every(stepOk)))
    throw new Error('Not a Greek unit file');
  return unit;
}

// Everything taught up to and including this lesson, so wrong answers never use unknown words.
function taught(unit, lesson) {
  return [...new Set(unit.lessons.slice(0, lesson + 1).flatMap(({ steps }) => steps).flatMap(phrasesOf))];
}

export function choices(unit, lesson, id, random = Math.random) {
  const right = unit.phrases[id], own = wordsOf(right.el);
  // The most similar meanings make the best wrong answers.
  const score = phrase => {
    const other = wordsOf(phrase.el);
    return other.filter(word => own.includes(word)).length - Math.abs(other.length - own.length) + random();
  };
  const wrong = taught(unit, lesson).map(other => unit.phrases[other]).filter(phrase => phrase.en !== right.en)
    .map(phrase => [score(phrase), phrase.en]).sort((a, b) => b[0] - a[0]).map(([, en]) => en);
  return shuffle([right.en, ...new Set(wrong)].slice(0, 3), random);
}

const otherWords = (unit, lesson, id, random) => {
  const own = wordsOf(unit.phrases[id].el);
  const all = new Set(taught(unit, lesson).flatMap(other => wordsOf(unit.phrases[other].el)));
  return shuffle([...all].filter(word => !own.includes(word)), random).slice(0, 2);
};
export const tiles = (unit, lesson, id, random = Math.random) =>
  shuffle([...wordsOf(unit.phrases[id].el), ...otherWords(unit, lesson, id, random)], random);
export const gapWords = (unit, lesson, { id, word }, random = Math.random) =>
  shuffle([word, ...otherWords(unit, lesson, id, random)], random);

export function streak(days, today) {
  const date = new Date(`${today}T12:00:00Z`);
  const key = () => date.toISOString().slice(0, 10);
  const back = () => date.setUTCDate(date.getUTCDate() - 1);
  if (!days[key()]) back(); // today isn't over yet
  let count = 0;
  while (days[key()]) { count++; back(); }
  return count;
}
