import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { eventText } from '../dist/core/types.js';

// The store keeps a question in English, one part per line. The reader sees
// its labels in their language, and the words of the question as written.
const kept =
  'Which screen?\n\n1. Before\n2. After\nRecommended: After\nAudience: manager\nAttached: before.png, tone.wav';

test('A question kept in the history reads in French', () => {
  assert.deepEqual(eventText('ask', kept, 'fr'), {
    name: 'Question',
    detail:
      'Which screen?\n\n1. Before\n2. After\nRecommandé : After\nPour : un responsable\nJoint : before.png, tone.wav',
  });
  assert.equal(
    eventText('ask', 'One question too many. Clarify the ticket. ' + kept, 'fr').detail.split('\n')[0],
    'Une question de trop. Préciser le ticket. Which screen?',
  );
});

test('A question kept in the history is left as stored in English', () => {
  assert.equal(eventText('ask', kept, 'en').detail, kept);
});
