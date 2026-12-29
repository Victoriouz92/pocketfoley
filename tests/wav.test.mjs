import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../src/lib/wav.ts';

function source(left, right) {
  return { length: left.length, numberOfChannels: right ? 2 : 1, sampleRate: 48000,
    getChannelData: ch => Float32Array.from(ch ? right : left) };
}
async function pcm(buffer, bits = 16, channels = 1, normalize = false, loop) {
  const blob = encodeWav(buffer, { bits, channels, normalize }, loop);
  assert.equal(blob.type, 'audio/wav');
  return Buffer.from(await blob.arrayBuffer());
}

for (const channels of [1, 2]) for (const bits of [16, 24]) {
  test(`PCM header and signed extremes ${channels}ch ${bits}bit`, async () => {
    const b = await pcm(source([-2, 0, 2]), bits, channels);
    const stride = channels * bits / 8;
    assert.equal(b.toString('ascii', 0, 4), 'RIFF');
    assert.equal(b.readUInt32LE(4), b.length - 8);
    assert.equal(b.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(b.readUInt16LE(22), channels);
    assert.equal(b.readUInt32LE(24), 48000);
    assert.equal(b.readUInt32LE(28), 48000 * stride);
    assert.equal(b.readUInt16LE(32), stride);
    assert.equal(b.readUInt16LE(34), bits);
    assert.equal(b.readUInt32LE(40), stride * 3);
    assert.equal(b.length, 44 + stride * 3 + stride % 2);
    assert.equal(b.readIntLE(44, bits / 8), -(2 ** (bits - 1)));
    assert.equal(b.readIntLE(44 + 2 * stride, bits / 8), 2 ** (bits - 1) - 1);
  });
}
test('downmix before peak normalization', async () => {
  const b = await pcm(source([1, 0.1], [-1, 0.1]), 16, 1, true);
  assert.equal(b.readInt16LE(44), 0);
  assert.equal(b.readInt16LE(46), Math.round(32768 * 10 ** -0.05));
});
test('nonfinite samples and silence', async () => {
  const b = await pcm(source([NaN, Infinity, 0]), 24, 2, true);
  assert.ok(b.subarray(44).every(v => v === 0));
});
test('tail folds into loop and short mixes are padded', async () => {
  const b = await pcm(source([0.25, 0, 0.25, -0.5]), 16, 1, false, 2 / 48000);
  assert.equal(b.length, 48);
  assert.equal(b.readInt16LE(44), 16384);
  assert.equal(b.readInt16LE(46), -16384);
  const padded = await pcm(source([1]), 24, 2, false, 240 / 137);
  assert.equal(padded.readUInt32LE(40), 6 * Math.round(48000 * 240 / 137));
  assert.ok(padded.subarray(50).every(x => x === 0));
});
test('invalid length rejected', () => {
  for (const value of [-1, NaN, 0, Infinity]) assert.throws(() => encodeWav(source([1]), undefined, value));
});
