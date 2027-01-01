const FIELDS = [
  "firstName",
  "middleName",
  "lastName",
  "birthday",
  "email",
  "phone",
  "username",
  "website",
  "address1",
  "address2",
  "city",
  "state",
  "postalCode",
  "country",
  "company",
  "jobTitle",
];

const form = document.getElementById("profile-form");
const statusEl = document.getElementById("status");
const fillButton = document.getElementById("fill");
const overwriteInput = document.getElementById("overwrite");
const importFile = document.getElementById("import-file");

const extension = typeof chrome !== "undefined" && chrome.storage && chrome.runtime && chrome.runtime.id;

function showStatus(message, isError) {
  statusEl.hidden = !message;
  statusEl.textContent = message || "";
  statusEl.classList.toggle("error", Boolean(isError));
}

function readForm() {
  const profile = {};
  for (const name of FIELDS) {
    const input = form.elements.namedItem(name);
    profile[name] = input ? String(input.value || "").trim() : "";
  }
  return profile;
}

function writeForm(profile) {
  for (const name of FIELDS) {
    const input = form.elements.namedItem(name);
    if (input) input.value = profile && profile[name] ? profile[name] : "";
  }
}

async function loadState() {
  if (!extension) {
    const raw = localStorage.getItem("fillcall");
    return raw ? JSON.parse(raw) : { profile: {}, settings: { overwrite: false } };
  }
  const stored = await chrome.storage.local.get({ profile: {}, settings: { overwrite: false }, lastFill: null });
  let lastFill = stored.lastFill;
  try {
    const session = await chrome.storage.session.get({ lastFill: null });
    if (session.lastFill) lastFill = session.lastFill;
  } catch (_error) {
    // Session storage may be unavailable; local copy is enough.
  }
  return { profile: stored.profile || {}, settings: stored.settings || { overwrite: false }, lastFill };
}

async function saveState(profile, settings) {
  if (!extension) {
    localStorage.setItem("fillcall", JSON.stringify({ profile, settings }));
    return;
  }
  await chrome.storage.local.set({ profile, settings });
}

function hasDetails(profile) {
  return FIELDS.some((name) => name !== "middleName" && name !== "birthday" && String(profile[name] || "").trim());
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const profile = readForm();
  const settings = { overwrite: overwriteInput.checked };
  await saveState(profile, settings);
  showStatus(hasDetails(profile) ? "Details saved in this browser." : "Saved. Add at least a name, email, or address before filling.", !hasDetails(profile));
});

fillButton.addEventListener("click", async () => {
  const profile = readForm();
  const settings = { overwrite: overwriteInput.checked };
  await saveState(profile, settings);

  if (!hasDetails(profile)) {
    showStatus("Save your details before filling a page.", true);
    return;
  }

  if (!extension) {
    showStatus("Load Fillcall as a browser extension, then open a form and call Fill this page.", true);
    return;
  }

  fillButton.disabled = true;
  showStatus("Filling this page…", false);
  try {
    const result = await chrome.runtime.sendMessage({ type: "FILLCALL_FILL_ACTIVE" });
    if (!result || !result.ok) {
      showStatus((result && result.error) || "Could not fill this page.", true);
    } else {
      showStatus(result.message || "Filled this page.", result.filled === 0);
    }
  } catch (error) {
    showStatus(error && error.message ? error.message : "Could not fill this page.", true);
  } finally {
    fillButton.disabled = false;
  }
});

document.getElementById("export").addEventListener("click", async () => {
  const profile = readForm();
  const settings = { overwrite: overwriteInput.checked };
  await saveState(profile, settings);
  const blob = new Blob([JSON.stringify({ profile, settings }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "fillcall-details.json";
  link.click();
  URL.revokeObjectURL(url);
  showStatus("Exported your details.", false);
});

document.getElementById("import").addEventListener("click", () => importFile.click());

importFile.addEventListener("change", async () => {
  const file = importFile.files && importFile.files[0];
  importFile.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const profile = parsed.profile || parsed;
    const settings = parsed.settings || { overwrite: overwriteInput.checked };
    writeForm(profile);
    overwriteInput.checked = Boolean(settings.overwrite);
    await saveState(readForm(), { overwrite: overwriteInput.checked });
    showStatus("Imported and saved your details.", false);
  } catch (_error) {
    showStatus("That file is not a Fillcall details export.", true);
  }
});

document.getElementById("clear").addEventListener("click", async () => {
  writeForm({});
  overwriteInput.checked = false;
  await saveState({}, { overwrite: false });
  showStatus("Cleared saved details from this browser.", false);
});

loadState().then((state) => {
  writeForm(state.profile || {});
  overwriteInput.checked = Boolean(state.settings && state.settings.overwrite);
  if (state.lastFill && Date.now() - state.lastFill.at < 15000) {
    const last = state.lastFill;
    showStatus(last.ok ? last.message : last.error, !last.ok || last.filled === 0);
  } else if (!hasDetails(state.profile || {})) {
    showStatus("Add your details, save them, then fill a form when you need it.", false);
  }
}).catch(() => {
  showStatus("Could not load saved details.", true);
});
