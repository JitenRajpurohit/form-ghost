import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import test from "node:test";

const require = createRequire(import.meta.url);
const resume = require("../resume.js");

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function zipDocx(xml) {
  const name = Buffer.from("word/document.xml");
  const raw = Buffer.from(xml);
  const compressed = deflateRawSync(raw);
  const crc = crc32(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(name.length, 28);
  const centralOffset = local.length + name.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + name.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, name, compressed, central, name, eocd]);
}

test("extracts profile fields and extra answers from resume text", async () => {
  const text = await readFile(new URL("./fixtures/maya-resume.txt", import.meta.url), "utf8");
  const parsed = resume.parseResume(text);
  assert.equal(parsed.details.firstName, "Maya");
  assert.equal(parsed.details.lastName, "Chen");
  assert.equal(parsed.details.email, "maya.chen@example.com");
  assert.equal(parsed.details.phone, "415-555-0148");
  assert.equal(parsed.details.address1, "18 Market Street");
  assert.equal(parsed.details.address2, "");
  assert.equal(parsed.details.city, "Oakland");
  assert.equal(parsed.details.state, "CA");
  assert.equal(parsed.details.postalCode, "94607");
  assert.equal(parsed.details.country, "United States");
  assert.equal(parsed.details.jobTitle, "Product Designer");
  assert.equal(parsed.details.company, "North Pier Studio");
  assert.equal(parsed.details.website, "https://maya.example");
  assert.equal(parsed.details.username, "mayachen");
  assert.ok(parsed.extras.some((item) => item.question === "Skills" && item.answer.includes("Figma")));
  assert.ok(parsed.extras.some((item) => item.question === "Education" && item.answer.includes("California College")));
  assert.ok(parsed.extras.some((item) => item.question === "LinkedIn profile"));
});

test("reads text out of a Word resume", async () => {
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Maya Chen</w:t></w:r></w:p><w:p><w:r><w:t>maya.chen@example.com</w:t></w:r></w:p><w:p><w:r><w:t>415-555-0148</w:t></w:r></w:p></w:body></w:document>`;
  const text = await resume.extractDocx(zipDocx(xml));
  const parsed = resume.parseResume(text);
  assert.equal(parsed.details.email, "maya.chen@example.com");
  assert.equal(parsed.details.firstName, "Maya");
  assert.equal(parsed.details.phone, "415-555-0148");
});
