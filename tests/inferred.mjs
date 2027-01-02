import assert from "node:assert/strict";
import fs from "node:fs";
import {execFileSync as run} from "node:child_process";
import {messages} from "../station/client.mjs";
const convert=await messages(fs.readFileSync("dist/satelink.wasm"));
const output=run("dist/inferred",["1"]), expected=run("dist/inferred");
const decode=bytes=>Buffer.from(convert(bytes).raw);
assert(decode(output).equals(expected));
const frames=[], modes=[0,0,0,0];
for(let i=0;i<output.length;){
  const n=21+output.readUInt16LE(i+17),f=output.subarray(i,i+n);
  if(f[3]===246) modes[f[23]>>4]++;
  if(f[3]===244) assert.equal(f[27],2);
  frames.push(f);i+=n;
}
console.log("inferred",expected.length,output.length,modes);
const batch=frames.findIndex(f=>f[3]===246);
assert(batch>0 && modes.every(n=>n>0));
const report=convert(output);
assert.equal(report.invalid+report.pending,0);
assert.equal(report.custom,1304);
assert(run("dist/satelink",["--messages","-"],{input:output,stdio:["pipe","pipe","pipe"]}).equals(expected));
const drop=frames.filter((_,i)=>i!==batch);
// The first original line went over the byte channel. Sequence 1
// therefore identifies the second line, even across millis wrap.
const first=frames[batch].readUInt32LE(9);
const count=frames[batch][23]&15;
const lines=expected.toString().split("\n");
lines.splice(first,count);
const surviving=Buffer.from(lines.join("\n"));
assert(decode(Buffer.concat(drop)).equals(surviving));
const corrupt=frames.map(f=>Buffer.from(f));
corrupt[batch][26]^=1;
assert(decode(Buffer.concat(corrupt)).equals(surviving));
assert(convert(Buffer.concat(frames.filter(f=>f[3]!==244))).pending>0);
assert(decode(Buffer.concat(frames.filter((f,i)=>i!==frames.findIndex(x=>x[3]===244)))).equals(expected));
const late=decode(Buffer.concat(frames.slice(batch)));
assert(late.length && late.equals(expected.subarray(-late.length)));
