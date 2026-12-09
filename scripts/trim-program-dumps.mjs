import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const dir = process.argv[2] ?? "programs/weir/tests/fixtures/programs";
for (const file of readdirSync(dir).filter((name) => name.endsWith(".so"))) {
  const path = `${dir}/${file}`;
  const buffer = readFileSync(path);
  if (buffer.length < 64 || buffer.readUInt32BE(0) !== 0x7f454c46) {
    continue;
  }
  const shoff = Number(buffer.readBigUInt64LE(0x28));
  const shentsize = buffer.readUInt16LE(0x3a);
  const shnum = buffer.readUInt16LE(0x3c);
  const end = shoff + shentsize * shnum;
  if (end > 0 && end < buffer.length) {
    writeFileSync(path, buffer.subarray(0, end));
    console.log(`trimmed ${file} to ${end} bytes`);
  }
}