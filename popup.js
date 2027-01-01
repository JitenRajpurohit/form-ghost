const FIELDS = [
  "firstName", "middleName", "lastName", "birthday", "email", "phone", "username",
  "website", "address1", "address2", "city", "state", "postalCode", "country", "company", "jobTitle",
];

const vaultApi = globalThis.FillcallVault;
const form = document.getElementById("profile-form");
const statusEl = document.getElementById("status");
const lockScreen = document.getElementById("lock-screen");
const app = document.getElementById("app");
const importFile = document.getElementById("import-file");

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
  document.getElementById("overwrite").checked = Boolean(vaultData.settings.overwrite);
  document.getElementById("smart-match").checked = vaultData.settings.smartMatch !== false;
  document.getElementById("delay").value = String(vaultData.settings.delayMs || 0);
  document.getElementById("replay-clicks").checked = Boolean(vaultData.settings.replayClicks);
}

function collectEditor() {
  const profile = activeProfile();
  profile.name = document.getElementById("profile-name").value.trim() || "Untitled";
  profile.urlPattern = document.getElementById("url-pattern").value.trim();
  profile.details = readDetails();
  vaultData.settings = {
    overwrite: document.getElementById("overwrite").checked,
    smartMatch: document.getElementById("smart-match").checked,
    delayMs: Math.max(0, Number(document.getElementById("delay").value) || 0),
    replayClicks: document.getElementById("replay-clicks").checked,
  };
}

async function persist() {
  collectEditor();
  vaultRecord = await vaultApi.reseal(vaultKey, vaultRecord, vaultData);
  await chrome.storage.local.set({ vault: vaultRecord });
  await chrome.storage.local.remove(["profile", "settings"]);
}

async function rememberSession() {
  await chrome.storage.session.set({ vaultKey: await vaultApi.exportKey(vaultKey) });
}

function showApp() {
  lockScreen.hidden = true;
  app.hidden = false;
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
    ? "Create a passphrase. Fillcall encrypts your details in this browser and never sends them anywhere."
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
      await chrome.storage.local.set({ vault: vaultRecord });
      await chrome.storage.local.remove(["profile", "settings", "lastFill"]);
    } else {
      const opened = await vaultApi.decryptVault(passphrase, vaultRecord);
      vaultData = opened.data;
      vaultKey = opened.key;
    }
    await rememberSession();
    document.getElementById("passphrase").value = "";
    document.getElementById("passphrase-confirm").value = "";
    showApp();
    showStatus(creating ? "Vault created. Your details stay encrypted in this browser." : "Vault unlocked.", false);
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
  });
});

document.getElementById("profile-select").addEventListener("change", async (event) => {
  collectEditor();
  vaultData.activeProfileId = event.target.value;
  await persist();
  renderProfiles();
  renderQuestions();
});

document.getElementById("add-profile").addEventListener("click", async () => {
  collectEditor();
  const id = "profile-" + Date.now();
  vaultData.profiles.push({ id, name: "New profile", urlPattern: "", details: {}, questions: [] });
  vaultData.activeProfileId = id;
  await persist();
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
  renderProfiles();
  renderQuestions();
  showStatus("Deleted that profile.", false);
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
  await persist();
  renderProfiles();
  showStatus("Saved in the encrypted vault.", false);
});

document.getElementById("fill").addEventListener("click", async () => {
  if (!vaultData) {
    showStatus("Unlock the vault first.", true);
    return;
  }
  await persist();
  showStatus("Filling this page…", false);
  const result = await chrome.runtime.sendMessage({ type: "FILLCALL_FILL_ACTIVE" });
  if (!result || !result.ok) showStatus((result && result.error) || "Could not fill this page.", true);
  else showStatus(result.message || "Filled this page.", result.filled === 0);
});

document.getElementById("record-start").addEventListener("click", async () => {
  if (!vaultData) return showStatus("Unlock the vault first.", true);
  await persist();
  const result = await chrome.runtime.sendMessage({ type: "FILLCALL_RECORD_START" });
  showStatus(result.ok ? result.message : result.error, !result.ok);
});

document.getElementById("record-stop").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({
    type: "FILLCALL_RECORD_STOP",
    name: document.getElementById("recording-name").value.trim(),
  });
  if (!result.ok) {
    showStatus(result.error || "Could not save the recording.", true);
    return;
  }
  const stored = await chrome.storage.local.get({ vault: null });
  vaultRecord = stored.vault;
  vaultData = await vaultApi.decryptWithKey(vaultKey, vaultRecord);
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

document.getElementById("export").addEventListener("click", async () => {
  await persist();
  const blob = new Blob([JSON.stringify(vaultRecord, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "fillcall-vault.json";
  link.click();
  URL.revokeObjectURL(url);
  showStatus("Exported the encrypted vault. The passphrase is still required to open it.", false);
});

document.getElementById("import").addEventListener("click", () => importFile.click());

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
    await chrome.storage.local.set({ vault: vaultRecord });
    await chrome.storage.session.remove("vaultKey");
    showLock(false);
    showStatus("Imported an encrypted vault. Enter its passphrase to unlock it.", false);
  } catch (_error) {
    showStatus("That file is not an encrypted Fillcall vault.", true);
  }
});

document.getElementById("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove(["vault", "profile", "settings", "lastFill"]);
  await chrome.storage.session.remove(["vaultKey", "lastFill", "recordingTabId"]);
  vaultData = null;
  vaultKey = null;
  vaultRecord = null;
  showLock(true);
  showStatus("Erased the vault from this browser.", false);
});

async function boot() {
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
      vaultData = await vaultApi.decryptWithKey(vaultKey, vaultRecord);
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

boot().catch(() => showStatus("Could not open Fillcall.", true));
