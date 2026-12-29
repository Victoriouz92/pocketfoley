export interface WavOptions {
  bits: 16 | 24;
  channels: 1 | 2;
  normalize: boolean;
}

export const defaultWav: WavOptions = { bits: 16, channels: 2, normalize: true };

type Samples = Pick<AudioBuffer, 'getChannelData' | 'length' | 'numberOfChannels' | 'sampleRate'>;

/** Fold ring-out into the next cycle, or pad a short pattern to exactly one cycle. */
export function encodeWav(buffer: Samples, format = defaultWav, loopSeconds?: number): Blob {
  const { bits, channels, normalize } = format;
  const { sampleRate, length } = buffer;
  const frames = loopSeconds === undefined ? length : Math.round(sampleRate * loopSeconds);
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > sampleRate * 600) throw new RangeError('Invalid duration');
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const data = new Float32Array(frames * channels);
  for (let i = 0; i < length; i++) {
    const j = (i % frames) * channels;
    const l = Number.isFinite(left[i]) ? left[i]! : 0;
    const r = Number.isFinite(right[i]) ? right[i]! : 0;
    data[j] = data[j]! + (channels === 1 ? (l + r) / 2 : l);
    if (channels === 2) data[j + 1] = data[j + 1]! + r;
  }

  let peak = 0;
  if (normalize) for (const x of data) peak = Math.max(peak, Math.abs(x));
  const gain = peak > 1e-8 ? 10 ** (-1 / 20) / peak : 1;
  const bytes = bits / 8;
  const size = data.length * bytes;
  // RIFF chunks are word-aligned, but the data length excludes padding.
  const view = new DataView(new ArrayBuffer(44 + size + size % 2));
  function tag(offset: number, name: string) {
    for (let i = 0; i < name.length; i++) view.setUint8(offset + i, name.charCodeAt(i));
  }
  tag(0, 'RIFF');
  view.setUint32(4, view.byteLength - 8, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytes, true);
  view.setUint16(32, channels * bytes, true);
  view.setUint16(34, bits, true);
  tag(36, 'data');
  view.setUint32(40, size, true);
  const scale = 2 ** (bits - 1);
  let offset = 44;
  for (const sample of data) {
    const value = Math.max(-scale, Math.min(scale - 1, Math.round(sample * gain * scale)));
    view.setUint16(offset, value & 0xffff, true);
    if (bits === 24) view.setUint8(offset + 2, value >> 16);
    offset += bytes;
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}
