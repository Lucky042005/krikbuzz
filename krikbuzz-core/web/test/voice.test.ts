import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listen, speak, stopSpeaking, recognitionSupported, speechSupported, errorMessage } from '../lib/voice.ts';

class FakeRec { static last: FakeRec; lang = ''; onresult: any; onerror: any; onend: any; stopped = false;
  constructor() { FakeRec.last = this; } start() {} stop() { this.stopped = true; this.onend(); } }
const synth = () => { const calls: string[] = []; class U { text: string; lang = ''; onend: any; onerror: any; constructor(t: string) { this.text = t; } }
  return { calls, w: { SpeechSynthesisUtterance: U, speechSynthesis: { speak: (u: any) => calls.push(`speak:${u.text}`), cancel: () => calls.push('cancel') } } }; };

test('support detection and unsupported fallback', () => {
  assert.equal(recognitionSupported({}), false);
  assert.equal(recognitionSupported({ webkitSpeechRecognition: FakeRec }), true);
  assert.equal(speechSupported({}), false);
});

test('recognised text, errors and stopping', () => {
  const got: string[] = [], errors: string[] = []; let ended = 0;
  const h = listen({ w: { SpeechRecognition: FakeRec }, lang: 'en-IN', onText: t => got.push(t), onError: m => errors.push(m), onEnd: () => ended++ });
  assert.equal(FakeRec.last.lang, 'en-IN');
  FakeRec.last.onresult({ results: [[{ transcript: '  who is the top scorer ' }]] });
  FakeRec.last.onerror({ error: 'not-allowed' }); FakeRec.last.onerror({ error: 'aborted' });
  h.stop();
  assert.deepEqual(got, ['who is the top scorer']);
  assert.match(errors[0], /blocked/); assert.equal(errors[1], '');
  assert.equal(ended, 1); assert.equal(FakeRec.last.stopped, true);
  assert.match(errorMessage('something-new'), /Type your question/);
});

test('speaking, replaying and stopping', () => {
  const { calls, w } = synth(); let ended = 0;
  speak('The score is 6/0.', { w, onEnd: () => ended++ });
  speak('The score is 6/0.', { w, onEnd: () => ended++ }); // replay cancels the first
  stopSpeaking(w);
  assert.deepEqual(calls, ['cancel', 'speak:The score is 6/0.', 'cancel', 'speak:The score is 6/0.', 'cancel']);
});
