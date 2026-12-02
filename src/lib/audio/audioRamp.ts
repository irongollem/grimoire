// The one ramp every effect parameter moves with.
//
// Anchor-before-ramp (cancelScheduledValues + setValueAtTime at the current value, then ramp) so repeated calls
// mid-ramp never produce a discontinuity or a click. Linear, because effect parameters (cutoffs, Q, gains of a body
// stage) are not loudness fades to or from silence, so there is no zero-target hazard to design around. Kept apart
// from audioEngine.ts so the body stage can ramp the same way without importing the engine.

export function scheduleLinear(param: AudioParam, ctx: BaseAudioContext, target: number, rampMs: number): void {
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  const rampS = Math.max(rampMs, 0) / 1000;
  if (rampS <= 0) {
    param.setValueAtTime(target, now);
    return;
  }
  param.linearRampToValueAtTime(target, now + rampS);
}
