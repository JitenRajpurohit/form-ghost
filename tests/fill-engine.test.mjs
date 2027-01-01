import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const engine = require("../fill-engine.js");

function meta(partial) {
  return {
    autocomplete: "",
    name: "",
    id: "",
    placeholder: "",
    ariaLabel: "",
    label: "",
    type: "text",
    tag: "input",
    ...partial,
  };
}

test("classifies common identity fields", () => {
  assert.equal(engine.classifyField(meta({ autocomplete: "given-name" })), "firstName");
  assert.equal(engine.classifyField(meta({ label: "Last name" })), "lastName");
  assert.equal(engine.classifyField(meta({ name: "email" })), "email");
  assert.equal(engine.classifyField(meta({ placeholder: "Phone number" })), "phone");
  assert.equal(engine.classifyField(meta({ label: "Street address" })), "address1");
  assert.equal(engine.classifyField(meta({ name: "address2" })), "address2");
  assert.equal(engine.classifyField(meta({ label: "ZIP code" })), "postalCode");
  assert.equal(engine.classifyField(meta({ name: "job_title" })), "jobTitle");
  assert.equal(engine.classifyField(meta({ placeholder: "Name on the badge" })), "fullName");
  assert.equal(engine.classifyField(meta({ id: "fullName" })), "fullName");
  assert.equal(engine.classifyField(meta({ id: "firstName" })), "firstName");
  assert.equal(engine.classifyField(meta({ id: "postalCode" })), "postalCode");
});

test("leaves passwords and card fields alone", () => {
  assert.equal(engine.classifyField(meta({ type: "password", name: "password" })), null);
  assert.equal(engine.classifyField(meta({ name: "card_number", label: "Card number" })), null);
  assert.equal(engine.classifyField(meta({ autocomplete: "cc-number", name: "number" })), null);
  assert.equal(engine.classifyField(meta({ id: "cardNumber" })), null);
  assert.equal(engine.classifyField(meta({ label: "Notes for the organizer", name: "notes" })), null);
});

test("does not treat email address as a street address", () => {
  assert.equal(engine.classifyField(meta({ label: "Email address" })), "email");
});

test("matches state and country selects", () => {
  const states = [
    { value: "", text: "Choose a state" },
    { value: "CA", text: "California" },
    { value: "NY", text: "New York" },
  ];
  assert.equal(engine.matchSelectOption(states, "state", "California").value, "CA");
  assert.equal(engine.matchSelectOption(states, "state", "CA").value, "CA");

  const countries = [
    { value: "US", text: "United States" },
    { value: "IN", text: "India" },
  ];
  assert.equal(engine.matchSelectOption(countries, "country", "United States").value, "US");
  assert.equal(engine.matchSelectOption(countries, "country", "USA").value, "US");
});

test("builds a full name from saved parts", () => {
  const values = engine.buildValues({
    firstName: "Ada",
    middleName: "Lovelace",
    lastName: "Byron",
    birthday: "1815-12-10",
  });
  assert.equal(values.fullName, "Ada Lovelace Byron");
  assert.equal(values.birthdayDay, "10");
  assert.equal(values.birthdayMonth, "12");
  assert.equal(values.birthdayYear, "1815");
});
