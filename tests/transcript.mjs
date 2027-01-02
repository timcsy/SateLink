import assert from "node:assert/strict";
import fs from "node:fs";
import {execFileSync as run} from "node:child_process";
import {messages} from "../station/client.mjs";
const convert=await messages(fs.readFileSync("dist/satelink.wasm"));
const output=run("dist/transcript",["1"]), expected=run("dist/transcript");
const decoded=convert(output);
assert.equal(decoded.invalid,0);
assert.deepEqual(Buffer.from(decoded.octets),expected);
assert.deepEqual(run("dist/satelink",["--messages","-"],{input:output,stdio:["pipe","pipe","pipe"]}),expected);
const frames=[];
for(let i=0;i<output.length;){
  const n=21+output.readUInt16LE(i+17);
  frames.push(output.subarray(i,i+n));i+=n;
}
const n=frames.findIndex(x=>x[3]===112 && (x[19]&6)===6);
assert(n>0);
const missing=convert(Buffer.concat([frames[n-1],frames[n+1],frames[n+2]]));
assert(missing.invalid>0);
assert(!missing.raw.includes('a'.repeat(50)));
const bad=Buffer.from(frames[0]);bad[22]^=1;
const damaged=convert(Buffer.concat([bad,frames[1],frames[1]]));
assert.equal(damaged.errors[3],1);
assert.equal(damaged.raw,expected.toString().split("\r\n")[1]+"\r\n");
console.log("Transcript byte roundtrip",expected.length,"bytes, long/UTF-8/binary, loss, duplicate and CRC OK");
const grouped=run("dist/transcript",["1","group"]);
assert.deepEqual(Buffer.from(convert(grouped).octets),expected);
assert(grouped.length<output.length);
