import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import test from "node:test";

const require = createRequire(import.meta.url);
const vault = require("../vault.js");
const matcher = require("../matcher.js");

test("encrypts and decrypts a vault", async () => {
  const data = vault.emptyVault({ email: "maya.chen@example.com" });
  const sealed = await vault.encryptVault("correct horse", data);
  assert.equal(sealed.record.ciphertext.includes("maya"), false);
  const opened = await vault.decryptVault("correct horse", sealed.record);
  assert.equal(opened.data.profiles[0].details.email, "maya.chen@example.com");
  await assert.rejects(() => vault.decryptVault("wrong passphrase", sealed.record));
});

test("matches saved questions with the local model", async () => {
  await matcher.ensureLoaded(async (path, kind) => {
    if (kind === "text") return readFile(new URL("../" + path, import.meta.url), "utf8");
    const buffer = await readFile(new URL("../" + path, import.meta.url));
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  });

  const saved = [
    { question: "What is your email address?", answer: "maya.chen@example.com" },
    { question: "Phone number", answer: "415-555-0148" },
    { question: "Which studio are you applying to?", answer: "North Pier Studio" },
  ];

  const email = matcher.bestAnswer("Email address", saved);
  const phone = matcher.bestAnswer("Mobile phone", saved);
  const studio = matcher.bestAnswer("Which studio are you applying to?", saved);
  const unrelated = matcher.bestAnswer("Favorite color", saved);

  assert.equal(email && email.answer, "maya.chen@example.com");
  assert.equal(phone && phone.answer, "415-555-0148");
  assert.equal(studio && studio.answer, "North Pier Studio");
  assert.equal(unrelated, null);
});
