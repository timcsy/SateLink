import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { radio, split, cat, empty } from "./radio.mjs";
import { feedback, messages, station } from "../station/client.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm"),
  oldWasm = process.env.BASELINE_WASM
    ? fs.readFileSync(process.env.BASELINE_WASM)
    : wasm;
const convert = await messages(wasm),
  decode = await station(wasm);
const text = execFileSync("dist/fixture", ["8", "0"], {
  env: { ...process.env, SL_LONG: "1" },
})
  .toString()
  .trimEnd()
  .split("\r\n");
const seed = convert(execFileSync("dist/fixture", ["8", "1"])).schemas;
const expected = (frames) =>
  frames
    .flatMap((f) =>
      Array.from({ length: f.n }, (_, i) => text[f.ms / 100 + i] + "\r\n"),
    )
    .join("");
const filtered = (frames, k) => frames.filter((f) => f.k === k);
const samples = (frames) => frames.reduce((s, f) => s + f.n, 0);
const stats = (frames) => {
  let finish = 0;
  const latency = [];
  for (const f of frames) {
    finish = Math.max(f.at, finish) + (f.b.length * 10000) / 9600;
    for (let i = 0; i < f.n; i++) latency.push(finish - f.ms - 100 * i);
  }
  const first = latency[0],
    mean = latency.reduce((s, x) => s + x, 0) / latency.length;
  latency.sort((a, b) => a - b);
  return [first, mean, latency[Math.ceil(latency.length * 0.95) - 1]].map((t) =>
    Number(t.toFixed(2)),
  );
};
// TX current replaces RX current during serialization. This is a sensitivity
// model, not a measurement of the RF module, CPU, or the flight power rail.
const energy = (bytes, seconds) =>
  Number(
    (3.3 * (0.015 * seconds + ((0.1 - 0.015) * bytes * 10) / 9600)).toFixed(4),
  );
async function simulation(old, run) {
  const tx = radio(
    old ? process.env.BASELINE_DUPLEX || "dist/duplex" : "dist/stable",
  );
  const link = await feedback(old ? oldWasm : wasm);
  try {
    return await run(
      async ({
        count = 160,
        trial = 0,
        loss = 0,
        reverse = 0,
        join = -1,
        cut = Infinity,
        profile = 8,
        dropFirstRequest = false,
        dropRebind = false,
      } = {}) => {
        await tx.step(0, -3, 1);
        link(empty, 0, true);
        let forwardSeed = 1729 + trial * 9871,
          backSeed = 13 + trial * 8929;
        const sendOk = () =>
          (forwardSeed = (Math.imul(forwardSeed, 1664525) + 1013904223) >>> 0) /
            2 ** 32 >=
          loss;
        const reverseOk = () =>
          (backSeed = (Math.imul(backSeed, 1664525) + 1013904223) >>> 0) /
            2 ** 32 >=
          reverse;
        const sent = [],
          up = [],
          states = [];
        let received = [],
          before = 0,
          wait = null;
        const deliver = (frame) => {
          sent.push(frame);
          if (
            !sendOk() ||
            (dropRebind &&
              frame.k === 244 &&
              frame.at >= join &&
              frame.at < join + 1000)
          )
            return false;
          received.push(frame);
          if (frame.k === 244 && join >= 0 && frame.at >= join && wait === null)
            wait = frame.at - join;
          return true;
        };
        for (let i = 0; i < count; i++) {
          const t = i * 100;
          if (t === join) {
            link(empty, t, true);
            received = [];
            before = up.length;
          }
          const step = await tx.step(
            t,
            typeof profile === "function" ? profile(i) : profile,
            i,
          );
          states.push(step.state);
          const delivered = step.frames.filter(deliver);
          const replies = split(Buffer.from(link(cat(delivered), t)), t);
          if (
            old &&
            !process.env.BASELINE_WASM &&
            t > 0 &&
            t % 2000 === 0 &&
            !replies.some((f) => f.k === 231) &&
            received.length
          )
            replies.push({ k: 231, b: Buffer.alloc(23) });
          const arrived = [];
          for (const f of replies) {
            up.push(f);
            const ok = reverseOk();
            if (
              t >= cut ||
              !ok ||
              (dropFirstRequest &&
                f.k === 249 &&
                filtered(up, 249).length === 1)
            )
              continue;
            if (f.k !== 231) arrived.push(f);
          }
          if (arrived.length) {
            const result = await tx.step(t + 90, -1, 0, cat(arrived));
            states.push(result.state);
            result.frames.forEach(deliver);
          }
        }
        (await tx.step(count * 100, -2)).frames.forEach(deliver);
        const receivedBytes = cat(received);
        const r = receivedBytes.length
          ? convert(receivedBytes)
          : { custom: 0, pending: 0, raw: "" };
        if (profile === 8) {
          assert.equal(r.custom + r.pending, samples(received));
          assert.equal(
            r.raw,
            filtered(received, 244).length ? expected(received) : "",
          );
          if (r.pending)
            assert.equal(
              convert(receivedBytes, { schemas: seed }).raw,
              expected(received),
            );
        }
        return { sent, up, states, received, r, wait, before };
      },
    );
  } finally {
    tx.close();
  }
}
for (const old of [true, false])
  await simulation(old, async (run) => {
    for (const reverse of [0, 1]) {
      const { sent, up, states, r } = await run({ count: 1800, reverse });
      assert.equal(r.custom, 1800);
      assert.equal(decode(cat(sent)).unknown, 0);
      const down = cat(sent).length;
      // Offline CI can reproduce the previous 23 B E7 every two seconds even
      // if the previous WASM artifact was not retained.
      const rate =
        old && !process.env.BASELINE_WASM
          ? 89 * 23
          : cat(filtered(up, 231)).length;
      const back = rate + cat(up.filter((f) => f.k !== 231)).length;
      console.log({
        old,
        reverse,
        down,
        back,
        rate,
        ack: filtered(up, 245).length,
        maps: filtered(sent, 244).length,
        versions: r.versions,
        latency: stats(sent),
        flightJ: energy(down, 180),
        groundJ: energy(back, 180),
      });
      if (!old && !reverse) {
        assert.equal(filtered(sent, 244).length, 1);
        assert.deepEqual(
          filtered(sent, 248).map((f) => f.ms),
          [60000, 120000],
        );
        assert.equal(up.length, 1);
        assert.equal(filtered(sent, 248).length, 2);
        assert.equal(r.timeline.split("\r\n").length, 1802);
        fs.writeFileSync("dist/stable.bin", cat(sent));
      }
      if (reverse) assert(states.includes(3));
      for (const loss of [0, 0.1, 0.3, 0.5, 0.8]) {
        let cold = 0,
          warm = 0,
          down = 0,
          back = 0;
        for (let trial = 0; trial < 100; trial++) {
          const x = await run({ trial, loss, reverse });
          cold += x.r.custom;
          warm += samples(x.received);
          down += cat(x.sent).length;
          back += cat(x.up).length;
        }
        console.log(
          "loss",
          old,
          reverse,
          loss,
          cold,
          warm,
          down / 100,
          back / 100,
        );
      }
    }
    for (const [reverse, cut] of [
      [0, Infinity],
      [1, Infinity],
      [0, 1000],
    ]) {
      const x = await run({ join: 5000, reverse, cut });
      console.log(
        "rejoin",
        old,
        reverse,
        cut,
        x.wait,
        x.r.custom,
        x.r.pending,
        filtered(x.up, 249).length,
      );
      if (!old && cut === 1000) {
        assert(x.r.pending > 0);
        assert(!x.r.custom);
      } else assert.equal(x.r.custom, samples(x.received));
    }
    if (old) return;
    for (const option of [{ dropFirstRequest: true }, { dropRebind: true }]) {
      const x = await run({ join: 5000, ...option });
      assert.equal(x.r.custom, samples(x.received));
      assert(filtered(x.up, 249).length >= 2);
      console.log("retry", option, x.wait);
    }
    const x = await run({ cut: 1000, count: 800 });
    assert.equal(x.r.custom, 800);
    assert.equal(x.up.length, 1);
    const changed = await run({ profile: (i) => (i < 70 ? 8 : 0) });
    assert.equal(changed.r.custom, 160);
    assert.equal(changed.r.schemas.length, 2);
    assert.equal(filtered(changed.sent, 244).length, 2);
    console.log("stable, fallback, late join and incremental schema change OK");
  });

// Verify mixed legacy traffic still gets rate reports. The version-only path
// should stay silent when preloaded and must request on a guard mismatch.
const capture = split(fs.readFileSync("dist/stable.bin"));
const normal = await feedback(wasm, seed);
const firstData = capture.find((f) => f.n);
const version = capture.find((f) => f.k === 248);
assert.equal(normal(firstData.b, 0).length, 0);
assert.equal(normal(version.b, 60000).length, 0);
const coldStart = await feedback(wasm);
assert.equal(coldStart(version.b, 0)[3], 249);
assert.equal(coldStart(version.b, 400).length, 0);
assert.equal(coldStart(version.b, 1000)[3], 249);
assert.equal(coldStart(version.b, 2000).length, 0);
assert.equal(coldStart(version.b, 3000)[3], 249);
assert.equal(coldStart(capture[0].b, 3100)[3], 245);
assert.equal(coldStart(version.b, 15000).length, 0);
const mixed = await feedback(wasm);
mixed(capture[0].b, 0);
const temp = execFileSync("dist/fixture", ["4", "1"]);
assert.equal(mixed(temp, 3000)[3], 231);

// A truncated/corrupt request must never tear down a confirmed binding.
{
  const tx = radio("dist/stable"),
    receiver = await feedback(wasm),
    stranger = await feedback(wasm);
  try {
    const hello = await tx.step(0, 8, 0);
    const ack = Buffer.from(receiver(cat(hello.frames), 0));
    const first = await tx.step(90, -1, 0, ack);
    const request = Buffer.from(stranger(cat(first.frames), 90));
    assert.equal(request[3], 249);
    const corrupt = Buffer.from(request);
    corrupt[20] ^= 1;
    for (const [t, data] of [
      [100, corrupt],
      [200, request.subarray(0, 11)],
    ]) {
      const { frames, state } = await tx.step(t, 8, t / 100, data);
      assert.equal(filtered(frames, 244).length, 0);
      assert.equal(state, 2);
    }
    const reply = await tx.step(300, 8, 3, request.subarray(11));
    assert.equal(filtered(reply.frames, 244).length, 1);
    const nextAck = Buffer.from(receiver(cat(reply.frames), 300));
    await tx.step(390, -1, 0, nextAck);
    const stale = await tx.step(6000, 8, 4, request);
    assert.equal(filtered(stale.frames, 244).length, 0);
    assert.equal(stale.state, 2);
  } finally {
    tx.close();
  }
}
