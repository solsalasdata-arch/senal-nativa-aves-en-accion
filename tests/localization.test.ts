import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOG_BIRDS_DATA, CHECKPOINTS_DATA, INITIAL_MISSIONS, TRIVIA_QUESTIONS, TUCAN_CONSIGNAS_QUESTIONS } from '../src/data/birdsData';
import { localizeCatalogBird, localizeCheckpoint, localizeDifficultyLabel, localizeMission, localizeTriviaQuestions, localizeTucanConsignas } from '../src/utils/i18n';

test('English field guide translates descriptions without changing species identity or evidence', () => {
  const original = CATALOG_BIRDS_DATA.find(bird => bird.catalogNumber === '001')!;
  const translated = localizeCatalogBird(original, 'en');
  assert.equal(translated.habitat, 'Clearings, trail edges, and park groves');
  assert.match(translated.hints.morphology, /crest/);
  assert.partialDeepStrictEqual(translated, {
    id: original.id, image: original.image, audioUrl: original.audioUrl, scientificName: original.scientificName,
  });
  assert.equal(localizeCatalogBird(original, 'es'), original);
  const unknown = { ...original, catalogNumber: 'untranslated' };
  assert.equal(localizeCatalogBird(unknown, 'en'), unknown);
});

test('English quizzes translate options in place so the scored answer remains aligned', () => {
  for (const [localize, questions] of [
    [localizeTriviaQuestions, TRIVIA_QUESTIONS],
    [localizeTucanConsignas, TUCAN_CONSIGNAS_QUESTIONS],
  ] as const) {
    assert.equal(localize(questions, 'es'), questions);
    assert.deepEqual(localize([], 'en'), []);
    const unknown = { ...questions[0], id: -1 };
    const english = localize([...questions, unknown], 'en');
    assert.equal(english.at(-1), unknown);
    for (const [index, original] of questions.entries()) {
      const translated = english[index];
      assert.notEqual(translated.question, original.question);
      assert.equal(translated.id, original.id);
      assert.equal(translated.correctIndex, original.correctIndex);
      assert.equal(translated.options.length, original.options.length);
      assert.notEqual(translated.options[original.correctIndex], original.options[original.correctIndex]);
    }
  }
});

test('English missions and stations keep identifiers and reward or answer rules intact', () => {
  assert.deepEqual(INITIAL_MISSIONS.map(mission => localizeDifficultyLabel(mission.difficulty, 'en')),
    ['Easy', 'Medium', 'Challenging']);
  assert.equal(localizeDifficultyLabel('Custom', 'en'), 'Custom');
  assert.equal(localizeDifficultyLabel('Fácil', 'es'), 'Fácil');
  for (const original of INITIAL_MISSIONS) {
    assert.equal(localizeMission(original, 'es'), original);
    const translated = localizeMission(original, 'en');
    assert.notEqual(translated.title, original.title);
    assert.equal(translated.id, original.id);
  }
  const unknownMission = { ...INITIAL_MISSIONS[0], id: 'untranslated' };
  assert.equal(localizeMission(unknownMission, 'en'), unknownMission);
  const original = CHECKPOINTS_DATA[0];
  const translated = localizeCheckpoint(original, 'en');
  assert.equal(translated.id, original.id);
  assert.notEqual(translated.challenge.question, original.challenge.question);
  assert.equal(translated.challenge.correctIndex, original.challenge.correctIndex);
  assert.equal(localizeCheckpoint(original, 'es'), original);
  const unknownStation = { ...original, id: -1 };
  assert.equal(localizeCheckpoint(unknownStation, 'en').challenge, unknownStation.challenge);
});
