import { SENALES, type TipoDeSenal } from '../modules/comercial/pages/conteo-senal';

/**
 * `[GP.13.3]` (UI.8) Tocar una señal de escaneo: vibrar y sonar el patrón de `SENALES` (`[ICR.Z1.3]`).
 *
 * La TABLA de señales es una sola (`conteo-senal.ts`); esto sólo la reproduce, para que una pantalla de piso que
 * no es el conteo (Checar) no copie el reproductor (ley 9). Lo nativo (`@capacitor/haptics`) lo pasa quien llama,
 * porque es un servicio de Angular. Sin vibración web (iOS) o sin audio, queda lo que haya: nunca truena.
 */
export interface Reproductor {
  /** El `AudioContext` se crea una vez por pantalla, al primer toque (el navegador lo exige tras un gesto). */
  audio: AudioContext | null;
}

export function tocarSenal(
  tipo: TipoDeSenal,
  r: Reproductor,
  nativo?: (h: (typeof SENALES)[TipoDeSenal]['haptic']) => void,
): void {
  const s = SENALES[tipo];
  try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(s.vibrar); } catch { /* sin vibración web */ }
  try { nativo?.(s.haptic); } catch { /* sin háptica nativa */ }
  try {
    const Ctx = typeof window !== 'undefined' ? window.AudioContext : undefined;
    if (!Ctx) return;
    r.audio ??= new Ctx();
    const ctx = r.audio;
    let t = ctx.currentTime;
    for (const [hz, ms] of s.tonos) {
      const osc = ctx.createOscillator();
      const vol = ctx.createGain();
      osc.frequency.value = hz;
      vol.gain.setValueAtTime(0.08, t);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      osc.connect(vol).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + ms / 1000 + 0.01);
      t += ms / 1000 + 0.03;
    }
  } catch { /* sin audio: queda la vibración y lo visual */ }
}
