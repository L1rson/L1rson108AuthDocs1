// Sound made on the spot, no recordings. Off until asked for. It follows the scene: open air above, muffled water below.
export function createSound() {
  const ctx = new AudioContext(), out = ctx.createGain(), limit = ctx.createDynamicsCompressor(), tone = ctx.createBiquadFilter()
  out.gain.value = 0; tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = .4
  tone.connect(out).connect(limit).connect(ctx.destination)
  const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = noise.getChannelData(0); let b = 0
  for (let i = 0; i < d.length; i++) { b = .985 * b + .15 * (Math.random() * 2 - 1) * .2; d[i] = b * 3 }
  // room
  const ir = ctx.createBuffer(2, ctx.sampleRate * 3.2, ctx.sampleRate); for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 2.8) }
  const room = ctx.createConvolver(); room.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .32; room.connect(wet).connect(tone)
  const layer = (freq, q, gain, rate) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain(); s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain; l.frequency.value = rate; lg.gain.value = gain * .55; l.connect(lg).connect(g.gain); s.connect(f).connect(g).connect(tone); s.start(0, Math.random() * 3); l.start(); return g }
  const wind = layer(520, .5, .5, .07), water = layer(240, .8, .34, .16)
  // a slow open chord; the sea floor adds the low octave
  const pads = [110, 164.8, 220, 277.2, 329.6].map((f, i) => { const g = ctx.createGain(); g.gain.value = .02; for (const cents of [-5, 4]) { const o = ctx.createOscillator(); o.type = i < 2 ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = cents; o.connect(g); o.start() } const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = .031 + i * .017; lg.gain.value = .013; l.connect(lg).connect(g.gain); l.start(); g.connect(tone); g.connect(room); return g })
  const low = ctx.createOscillator(), lowG = ctx.createGain(); low.frequency.value = 55; lowG.gain.value = 0; low.connect(lowG).connect(out); low.start()
  const pluck = (f, k = 1) => { const t = ctx.currentTime, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o2.frequency.value = f * 2.76; const g2 = ctx.createGain(); g2.gain.value = .22; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.11 * k, t + .006); g.gain.exponentialRampToValueAtTime(.0005, t + 1.9); o.connect(g); o2.connect(g2).connect(g); g.connect(tone); g.connect(room); o.start(t); o2.start(t); o.stop(t + 2); o2.stop(t + 2) }
  const splash = () => { const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(260, t + 1.1); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.5, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + 1.3); s.connect(f).connect(g); g.connect(out); g.connect(room); s.start(t, Math.random() * 2); s.stop(t + 1.4) }
  let below = false, station = -1
  return {
    on() { ctx.resume(); out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(.55, ctx.currentTime, .5) },
    off() { out.gain.setTargetAtTime(0, ctx.currentTime, .18); setTimeout(() => { if (out.gain.value < .02) ctx.suspend() }, 1200) },
    surface(under) { if (under === below) return; below = under; const t = ctx.currentTime; tone.frequency.setTargetAtTime(under ? 620 : 5200, t, .25); wind.gain.setTargetAtTime(under ? .04 : .5, t, .3); water.gain.setTargetAtTime(under ? .8 : .34, t, .3); lowG.gain.setTargetAtTime(under ? .1 : 0, t, .8); splash() },
    station(i) { if (i === station) return; if (station >= 0) pluck([440, 329.6, 277.2, 554.4, 659.3, 880][i] ?? 440); station = i },
    tick(i = 0) { pluck([440, 554.4, 659.3, 880, 987.8, 1108.7, 1318.5][i % 7], .55) }
  }
}
