import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const vault = require("../vault.js");
const csv = require("../csv.js");
const sync = require("../sync.js");
const engine = require("../fill-engine.js");

test("normalizes missing settings on an older vault", () => {
  const data = vault.normalizeVault({ profiles: [{ id: "p1", name: "Personal", details: {}, questions: [] }] });
  assert.equal(data.settings.recognizeFields, true);
  assert.equal(data.settings.replayClicks, true);
  assert.equal(data.settings.fillSpeed, "normal");
  assert.equal(data.settings.syncEnabled, true);
});

test("round-trips profiles and recordings through CSV", () => {
  const data = vault.emptyVault({ email: "maya.chen@example.com", firstName: "Maya" });
  data.profiles[0].urlPattern = "jobs.example.com";
  data.profiles[0].questions = [{ id: "q1", question: "Which studio are you applying to?", answer: "North Pier Studio" }];
  data.recordings = [{
    id: "rec-1",
    name: "Workshop",
    url: "https://example.com/form",
    fields: [],
    clicks: [],
    steps: [
      { kind: "field", selector: "#email", name: "email", id: "email", label: "Email", type: "email", tag: "input", value: "maya.chen@example.com", checked: false },
      { kind: "click", selector: "#next-step", text: "Next", submit: false },
    ],
  }];

  const text = csv.exportVaultCsv(data);
  assert.match(text, /maya\.chen@example\.com/);
  assert.match(text, /North Pier Studio/);

  const imported = vault.emptyVault({});
  const count = csv.importVaultCsv(imported, text);
  assert.ok(count > 0);
  const profile = imported.profiles.find((item) => item.name === "Personal");
  assert.equal(profile.details.email, "maya.chen@example.com");
  assert.equal(profile.urlPattern, "jobs.example.com");
  assert.equal(profile.questions[0].answer, "North Pier Studio");
  assert.equal(imported.recordings[0].steps[1].text, "Next");
});

test("splits and rejoins a sync payload", () => {
  const payload = "vault-".repeat(3000);
  const chunks = sync.splitPayload(payload);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= sync.CHUNK));
  assert.equal(sync.joinPayload(chunks), payload);
});

test("formats a birthday for date and text fields", () => {
  assert.equal(engine.formatDateValue("1994-04-18", { type: "date" }), "1994-04-18");
  assert.equal(engine.formatDateValue("1994-04-18", { type: "text", placeholder: "MM/DD/YYYY" }), "04/18/1994");
  assert.equal(engine.formatDateValue("1994-04-18", { type: "text", placeholder: "DD/MM/YYYY" }), "18/04/1994");
});
