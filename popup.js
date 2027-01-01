const FIELDS = [
  "firstName", "middleName", "lastName", "birthday", "email", "phone", "username",
  "website", "address1", "address2", "city", "state", "postalCode", "country", "company", "jobTitle",
];
const FIELD_LABELS = {
  firstName: "First name", middleName: "Middle name", lastName: "Last name", birthday: "Birthday",
  email: "Email", phone: "Phone", username: "Username", website: "Website", address1: "Street",
  address2: "Apartment, suite", city: "City", state: "State", postalCode: "Postal code",
  country: "Country", company: "Company", jobTitle: "Job title",
};
const FIELD_TYPES = { birthday: "date", email: "email", phone: "tel", website: "url" };

const vaultApi = globalThis.FormGhostVault;
const csvApi = globalThis.FormGhostCsv;
const resumeApi = globalThis.FormGhostResume;
const form = document.getElementById("profile-form");
const statusEl = document.getElementById("status");
const lockScreen = document.getElementById("lock-screen");
const app = document.getElementById("app");
const importFile = document.getElementById("import-file");
const importCsvFile = document.getElementById("import-csv-file");
const resumeFile = document.getElementById("resume-file");
let pendingResumeExtras = [];
let resumeReviewOpen = false;

let vaultData = null;
let vaultRecord = null;
let vaultKey = null;
let creating = false;

function showStatus(message, isError) {
  statusEl.hidden = !message;
  statusEl.textContent = message || "";
  statusEl.classList.toggle("error", Boolean(isError));
}

function activeProfile() {
  return vaultData.profiles.find((profile) => profile.id === vaultData.activeProfileId) || vaultData.profiles[0];
}

function readDetails() {
  const details = {};
  for (const name of FIELDS) {
    const input = form.elements.namedItem(name);
    details[name] = input ? String(input.value || "").trim() : "";
  }
  return details;
}

function writeDetails(details) {
  for (const name of FIELDS) {
    const input = form.elements.namedItem(name);
    if (input) input.value = details && details[name] ? details[name] : "";
  }
}

function renderProfiles() {
  const select = document.getElementById("profile-select");
  select.innerHTML = "";
  for (const profile of vaultData.profiles) {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.name || "Untitled";
    select.appendChild(option);
  }
  select.value = vaultData.activeProfileId;
  const profile = activeProfile();
  document.getElementById("profile-name").value = profile.name || "";
  document.getElementById("url-pattern").value = profile.urlPattern || "";
  writeDetails(profile.details || {});
}

function renderQuestions() {
  const list = document.getElementById("question-list");
  list.innerHTML = "";
  const questions = activeProfile().questions || [];
  if (!questions.length) {
    list.innerHTML = "<li><span>No saved questions yet.</span></li>";
    return;
  }
  questions.forEach((item, index) => {
    const li = document.createElement("li");
    li.innerHTML = "<div><strong></strong><span></span></div>";
    li.querySelector("strong").textContent = item.question;
    li.querySelector("span").textContent = item.answer;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "linkish danger";
    button.textContent = "Remove";
    button.addEventListener("click", async () => {
      activeProfile().questions.splice(index, 1);
      await persist();
      renderQuestions();
    });
    li.appendChild(button);
    list.appendChild(li);
  });
}

function renderRecordings() {
  const list = document.getElementById("recording-list");
  list.innerHTML = "";
  const recordings = vaultData.recordings || [];
  if (!recordings.length) {
    list.innerHTML = "<li><span>No recordings saved yet.</span></li>";
    return;
  }
  recordings.forEach((item, index) => {
    const li = document.createElement("li");
    li.innerHTML = "<div><strong></strong><span></span></div>";
    li.querySelector("strong").textContent = item.name;
    li.querySelector("span").textContent = (item.fields || []).length + " fields · " + (item.url || "");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "linkish danger";
    button.textContent = "Remove";
    button.addEventListener("click", async () => {
      vaultData.recordings.splice(index, 1);
      await persist();
      renderRecordings();
    });
    li.appendChild(button);
    list.appendChild(li);
  });
}

function renderSettings() {
  const settings = vaultData.settings;
  document.getElementById("overwrite").checked = Boolean(settings.overwrite);
  document.getElementById("recognize-fields").checked = settings.recognizeFields !== false;
  document.getElementById("smart-match").checked = settings.smartMatch !== false;
  document.getElementById("auto-fill").checked = Boolean(settings.autoFill);
  document.getElementById("replay-clicks").checked = settings.replayClicks !== false;
  document.getElementById("click-submit").checked = Boolean(settings.clickSubmit);
  document.getElementById("smart-wait").checked = settings.smartWait !== false;
  document.getElementById("sync-enabled").checked = settings.syncEnabled !== false;
  document.getElementById("delay").value = String(settings.delayMs || 0);
  document.getElementById("wait-ms").value = String(settings.waitMs || 4000);
  document.getElementById("fill-speed").value = settings.fillSpeed || "normal";
  refreshSyncStatus();
}

async function refreshSyncStatus() {
  const el = document.getElementById("sync-status");
  if (!vaultData || vaultData.settings.syncEnabled === false) {
    el.textContent = "Chrome sync is off. The encrypted vault stays on this browser.";
    return;
  }
  const result = await chrome.runtime.sendMessage({ type: "FORM_GHOST_SYNC_STATUS" });
  const status = result && result.status;
  if (status && status.reason === "too-large") {
    el.textContent = "This vault is too large for Chrome sync. Export the encrypted file to move it.";
  } else if (status && status.ok) {
    el.textContent = "The encrypted vault is synced with this Chrome profile.";
  } else if (status && status.reason === "unavailable") {
    el.textContent = "Chrome sync is unavailable right now. The vault is still saved in this browser.";
  } else {
    el.textContent = "Chrome sync will update the next time the vault is saved.";
  }
}

function collectEditor() {
  const profile = activeProfile();
  profile.name = document.getElementById("profile-name").value.trim() || "Untitled";
  profile.urlPattern = document.getElementById("url-pattern").value.trim();
  profile.details = readDetails();
  vaultData.settings = {
    overwrite: document.getElementById("overwrite").checked,
    recognizeFields: document.getElementById("recognize-fields").checked,
    smartMatch: document.getElementById("smart-match").checked,
    autoFill: document.getElementById("auto-fill").checked,
    replayClicks: document.getElementById("replay-clicks").checked,
    clickSubmit: document.getElementById("click-submit").checked,
    smartWait: document.getElementById("smart-wait").checked,
    syncEnabled: document.getElementById("sync-enabled").checked,
    delayMs: Math.max(0, Number(document.getElementById("delay").value) || 0),
    waitMs: Math.max(400, Number(document.getElementById("wait-ms").value) || 4000),
    fillSpeed: document.getElementById("fill-speed").value || "normal",
  };
}

function clearResumeReview() {
  resumeReviewOpen = false;
  pendingResumeExtras = [];
  document.getElementById("resume-review").hidden = true;
  document.getElementById("resume-fields").innerHTML = "";
  document.getElementById("resume-extras").innerHTML = "";
}

function renderResumeExtras() {
  const box = document.getElementById("resume-extras");
  box.innerHTML = "";
  if (!pendingResumeExtras.length) {
    const empty = document.createElement("p");
    empty.className = "lede";
    empty.textContent = "No extra fields yet. Add one if the resume has something to remember.";
    box.appendChild(empty);
    return;
  }
  pendingResumeExtras.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "resume-extra";
    row.dataset.resumeExtra = String(index);
    const question = document.createElement("label");
    question.textContent = "Field";
    const questionInput = document.createElement("input");
    questionInput.dataset.extraQuestion = "";
    questionInput.value = item.question || "";
    questionInput.placeholder = "Skills";
    question.appendChild(questionInput);
    const answer = document.createElement("label");
    answer.textContent = "Value";
    const answerInput = document.createElement("input");
    answerInput.dataset.extraAnswer = "";
    answerInput.value = item.answer || "";
    answerInput.placeholder = "What forms should fill";
    answer.appendChild(answerInput);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "linkish danger";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      readResumeReview();
      pendingResumeExtras.splice(index, 1);
      renderResumeExtras();
    });
    row.append(question, answer, remove);
    box.appendChild(row);
  });
}

function applyResume(parsed) {
  const details = readDetails();
  for (const [key, value] of Object.entries(parsed.details || {})) {
    if (value) details[key] = value;
  }
  writeDetails(details);
  pendingResumeExtras = (parsed.extras || []).map((item) => ({ question: item.question || "", answer: item.answer || "" }));
  const fields = document.getElementById("resume-fields");
  fields.innerHTML = "";
  for (const key of FIELDS) {
    const label = document.createElement("label");
    label.textContent = FIELD_LABELS[key] || key;
    const input = document.createElement("input");
    input.dataset.resumeField = key;
    input.type = FIELD_TYPES[key] || "text";
    input.value = details[key] || "";
    input.addEventListener("input", () => {
      const formField = form.elements.namedItem(key);
      if (formField) formField.value = input.value;
    });
    label.appendChild(input);
    fields.appendChild(label);
  }
  renderResumeExtras();
  document.getElementById("resume-review-note").textContent = parsed.found
    ? "Change any value before it is saved. Extra fields are stored as questions so later forms can reuse them."
    : "Nothing was recognized. Type the details you want to keep, or add a field.";
  resumeReviewOpen = true;
  document.getElementById("resume-review").hidden = false;
}

function resumePanelVisible() {
  const panel = document.querySelector('[data-panel="resume"]');
  return Boolean(panel && !panel.hidden);
}

function syncResumeFieldsFromForm() {
  if (!resumeReviewOpen) return;
  const details = readDetails();
  document.querySelectorAll("[data-resume-field]").forEach((input) => {
    input.value = details[input.dataset.resumeField] || "";
  });
}

function readResumeReview() {
  if (!resumeReviewOpen) return;
  if (resumePanelVisible()) {
    const details = readDetails();
    document.querySelectorAll("[data-resume-field]").forEach((input) => {
      details[input.dataset.resumeField] = input.value.trim();
    });
    writeDetails(details);
  } else {
    syncResumeFieldsFromForm();
  }
  pendingResumeExtras = [...document.querySelectorAll("[data-resume-extra]")].map((row) => ({
    question: row.querySelector("[data-extra-question]").value.trim(),
    answer: row.querySelector("[data-extra-answer]").value.trim(),
  }));
}

function mergeResumeExtras() {
  if (!pendingResumeExtras.length) return;
  const profile = activeProfile();
  profile.questions = profile.questions || [];
  for (const item of pendingResumeExtras) {
    if (!item.question || !item.answer) continue;
    if (profile.questions.some((saved) => saved.question === item.question && saved.answer === item.answer)) continue;
    profile.questions.push({ id: "q-" + Date.now() + "-" + profile.questions.length, question: item.question, answer: item.answer });
  }
  pendingResumeExtras = [];
}

async function persist() {
  readResumeReview();
  collectEditor();
  mergeResumeExtras();
  const result = await chrome.runtime.sendMessage({ type: "FORM_GHOST_SAVE_VAULT", data: vaultData });
  if (!result || !result.ok) throw new Error((result && result.error) || "Could not save the vault.");
  const stored = await chrome.storage.local.get({ vault: null });
  vaultRecord = stored.vault;
  await refreshSyncStatus();
}

async function rememberSession() {
  await chrome.storage.session.set({ vaultKey: await vaultApi.exportKey(vaultKey) });
}

function showApp() {
  lockScreen.hidden = true;
  app.hidden = false;
  vaultData = vaultApi.normalizeVault(vaultData);
  renderProfiles();
  renderQuestions();
  renderRecordings();
  renderSettings();
}

function showLock(isNew) {
  creating = isNew;
  app.hidden = true;
  lockScreen.hidden = false;
  document.getElementById("confirm-wrap").hidden = !isNew;
  document.getElementById("lock-copy").textContent = isNew
    ? "Create a passphrase. Form Ghost encrypts your details in this browser. Chrome sync, if you leave it on, carries only the encrypted vault."
    : "Enter your passphrase to unlock the vault in this browser.";
  document.getElementById("unlock").textContent = isNew ? "Create vault" : "Unlock vault";
}

async function unlockOrCreate() {
  const passphrase = document.getElementById("passphrase").value;
  if (passphrase.length < 8) {
    showStatus("Use a passphrase of at least 8 characters.", true);
    return;
  }
  try {
    if (creating) {
      const confirm = document.getElementById("passphrase-confirm").value;
      if (passphrase !== confirm) {
        showStatus("The passphrases do not match.", true);
        return;
      }
      const legacy = await chrome.storage.local.get({ profile: {}, settings: {} });
      vaultData = vaultApi.emptyVault(legacy.profile || {});
      if (legacy.settings && typeof legacy.settings.overwrite === "boolean") {
        vaultData.settings.overwrite = legacy.settings.overwrite;
      }
      const sealed = await vaultApi.encryptVault(passphrase, vaultData);
      vaultRecord = sealed.record;
      vaultKey = sealed.key;
      await chrome.storage.local.set({ vault: vaultRecord, vaultUpdatedAt: Date.now() });
      await chrome.storage.local.remove(["profile", "settings", "lastFill"]);
    } else {
      await chrome.runtime.sendMessage({ type: "FORM_GHOST_RECONCILE_SYNC" });
      const stored = await chrome.storage.local.get({ vault: null });
      vaultRecord = stored.vault || vaultRecord;
      const opened = await vaultApi.decryptVault(passphrase, vaultRecord);
      vaultData = vaultApi.normalizeVault(opened.data);
      vaultKey = opened.key;
    }
    await rememberSession();
    document.getElementById("passphrase").value = "";
    document.getElementById("passphrase-confirm").value = "";
    showApp();
    if (creating) await persist();
    showStatus(creating ? "Vault created. Your details stay encrypted." : "Vault unlocked.", false);
  } catch (_error) {
    showStatus("That passphrase did not unlock the vault.", true);
  }
}

document.getElementById("unlock").addEventListener("click", unlockOrCreate);

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
    document.querySelectorAll(".panel").forEach((panel) => {
      panel.hidden = panel.getAttribute("data-panel") !== tab.getAttribute("data-tab");
    });
    if (tab.getAttribute("data-tab") === "resume") syncResumeFieldsFromForm();
    else if (resumeReviewOpen) readResumeReview();
  });
});

document.getElementById("profile-select").addEventListener("change", async (event) => {
  readResumeReview();
  collectEditor();
  mergeResumeExtras();
  clearResumeReview();
  vaultData.activeProfileId = event.target.value;
  await persist();
  renderProfiles();
  renderQuestions();
});

form.addEventListener("input", () => {
  syncResumeFieldsFromForm();
});

document.getElementById("add-profile").addEventListener("click", async () => {
  collectEditor();
  const id = "profile-" + Date.now();
  vaultData.profiles.push({ id, name: "New profile", urlPattern: "", details: {}, questions: [] });
  vaultData.activeProfileId = id;
  await persist();
  clearResumeReview();
  renderProfiles();
  renderQuestions();
  showStatus("Created a new profile.", false);
});

document.getElementById("duplicate-profile").addEventListener("click", async () => {
  collectEditor();
  const source = activeProfile();
  const id = "profile-" + Date.now();
  vaultData.profiles.push({
    id,
    name: (source.name || "Profile") + " copy",
    urlPattern: source.urlPattern || "",
    details: { ...(source.details || {}) },
    questions: (source.questions || []).map((item) => ({ ...item })),
  });
  vaultData.activeProfileId = id;
  await persist();
  clearResumeReview();
  renderProfiles();
  renderQuestions();
  showStatus("Duplicated this profile.", false);
});

document.getElementById("delete-profile").addEventListener("click", async () => {
  if (vaultData.profiles.length < 2) {
    showStatus("Keep at least one profile.", true);
    return;
  }
  vaultData.profiles = vaultData.profiles.filter((profile) => profile.id !== vaultData.activeProfileId);
  vaultData.activeProfileId = vaultData.profiles[0].id;
  await persist();
  clearResumeReview();
  renderProfiles();
  renderQuestions();
  showStatus("Deleted that profile.", false);
});

document.getElementById("resume-upload").addEventListener("click", () => resumeFile.click());

resumeFile.addEventListener("change", async () => {
  const file = resumeFile.files && resumeFile.files[0];
  resumeFile.value = "";
  if (!file || !vaultData) return;
  if (file.size > 8 * 1024 * 1024) {
    showStatus("Use a resume smaller than 8 MB.", true);
    return;
  }
  showStatus("Reading the resume in this browser…", false);
  try {
    collectEditor();
    const parsed = await resumeApi.extractResume(file);
    applyResume(parsed);
    showStatus(parsed.found ? "Edit the extracted details, add any missing fields, then save." : "The resume was read, but no profile details were recognized.", !parsed.found);
  } catch (error) {
    showStatus(error.message || "That resume could not be read.", true);
  }
});

document.getElementById("resume-add-field").addEventListener("click", () => {
  readResumeReview();
  pendingResumeExtras.push({ question: "", answer: "" });
  renderResumeExtras();
  const rows = document.querySelectorAll("[data-resume-extra]");
  const last = rows[rows.length - 1];
  if (last) {
    last.scrollIntoView({ block: "center" });
    last.querySelector("[data-extra-question]").focus();
  }
});

document.getElementById("resume-save").addEventListener("click", async () => {
  try {
    await persist();
    clearResumeReview();
    renderProfiles();
    renderQuestions();
    showStatus("Saved the resume details in the encrypted vault.", false);
  } catch (error) {
    showStatus(error.message || "Could not save the resume details.", true);
  }
});

document.getElementById("add-question").addEventListener("click", async () => {
  const question = document.getElementById("question-text").value.trim();
  const answer = document.getElementById("answer-text").value.trim();
  if (!question || !answer) {
    showStatus("Enter both a question and an answer.", true);
    return;
  }
  activeProfile().questions = activeProfile().questions || [];
  activeProfile().questions.push({ id: "q-" + Date.now(), question, answer });
  document.getElementById("question-text").value = "";
  document.getElementById("answer-text").value = "";
  await persist();
  renderQuestions();
  showStatus("Saved that question and answer.", false);
});

document.getElementById("save").addEventListener("click", async () => {
  if (!vaultData) {
    showStatus("Unlock the vault first.", true);
    return;
  }
  try {
    await persist();
    if (resumeReviewOpen) clearResumeReview();
    renderProfiles();
    renderQuestions();
    showStatus("Saved in the encrypted vault.", false);
  } catch (error) {
    showStatus(error.message || "Could not save the vault.", true);
  }
});

document.getElementById("fill").addEventListener("click", async () => {
  if (!vaultData) {
    showStatus("Unlock the vault first.", true);
    return;
  }
  await persist();
  showStatus("Filling this page…", false);
  const result = await chrome.runtime.sendMessage({ type: "FORM_GHOST_FILL_ACTIVE" });
  if (!result || !result.ok) showStatus((result && result.error) || "Could not fill this page.", true);
  else showStatus(result.message || "Filled this page.", result.filled === 0);
});

document.getElementById("record-start").addEventListener("click", async () => {
  if (!vaultData) return showStatus("Unlock the vault first.", true);
  await persist();
  const result = await chrome.runtime.sendMessage({ type: "FORM_GHOST_RECORD_START" });
  showStatus(result.ok ? result.message : result.error, !result.ok);
});

document.getElementById("record-stop").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({
    type: "FORM_GHOST_RECORD_STOP",
    name: document.getElementById("recording-name").value.trim(),
  });
  if (!result.ok) {
    showStatus(result.error || "Could not save the recording.", true);
    return;
  }
  const stored = await chrome.storage.local.get({ vault: null });
  vaultRecord = stored.vault;
  vaultData = vaultApi.normalizeVault(await vaultApi.decryptWithKey(vaultKey, vaultRecord));
  renderRecordings();
  showStatus(result.message, false);
});

document.getElementById("lock").addEventListener("click", async () => {
  if (vaultData) await persist();
  vaultData = null;
  vaultKey = null;
  await chrome.storage.session.remove("vaultKey");
  showLock(false);
  showStatus("Vault locked.", false);
});

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

document.getElementById("export").addEventListener("click", async () => {
  await persist();
  download("form-ghost-vault.json", JSON.stringify(vaultRecord, null, 2), "application/json");
  showStatus("Exported the encrypted vault. The passphrase is still required to open it.", false);
});

document.getElementById("export-csv").addEventListener("click", async () => {
  await persist();
  download("form-ghost-profiles.csv", csvApi.exportVaultCsv(vaultData), "text/csv");
  showStatus("Exported a plain-text CSV. Keep that file private.", false);
});

document.getElementById("import").addEventListener("click", () => importFile.click());
document.getElementById("import-csv").addEventListener("click", () => importCsvFile.click());

importFile.addEventListener("change", async () => {
  const file = importFile.files && importFile.files[0];
  importFile.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed.ciphertext || !parsed.salt || !parsed.iv) throw new Error("bad file");
    vaultRecord = parsed;
    vaultData = null;
    vaultKey = null;
    await chrome.storage.local.set({ vault: vaultRecord, vaultUpdatedAt: Date.now() });
    await chrome.storage.session.remove("vaultKey");
    showLock(false);
    showStatus("Imported an encrypted vault. Enter its passphrase to unlock it.", false);
  } catch (_error) {
    showStatus("That file is not an encrypted Form Ghost vault.", true);
  }
});

importCsvFile.addEventListener("change", async () => {
  const file = importCsvFile.files && importCsvFile.files[0];
  importCsvFile.value = "";
  if (!file || !vaultData) return;
  try {
    const count = csvApi.importVaultCsv(vaultData, await file.text());
    await persist();
    renderProfiles();
    renderQuestions();
    renderRecordings();
    showStatus("Imported " + count + " CSV rows into this vault.", false);
  } catch (error) {
    showStatus(error.message || "That CSV could not be imported.", true);
  }
});

document.getElementById("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove(["vault", "vaultUpdatedAt", "profile", "settings", "lastFill"]);
  await chrome.storage.session.remove(["vaultKey", "lastFill", "recordingTabId", "recording"]);
  const synced = await chrome.storage.sync.get(null);
  const keys = Object.keys(synced).filter((key) => key === "fc_meta" || key.startsWith("fc_chunk_"));
  if (keys.length) await chrome.storage.sync.remove(keys);
  vaultData = null;
  vaultKey = null;
  vaultRecord = null;
  showLock(true);
  showStatus("Erased the vault from this browser.", false);
});

async function boot() {
  await chrome.runtime.sendMessage({ type: "FORM_GHOST_RECONCILE_SYNC" }).catch(() => {});
  const stored = await chrome.storage.local.get({ vault: null, profile: null });
  vaultRecord = stored.vault;
  if (!vaultRecord) {
    showLock(true);
    if (stored.profile) showStatus("Create a vault to encrypt the details already saved in this browser.", false);
    return;
  }
  try {
    const session = await chrome.storage.session.get({ vaultKey: "" });
    if (session.vaultKey) {
      vaultKey = await vaultApi.importKey(session.vaultKey);
      vaultData = vaultApi.normalizeVault(await vaultApi.decryptWithKey(vaultKey, vaultRecord));
      showApp();
      const last = await chrome.storage.session.get({ lastFill: null });
      if (last.lastFill && Date.now() - last.lastFill.at < 15000) {
        showStatus(last.lastFill.ok ? last.lastFill.message : last.lastFill.error, !last.lastFill.ok || last.lastFill.filled === 0);
      }
      return;
    }
  } catch (_error) {
    // Fall through to the lock screen.
  }
  showLock(false);
}

boot().catch(() => showStatus("Could not open Form Ghost.", true));
