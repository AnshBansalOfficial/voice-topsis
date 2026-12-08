// Raw capture: browser voice processing off (AGC, noise suppression, echo cancel), PCM kept
// in memory and encoded as WAV.

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12)

export function playNotes(notes: { start: number; end: number; midi: number }[], from = 0): () => void {
  const ctx = new AudioContext()
  const t0 = ctx.currentTime + 0.1
  for (const n of notes) {
    if (n.end < from) continue
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'triangle'; o.frequency.value = midiHz(n.midi)
    const a = t0 + Math.max(0, n.start - from), b = t0 + (n.end - from)
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.2, a + 0.02)
    g.gain.setValueAtTime(0.2, b - 0.03); g.gain.linearRampToValueAtTime(0, b)
    o.connect(g).connect(ctx.destination); o.start(a); o.stop(b + 0.05)
  }
  return () => { void ctx.close() }
}

/** Starting note (held) then a 3-beat count-in; resolves when the singer should start. */
export async function startingNoteAndCountIn(midi: number | null, beat = 0.8): Promise<void> {
  const ctx = new AudioContext()
  let t = ctx.currentTime + 0.1
  if (midi !== null) {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'triangle'; o.frequency.value = midiHz(midi)
    g.gain.setValueAtTime(0.25, t); g.gain.setValueAtTime(0.25, t + 1.4); g.gain.linearRampToValueAtTime(0, t + 1.6)
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 1.7); t += 2.0
  }
  for (let i = 0; i < 3; i++) {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.value = i === 2 ? 1320 : 880
    g.gain.setValueAtTime(0.2, t + i * beat); g.gain.exponentialRampToValueAtTime(0.001, t + i * beat + 0.08)
    o.connect(g).connect(ctx.destination); o.start(t + i * beat); o.stop(t + i * beat + 0.1)
  }
  const wait = (t + 3 * beat - ctx.currentTime) * 1000
  await new Promise(r => setTimeout(r, wait))
  await ctx.close()
}

const WORKLET = `class Cap extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true }
}
registerProcessor('cap', Cap)`

export interface Capture {
  /** Start keeping audio (call after the count-in, so the starting note and clicks aren't in the take). */
  arm: () => void
  stop: () => Promise<{ wav: Blob; seconds: number }>
  /** Release the mic without keeping anything (leaving the page mid-take). */
  cancel: () => void
  level: () => number
  settings: Record<string, unknown>
}

const BLUETOOTH = /bluetooth|airpods|buds|headset|hands-?free|bt /i

export async function startCapture(): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  })
  const track = stream.getAudioTracks()[0]
  const applied = track.getSettings()
  const settings: Record<string, unknown> = {
    device: track.label, echoCancellation: applied.echoCancellation, noiseSuppression: applied.noiseSuppression,
    autoGainControl: applied.autoGainControl, sampleRate: applied.sampleRate,
    bluetooth: BLUETOOTH.test(track.label),
    processing_on: Boolean(applied.echoCancellation || applied.noiseSuppression || applied.autoGainControl),
  }
  const ctx = new AudioContext()
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try { await ctx.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
  const src = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'cap')
  const chunks: Float32Array[] = []
  let peak = 0, armed = false, closed = false
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (armed) chunks.push(e.data)
    let m = 0
    for (const v of e.data) m = Math.max(m, Math.abs(v))
    peak = Math.max(m, peak * 0.9)
  }
  src.connect(node)
  const release = async () => {
    if (closed) return
    closed = true
    src.disconnect(); node.disconnect(); stream.getTracks().forEach(t => t.stop())
    await ctx.close()
  }
  return {
    settings,
    level: () => peak,
    arm: () => { chunks.length = 0; armed = true },
    cancel: () => { void release() },
    stop: async () => {
      const sr = ctx.sampleRate
      await release()
      const n = chunks.reduce((a, c) => a + c.length, 0)
      const pcm = new Float32Array(n)
      let o = 0
      for (const c of chunks) { pcm.set(c, o); o += c.length }
      return { wav: encodeWav(pcm, sr), seconds: n / sr }
    },
  }
}

function encodeWav(pcm: Float32Array, sr: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf)
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  s(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); s(8, 'WAVE'); s(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  s(36, 'data'); v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true)
  }
  return new Blob([buf], { type: 'audio/wav' })
}
