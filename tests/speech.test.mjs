import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)?.[1];
assert.ok(script, 'OvozAI application script should exist');

function createApp() {
  const elements = {
    txt: { value: '', addEventListener() {} },
    voice: { value: '', innerHTML: '', appendChild() {} },
    rate: { value: '1' },
    status: { textContent: '' },
    stats: { innerHTML: '' },
  };
  const calls = [];
  const speechSynthesis = {
    getVoices: () => [],
    addEventListener() {},
    cancel() {},
    speak: utterance => calls.push(utterance),
    pause() {},
    resume() {},
  };
  class MockUtterance { constructor(text) { this.text = text; } }
  const context = {
    document: { getElementById: id => elements[id] },
    window: { speechSynthesis: true, SpeechSynthesisUtterance: true },
    speechSynthesis,
    SpeechSynthesisUtterance: MockUtterance,
  };
  vm.createContext(context);
  vm.runInContext(script, context);
  return { context, elements, calls };
}

test('splits long text into speech chunks without cutting words', () => {
  const app = createApp();
  const text = Array.from({ length: 80 }, (_, i) => `so‘z${i}`).join(' ');
  const chunks = app.context.splitText(text);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 220));
  assert.equal(chunks.join(' '), text);
});

test('queues each chunk and advances after the previous utterance ends', () => {
  const app = createApp();
  app.elements.txt.value = Array.from({ length: 70 }, () => 'Salom.').join(' ');
  app.context.speak();
  assert.equal(app.calls.length, 1);
  assert.ok(app.calls[0].text.length <= 220);
  let completed = 0;
  while (!/tugadi/.test(app.elements.status.textContent) && completed < 20) {
    const utterance = app.calls[completed];
    assert.ok(utterance, 'each speech chunk should be queued');
    utterance.onend();
    completed += 1;
  }
  assert.ok(completed < 20, 'speech queue should finish within the test limit');
  assert.equal(app.calls.length, completed);
  assert.match(app.elements.status.textContent, /tugadi/);
});

test('pause and resume controls do not clear the active queue', () => {
  const app = createApp();
  app.elements.txt.value = 'Salom. Yaxshimisiz?';
  app.context.speak();
  app.context.pauseSpeak();
  assert.match(app.elements.status.textContent, /pauzada/);
  app.context.resumeSpeak();
  assert.match(app.elements.status.textContent, /davom etmoqda/);
  assert.equal(app.calls.length, 1);
});

test('ignores cancellation callbacks from an older speech run', () => {
  const app = createApp();
  app.elements.txt.value = 'Old text.';
  app.context.speak();
  const oldUtterance = app.calls[0];

  app.elements.txt.value = 'New text.';
  app.context.speak();
  const newUtterance = app.calls[1];

  oldUtterance.onerror({ error: 'canceled' });
  newUtterance.onend();
  assert.match(app.elements.status.textContent, /tugadi/);
});
