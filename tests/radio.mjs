import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
const cat = (frames) => Buffer.concat(frames.map((f) => f.b));
const empty = Buffer.alloc(0);
function split(buf, at) {
  const frames = [];
  for (let pos = 0; pos < buf.length;) {
    const b = buf.subarray(pos, pos + 21 + buf.readUInt16LE(pos + 17));
    const k = b[3],
      ms = b.readUInt32LE(13);
    const type = [241, 242, 246, 247][k - 251] ?? k;
    const n = [240, 244, 245, 248, 249, 250, 231].includes(k)
      ? 0
      : type === 241 || type === 247
        ? 1
        : type === 246
          ? b[23] & 15
          : type === 243
            ? b[24]
            : b[28];
    assert.equal(b.length, 21 + b.readUInt16LE(17));
    frames.push({ b, k, ms, n, at: at ?? ms + 100 * Math.max(n - 1, 0) });
    pos += b.length;
  }
  return frames;
}
function radio(binary = "dist/duplex") {
  const p = spawn(binary, [], { stdio: ["pipe", "pipe", "inherit"] });
  const it = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  return {
    async step(at, profile = -1, i = 0, input = empty) {
      p.stdin.write(
        at +
          " " +
          profile +
          " " +
          i +
          " " +
          (input.length ? input.toString("hex") : "-") +
          "\n",
      );
      const { value, done } = await it.next();
      assert(!done, "duplex simulator stopped");
      const [state, hex] = value.split(" ");
      return { state: +state, frames: split(Buffer.from(hex, "hex"), at) };
    },
    close() {
      p.stdin.end();
    },
  };
}
export { radio, split, cat, empty };
