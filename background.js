importScripts("vault.js", "matcher.js", "sync.js");

const vaultApi = globalThis.FormGhostVault;
const matcher = globalThis.FormGhostMatcher;
const syncApi = globalThis.FormGhostSync;

function restrictedUrl(url) {
  if (!url) return false;
  return /^(chrome|chrome-extension|edge|about|devtools|view-source|chrome-search|chrome-untrusted):/i.test(url)
    || /^https:\/\/chrome\.google\.com\/webstore/i.test(url)
    || /^https:\/\/chromewebstore\.google\.com/i.test(url);
}

async function readModel(path, kind) {
  const response = await fetch(chrome.runtime.getURL(path));
  if (!response.ok) throw new Error("Could not load the local matcher.");
  if (kind === "text") return response.text();
  return response.arrayBuffer();
}

async function sessionKey() {
  try {
    const stored = await chrome.storage.session.get({ vaultKey: "" });
    if (!stored.vaultKey) return null;
    return vaultApi.importKey(stored.vaultKey);
  } catch (_error) {
    return null;
  }
}

async function readSyncRecord() {
  const metaWrap = await chrome.storage.sync.get({ [syncApi.META]: null });
  const meta = metaWrap[syncApi.META];
  if (!meta || !meta.chunks) return null;
  const keys = syncApi.chunkKeys(meta.chunks);
  const stored = await chrome.storage.sync.get(keys);
  const chunks = keys.map((key) => stored[key] || "");
  if (chunks.some((chunk) => !chunk)) return null;
  try {
    return JSON.parse(syncApi.joinPayload(chunks));
  } catch (_error) {
    return null;
  }
}

async function writeSyncRecord(record, updatedAt) {
  const payload = JSON.stringify({ updatedAt, record });
  if (payload.length > syncApi.LIMIT) {
    await chrome.storage.session.set({ syncStatus: { ok: false, reason: "too-large", at: Date.now() } });
    return { ok: false, reason: "too-large" };
  }
  const chunks = syncApi.splitPayload(payload);
  const existing = await chrome.storage.sync.get(null);
  const stale = Object.keys(existing).filter((key) => key.startsWith(syncApi.PREFIX));
  const next = { [syncApi.META]: { v: 1, chunks: chunks.length, updatedAt, bytes: payload.length } };
  chunks.forEach((chunk, index) => { next[syncApi.PREFIX + index] = chunk; });
  if (stale.length) await chrome.storage.sync.remove(stale);
  await chrome.storage.sync.set(next);
  await chrome.storage.session.set({ syncStatus: { ok: true, reason: "synced", at: Date.now() } });
  return { ok: true };
}

async function clearSyncRecord() {
  const existing = await chrome.storage.sync.get(null);
  const keys = Object.keys(existing).filter((key) => key === syncApi.META || key.startsWith(syncApi.PREFIX));
  if (keys.length) await chrome.storage.sync.remove(keys);
}

async function reconcileSync() {
  const local = await chrome.storage.local.get({ vault: null, vaultUpdatedAt: 0 });
  let remote = null;
  try { remote = await readSyncRecord(); } catch (_error) { remote = null; }
  if (remote && remote.record && remote.updatedAt > (local.vaultUpdatedAt || 0)) {
    await chrome.storage.local.set({ vault: remote.record, vaultUpdatedAt: remote.updatedAt });
    const key = await sessionKey();
    if (key) {
      try { await vaultApi.decryptWithKey(key, remote.record); }
      catch (_error) { await chrome.storage.session.remove("vaultKey"); }
    }
    return { ok: true, pulled: true };
  }
  if (local.vault && (!remote || (local.vaultUpdatedAt || 0) > (remote.updatedAt || 0))) {
    try {
      const key = await sessionKey();
      if (key) {
        const data = vaultApi.normalizeVault(await vaultApi.decryptWithKey(key, local.vault));
        if (data.settings.syncEnabled !== false) await writeSyncRecord(local.vault, local.vaultUpdatedAt || Date.now());
      }
    } catch (_error) {
      // Sync stays best-effort while the vault is locked.
    }
  }
  return { ok: true, pulled: false };
}

async function loadVault() {
  await reconcileSync();
  const stored = await chrome.storage.local.get({ vault: null });
  if (!stored.vault) return { locked: false, missing: true, data: null };
  const key = await sessionKey();
  if (!key) return { locked: true, missing: false, data: null, record: stored.vault };
  try {
    const data = vaultApi.normalizeVault(await vaultApi.decryptWithKey(key, stored.vault));
    return { locked: false, missing: false, data, key, record: stored.vault };
  } catch (_error) {
    return { locked: true, missing: false, data: null, record: stored.vault };
  }
}

async function saveVault(data) {
  const current = await loadVault();
  if (!current.key || !current.record) throw new Error("Unlock Form Ghost before saving.");
  const normalized = vaultApi.normalizeVault(data);
  const record = await vaultApi.reseal(current.key, current.record, normalized);
  const updatedAt = Date.now();
  await chrome.storage.local.set({ vault: record, vaultUpdatedAt: updatedAt });
  await chrome.storage.local.remove(["profile", "settings", "lastFill"]);
  if (normalized.settings.syncEnabled === false) await clearSyncRecord();
  else {
    try { await writeSyncRecord(record, updatedAt); }
    catch (_error) {
      await chrome.storage.session.set({ syncStatus: { ok: false, reason: "unavailable", at: Date.now() } });
    }
  }
  return { record, updatedAt };
}

function activeProfile(data, url) {
  const profiles = data.profiles || [];
  const matched = profiles.find((profile) => profile.urlPattern && url && url.includes(profile.urlPattern));
  return matched || profiles.find((profile) => profile.id === data.activeProfileId) || profiles[0] || null;
}

function recordingFor(data, url) {
  if (!url) return null;
  let parsed;
  try { parsed = new URL(url); } catch (_error) { return null; }
  const matches = (data.recordings || []).filter((item) => {
    try {
      const recorded = new URL(item.url);
      return recorded.origin === parsed.origin && recorded.pathname === parsed.pathname;
    } catch (_error) {
      return false;
    }
  });
  return matches.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
}

function profileHasDetails(profile) {
  if (!profile) return false;
  const details = profile.details || {};
  const hasDetails = ["firstName", "lastName", "email", "phone", "address1", "city", "postalCode", "company", "username", "website", "jobTitle", "country", "state"]
    .some((key) => String(details[key] || "").trim());
  const hasQuestions = (profile.questions || []).some((item) => String(item.answer || "").trim());
  return hasDetails || hasQuestions;
}

async function inject(tabId) {
  const files = ["fill-engine.js", "content.js"];
  try {
    return await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch (_error) {
    return await chrome.scripting.executeScript({ target: { tabId }, files });
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForTab(tabId) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return tab;
    } catch (_error) {
      return null;
    }
    await sleep(150);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

async function replayAcrossPages(tabId, recording, settings) {
  const steps = recording.steps && recording.steps.length
    ? recording.steps
    : [...(recording.fields || []).map((field) => ({ kind: "field", ...field })), ...(recording.clicks || []).map((click) => ({ kind: "click", ...click }))];
  if (!steps.length) return 0;
  let index = 0;
  let filled = 0;
  let guard = 0;
  while (index < steps.length && guard < 50) {
    guard += 1;
    await waitForTab(tabId);
    try { await inject(tabId); } catch (_error) { break; }
    try {
      const result = await chrome.tabs.sendMessage(tabId, {
        type: "FORM_GHOST_REPLAY",
        recording: { ...recording, steps },
        settings,
        startIndex: index,
      }, { frameId: 0 });
      if (!result || !result.ok) break;
      filled += result.filled || 0;
      if (result.done) break;
      if (result.nextIndex === index && !result.paused) break;
      index = result.nextIndex;
      if (result.paused) await sleep(Math.max(250, Number(settings.delayMs) || 0));
    } catch (_error) {
      await sleep(350);
    }
  }
  return filled;
}

async function fillFrames(tabId, payload) {
  let frames;
  try { frames = await inject(tabId); }
  catch (_error) { return { reached: 0, filled: 0, matched: 0 }; }
  let filled = 0;
  let matched = 0;
  let reached = 0;
  const frameIds = [...new Set((frames || []).map((frame) => frame.frameId))];
  if (!frameIds.length) frameIds.push(0);
  for (const frameId of frameIds) {
    try {
      const result = await chrome.tabs.sendMessage(tabId, payload, { frameId });
      if (result && result.ok) {
        reached += 1;
        filled += result.filled || 0;
        matched += result.matched || 0;
      }
    } catch (_error) {
      // Keep filling frames that answered.
    }
  }
  return { reached, filled, matched };
}

async function fillTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (restrictedUrl(tab.url)) {
    return { ok: false, filled: 0, error: "This page cannot be filled. Open a normal website form and try again." };
  }

  const vault = await loadVault();
  if (vault.missing) return { ok: false, filled: 0, error: "Create your Form Ghost vault first." };
  if (vault.locked || !vault.data) return { ok: false, filled: 0, error: "Unlock Form Ghost before filling a form." };

  const profile = activeProfile(vault.data, tab.url || "");
  const recording = recordingFor(vault.data, tab.url || "");
  if (!recording && !profileHasDetails(profile)) {
    return { ok: false, filled: 0, error: "Save details, a question, or a recording first." };
  }

  const settings = vault.data.settings || {};
  let filled = 0;
  let matched = 0;
  if (recording) filled += await replayAcrossPages(tabId, recording, settings);

  const latest = await chrome.tabs.get(tabId).catch(() => tab);
  const frames = await fillFrames(tabId, {
    type: "FORM_GHOST_FILL",
    profile: profile ? profile.details : {},
    questions: profile ? profile.questions : [],
    recording: null,
    skipRecording: true,
    settings,
  });
  if (!frames.reached && !filled) {
    return { ok: false, filled: 0, error: "Form Ghost could not reach this page. Reload the tab and try again." };
  }
  filled += frames.filled;
  matched += frames.matched;
  if (!filled) {
    return {
      ok: true,
      filled: 0,
      matched,
      message: matched
        ? "Matching fields were already filled. Turn on Replace filled fields to overwrite them."
        : "No matching fields found on this page.",
    };
  }
  void latest;
  return { ok: true, filled, matched, message: filled === 1 ? "Filled 1 field." : "Filled " + filled + " fields." };
}

async function remember(result) {
  try {
    await chrome.storage.session.set({ lastFill: { ...result, at: Date.now() } });
  } catch (_error) {
    // Last status is optional.
  }
}

async function showBadge(tabId, result) {
  const text = result.ok && result.filled ? String(result.filled) : result.ok ? "0" : "!";
  try {
    await chrome.action.setBadgeBackgroundColor({ color: result.ok ? "#0f6e56" : "#8f2d2d", tabId });
    await chrome.action.setBadgeText({ text, tabId });
    setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }).catch(() => {}), 4000);
  } catch (_error) {
    // Badge is optional.
  }
}

async function fillActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return { ok: false, filled: 0, error: "No active tab to fill." };
  const result = await fillTab(tab.id);
  await remember(result);
  await showBadge(tab.id, result);
  return result;
}

async function recordingState() {
  const session = await chrome.storage.session.get({ recording: null });
  return session.recording;
}

async function startRecording() {
  const vault = await loadVault();
  if (vault.missing || vault.locked) return { ok: false, error: "Unlock Form Ghost before recording." };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || restrictedUrl(tab.url)) return { ok: false, error: "Open a normal website form to record it." };
  await chrome.storage.session.set({
    recording: { tabId: tab.id, steps: [], url: tab.url || "", title: tab.title || "", startedAt: Date.now() },
    recordingTabId: tab.id,
  });
  await inject(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: "FORM_GHOST_RECORD_START" }).catch(() => {});
  const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => true }).catch(() => []);
  for (const frame of frames || []) {
    if (frame.frameId) chrome.tabs.sendMessage(tab.id, { type: "FORM_GHOST_RECORD_START" }, { frameId: frame.frameId }).catch(() => {});
  }
  await chrome.action.setBadgeBackgroundColor({ color: "#8f2d2d", tabId: tab.id });
  await chrome.action.setBadgeText({ text: "REC", tabId: tab.id });
  return { ok: true, message: "Recording this form. Fill it in, then stop and save." };
}

async function appendRecordStep(step, sender) {
  const state = await recordingState();
  if (!state || !sender.tab || sender.tab.id !== state.tabId || !step) return;
  state.steps = state.steps || [];
  const last = state.steps[state.steps.length - 1];
  const same = last && last.kind === step.kind && last.selector === step.selector && last.value === step.value && last.checked === step.checked && last.text === step.text;
  if (!same) state.steps.push(step);
  if (sender.tab.url) state.url = sender.tab.url;
  await chrome.storage.session.set({ recording: state });
}

async function resumeRecording(tabId) {
  const state = await recordingState();
  if (!state || state.tabId !== tabId) return;
  try {
    await inject(tabId);
    await chrome.tabs.sendMessage(tabId, { type: "FORM_GHOST_RECORD_RESUME" });
    await chrome.action.setBadgeBackgroundColor({ color: "#8f2d2d", tabId });
    await chrome.action.setBadgeText({ text: "REC", tabId });
  } catch (_error) {
    // The next completed navigation can try again.
  }
}

async function stopRecording(name) {
  const vault = await loadVault();
  if (vault.missing || vault.locked || !vault.data) return { ok: false, error: "Unlock Form Ghost before saving a recording." };
  const state = await recordingState();
  if (!state || !state.tabId) return { ok: false, error: "No recording is in progress." };
  let captured = null;
  try { captured = await chrome.tabs.sendMessage(state.tabId, { type: "FORM_GHOST_RECORD_STOP" }); }
  catch (_error) { captured = null; }
  await chrome.storage.session.remove(["recording", "recordingTabId"]);
  await chrome.action.setBadgeText({ text: "", tabId: state.tabId }).catch(() => {});

  const steps = [...(state.steps || [])];
  if (captured && captured.steps) {
    for (const step of captured.steps) {
      const last = steps[steps.length - 1];
      const same = last && last.kind === step.kind && last.selector === step.selector && last.value === step.value && last.text === step.text;
      if (!same) steps.push(step);
    }
  }
  const fields = [];
  const clicks = [];
  const seen = new Set();
  for (const step of steps) {
    if (step.kind === "click") clicks.push(step);
    else if (step.kind === "field") {
      const key = step.selector || step.name || step.id || step.label;
      if (seen.has(key)) {
        const index = fields.findIndex((field) => (field.selector || field.name || field.id || field.label) === key);
        if (index >= 0) fields[index] = step;
      } else {
        seen.add(key);
        fields.push(step);
      }
    }
  }
  if (!fields.length) return { ok: false, error: "No filled fields were captured. Record again and enter the form." };

  const tab = await chrome.tabs.get(state.tabId).catch(() => null);
  const recordings = vault.data.recordings || [];
  const entry = {
    id: "rec-" + Date.now(),
    name: String(name || (captured && captured.title) || state.title || "Recorded form").trim() || "Recorded form",
    url: (tab && tab.url) || (captured && captured.url) || state.url,
    title: (captured && captured.title) || state.title || "",
    fields,
    clicks,
    steps,
    updatedAt: Date.now(),
  };
  recordings.unshift(entry);
  vault.data.recordings = recordings.slice(0, 40);
  await saveVault(vault.data);
  return { ok: true, message: "Saved " + entry.fields.length + " recorded fields.", recording: entry };
}

async function maybeAutoFill(tabId, url) {
  const state = await recordingState();
  if (state && state.tabId === tabId) return;
  const vault = await loadVault();
  if (vault.locked || vault.missing || !vault.data) return;
  if (!vault.data.settings || vault.data.settings.autoFill !== true) return;
  const profile = activeProfile(vault.data, url || "");
  const recording = recordingFor(vault.data, url || "");
  const urlMatch = profile && profile.urlPattern && url && url.includes(profile.urlPattern);
  if (!recording && !urlMatch) return;
  const recent = await chrome.storage.session.get({ autoFilled: {} });
  const stamp = tabId + " " + url;
  if (recent.autoFilled && recent.autoFilled[stamp] && Date.now() - recent.autoFilled[stamp] < 8000) return;
  const result = await fillTab(tabId);
  await remember(result);
  await showBadge(tabId, result);
  const next = recent.autoFilled || {};
  next[stamp] = Date.now();
  await chrome.storage.session.set({ autoFilled: next });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return undefined;

  if (message.type === "FORM_GHOST_FILL_ACTIVE") {
    fillActiveTab().then(sendResponse).catch((error) => {
      sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
    });
    return true;
  }

  if (message.type === "FORM_GHOST_MATCH_QUESTIONS") {
    matcher.ensureLoaded(readModel).then(() => {
      const matches = matcher.matchFields(message.fields || [], message.questions || []);
      sendResponse({ ok: true, matches });
    }).catch((error) => {
      sendResponse({ ok: false, matches: [], error: error && error.message ? error.message : "Matcher failed." });
    });
    return true;
  }

  if (message.type === "FORM_GHOST_RECORD_START") {
    startRecording().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === "FORM_GHOST_RECORD_STOP") {
    stopRecording(message.name).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === "FORM_GHOST_RECORD_STEP") {
    appendRecordStep(message.step, sender).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "FORM_GHOST_SAVE_VAULT") {
    saveVault(message.data).then((saved) => sendResponse({ ok: true, updatedAt: saved.updatedAt })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : "Could not save the vault." });
    });
    return true;
  }

  if (message.type === "FORM_GHOST_SYNC_STATUS") {
    Promise.all([
      chrome.storage.session.get({ syncStatus: null }),
      chrome.storage.local.get({ vaultUpdatedAt: 0 }),
    ]).then(([session, local]) => {
      sendResponse({ ok: true, status: session.syncStatus, updatedAt: local.vaultUpdatedAt || 0 });
    });
    return true;
  }

  if (message.type === "FORM_GHOST_RECONCILE_SYNC") {
    reconcileSync().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return undefined;
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "fill-form") return;
  fillActiveTab().then(async () => {
    try { await chrome.action.openPopup(); } catch (_error) {}
  });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "form-ghost-fill", title: "Fill this page with Form Ghost", contexts: ["page", "editable"] });
    chrome.contextMenus.create({ id: "form-ghost-record", title: "Record this form with Form Ghost", contexts: ["page", "editable"] });
  });
  reconcileSync().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  reconcileSync().catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;
  if (info.menuItemId === "form-ghost-fill") fillActiveTab();
  if (info.menuItemId === "form-ghost-record") startRecording();
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== "complete") return;
  resumeRecording(tabId).then(() => maybeAutoFill(tabId, tab.url || "")).catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes[syncApi.META]) return;
  reconcileSync().catch(() => {});
});
