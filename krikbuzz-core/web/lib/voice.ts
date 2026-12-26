// Thin wrappers over the browser's speech APIs. No audio is recorded or sent to Krikbuzz.
type W = any;
export const recognitionSupported = (w: W = globalThis) => !!(w.SpeechRecognition ?? w.webkitSpeechRecognition);
export const speechSupported = (w: W = globalThis) => !!w.speechSynthesis && !!w.SpeechSynthesisUtterance;

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser settings, or type your question.',
  'service-not-allowed': 'Voice input is blocked by your browser or device. Type your question instead.',
  'audio-capture': 'No microphone was found. Type your question instead.',
  'no-speech': "I didn't hear anything. Press the microphone and try again.",
  network: "The browser's speech service could not be reached. Type your question instead.",
  'language-not-supported': 'This browser cannot recognise that language. Type your question instead.',
};
export const errorMessage = (code: string) => code === 'aborted' ? '' : ERRORS[code] ?? 'Voice input failed. Type your question instead.';

export function listen(o: { onText: (t: string) => void; onError: (m: string) => void; onEnd: () => void; lang?: string; w?: W }) {
  const w = o.w ?? globalThis, Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const rec = new Ctor();
  rec.lang = o.lang ?? 'en-US'; rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
  rec.onresult = (e: any) => { const t = String(e.results?.[0]?.[0]?.transcript ?? '').trim(); if (t) o.onText(t); };
  rec.onerror = (e: any) => o.onError(errorMessage(e.error));
  rec.onend = o.onEnd;
  try { rec.start(); } catch { o.onError('Voice input could not start. Try again.'); o.onEnd(); }
  return { stop: () => { try { rec.stop(); } catch {} } };
}

export function speak(text: string, o: { onEnd: () => void; lang?: string; w?: W }) {
  const w = o.w ?? globalThis;
  w.speechSynthesis.cancel();
  const u = new w.SpeechSynthesisUtterance(text);
  u.lang = o.lang ?? 'en-US'; u.onend = u.onerror = o.onEnd;
  w.speechSynthesis.speak(u);
}
export const stopSpeaking = (w: W = globalThis) => w.speechSynthesis?.cancel();
