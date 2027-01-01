import fs from "node:fs";
import assert from "node:assert/strict";
import { radio, cat } from "./radio.mjs";
import { feedback, messages } from "../station/client.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm"),
  convert = await messages(wasm);
const old = process.env.PREVIOUS_WASM
  ? await messages(fs.readFileSync(process.env.PREVIOUS_WASM))
  : null;
const control = (f) => f.k >= 250 || f.k === 248;
async function flight(mode, profile, step = 10000, count = 450) {
  const tx = radio("dist/carousel-" + mode),
    rx = await feedback(wasm);
  const out = [];
  try {
    for (let i = 0; i < count; i++) {
      const t = i * step + (profile === 11 ? i % 7 : 0);
      const frames = (
        await tx.step(
          t,
          typeof profile === "function" ? profile(i) : profile,
          i,
        )
      ).frames;
      out.push(...frames);
      // Start with a working receiver; disconnect the uplink after discovery.
      if (i < 2) {
        const ack = rx(cat(frames), t);
        if (ack.length) {
          assert.equal(ack[3], 245);
          out.push(...(await tx.step(t + 90, -1, 0, Buffer.from(ack))).frames);
        }
      }
    }
    out.push(...(await tx.step(count * step, -2)).frames);
    assert.equal(convert(cat(out)).custom, count);
    const fragments = out.filter(control);
    for (let i = 1; i < fragments.length; i++)
      assert(fragments[i].at - fragments[i - 1].at >= 60000);
    return out;
  } finally {
    tx.close();
  }
}
const trials = Number(process.env.CAROUSEL_TRIALS || 10);
for (const profile of [8, 14, 15]) {
  let baseline, reference, timeline;
  for (const mode of [0, 1, 2, 3]) {
    const frames = await flight(mode, profile);
    const bytes = cat(frames),
      full = convert(bytes),
      fragments = frames.filter(control);
    const size = full.schemas[0].length - 8;
    if (!mode) {
      baseline = bytes.length;
      reference = full.raw;
      timeline = full.timeline;
    }
    assert.equal(bytes.length, baseline);
    assert.equal(full.raw, reference);
    assert.deepEqual(full.timeline, timeline);
    if (old && mode < 3) assert.equal(old(bytes).raw, reference);
    if (mode) {
      const burst = frames.filter(
        (f) => f.at >= 5000 && !(f.at >= 120000 && f.at < 420000),
      );
      const recovered = convert(cat(burst));
      assert.equal(recovered.custom, 419);
      assert.equal(recovered.pending, 0);
    }
    if (profile === 14 && mode)
      fs.writeFileSync("dist/join-" + mode + ".bin", cat(frames.slice(3, 95)));
    assert.equal(fragments.length, 74);
    const lines = full.raw.trimEnd().split("\r\n");
    console.log("flight", size, mode, bytes.length);
    if (mode) {
      const k = Math.ceil(size / (mode === 3 ? 19 : 6));
      const block = fragments.slice(0, k).reverse();
      assert.deepEqual(
        convert(cat([...block, ...block])).schemas,
        full.schemas,
      );
      if (k > 1) {
        const damaged = Buffer.from(block[0].b);
        damaged[damaged.length - 3] ^= 1;
        assert.equal(
          convert(Buffer.concat([damaged, cat(block.slice(1))])).schemas.length,
          0,
        );
        if (mode > 1)
          for (let i = 0; i < k; i++)
            assert.deepEqual(
              convert(cat(fragments.slice(0, k + 1).filter((_, j) => i !== j)))
                .schemas,
              full.schemas,
            );
      }
      const live = await feedback(wasm);
      for (const f of block) live(f.b, f.at);
      assert.equal(live(frames.find((f) => f.k === 247).b, 5000000).length, 0);
    }
    for (const loss of [0, 0.1, 0.3, 0.5, 0.8]) {
      const waits = [];
      let restored = 0,
        received = 0;
      for (let trial = 0; trial < trials; trial++) {
        let seed = 9871 * trial + 1729;
        const rand = () =>
          (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
        const join = 1000 + Math.floor(rand() * 890000);
        const ok = Array.from({ length: 450 }, () => rand() >= loss);
        const extra = Array.from({ length: 450 }, () => rand() >= loss);
        const got = frames.filter(
          (f) =>
            f.at >= join &&
            f.at < join + 3600000 &&
            (f.n ? ok : extra)[f.at / 10000],
        );
        // Recovery time is first decodable fragment prefix, not end of capture.
        const parts = got.filter(control);
        const result = convert(cat(got));
        assert.equal(result.invalid, 0);
        const rows = got.filter((f) => f.n);
        received += rows.length;
        restored += result.custom;
        if (result.schemas.length) {
          let lo = 1,
            hi = parts.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (convert(cat(parts.slice(0, mid))).schemas.length) hi = mid;
            else lo = mid + 1;
          }
          waits.push((parts[lo - 1].at - join) / 1000);
          assert.equal(
            result.raw,
            rows.map((f) => lines[f.ms / 10000] + "\r\n").join(""),
          );
        } else assert.equal(result.pending, rows.length);
      }
      waits.sort((a, b) => a - b);
      console.log(
        "join",
        size,
        mode,
        loss,
        waits.length,
        (waits.reduce((a, b) => a + b, 0) / waits.length).toFixed(1),
        waits[Math.ceil(trials * 0.95) - 1] ?? ">3600",
        restored,
        received,
      );
    }
  }
}
for (const mode of [0, 1, 2, 3]) {
  const fast = await flight(mode, 8, 100, 1800);
  assert.equal(cat(fast).length, 18248);
  if (mode === 3) {
    assert.deepEqual(
      fast.filter(control).map((f) => f.k),
      [253, 253],
    );
    const late = fast.filter((f) => f.at >= 5000);
    const recovered = convert(cat(late));
    assert.equal(recovered.pending, 0);
    assert.equal(
      recovered.custom,
      late.reduce((sum, f) => sum + f.n, 0),
    );
    assert.equal(
      recovered.raw,
      convert(cat(fast)).raw.slice(-recovered.raw.length),
    );
  }
  if (mode) {
    const delayed = await flight(mode, 11, 100, 1800);
    assert.equal(convert(cat(delayed)).custom, 1800);
    if (mode === 3) assert(delayed.some((f) => f.k === 252));
    const multi = await flight(mode, (i) => (i % 2 ? 14 : 8), 1000, 1800);
    const parts = multi.filter(control);
    assert.equal(convert(cat(parts)).schemas.length, 2);
    assert.equal(convert(cat(multi.filter((f) => f.at >= 5000))).custom, 1795);
  }
}
