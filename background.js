importScripts("vault.js", "matcher.js");

const vaultApi = globalThis.FillcallVault;
const matcher = globalThis.FillcallMatcher;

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

async function loadVault() {
  const stored = await chrome.storage.local.get({ vault: null });
  if (!stored.vault) return { locked: false, missing: true, data: null };
  const key = await sessionKey();
  if (!key) return { locked: true, missing: false, data: null, record: stored.vault };
  try {
    const data = await vaultApi.decryptWithKey(key, stored.vault);
    return { locked: false, missing: false, data, key, record: stored.vault };
  } catch (_error) {
    return { locked: true, missing: false, data: null, record: stored.vault };
  }
}

async function saveVault(data) {
  const current = await loadVault();
  if (!current.key || !current.record) throw new Error("Unlock Fillcall before saving.");
  const record = await vaultApi.reseal(current.key, current.record, data);
  await chrome.storage.local.set({ vault: record });
  await chrome.storage.local.remove(["profile", "settings", "lastFill"]);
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

async function fillTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (restrictedUrl(tab.url)) {
    return { ok: false, filled: 0, error: "This page cannot be filled. Open a normal website form and try again." };
  }

  const vault = await loadVault();
  if (vault.missing) return { ok: false, filled: 0, error: "Create your Fillcall vault first." };
  if (vault.locked || !vault.data) return { ok: false, filled: 0, error: "Unlock Fillcall before filling a form." };

  const profile = activeProfile(vault.data, tab.url || "");
  const recording = recordingFor(vault.data, tab.url || "");
  if (!recording && !profileHasDetails(profile)) {
    return { ok: false, filled: 0, error: "Save details, a question, or a recording first." };
  }

  let frames;
  try {
    frames = await inject(tabId);
  } catch (_error) {
    return { ok: false, filled: 0, error: "This page cannot be filled. Open a normal website form and try again." };
  }

  let filled = 0;
  let matched = 0;
  let reached = 0;
  const frameIds = [...new Set((frames || []).map((frame) => frame.frameId))];
  if (!frameIds.length) frameIds.push(0);

  for (const frameId of frameIds) {
    try {
      const result = await chrome.tabs.sendMessage(tabId, {
        type: "FILLCALL_FILL",
        profile: profile ? profile.details : {},
        questions: profile ? profile.questions : [],
        recording,
        settings: vault.data.settings || {},
      }, { frameId });
      if (result && result.ok) {
        reached += 1;
        filled += result.filled || 0;
        matched += result.matched || 0;
      }
    } catch (_error) {
      // Keep filling frames that answered.
    }
  }

  if (!reached) return { ok: false, filled: 0, error: "Fillcall could not reach this page. Reload the tab and try again." };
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

async function startRecording() {
  const vault = await loadVault();
  if (vault.missing || vault.locked) return { ok: false, error: "Unlock Fillcall before recording." };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || restrictedUrl(tab.url)) return { ok: false, error: "Open a normal website form to record it." };
  await inject(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: "FILLCALL_RECORD_START" });
  await chrome.storage.session.set({ recordingTabId: tab.id });
  await chrome.action.setBadgeBackgroundColor({ color: "#8f2d2d", tabId: tab.id });
  await chrome.action.setBadgeText({ text: "REC", tabId: tab.id });
  return { ok: true, message: "Recording this form. Fill it in, then stop and save." };
}

async function stopRecording(name) {
  const vault = await loadVault();
  if (vault.missing || vault.locked || !vault.data) return { ok: false, error: "Unlock Fillcall before saving a recording." };
  const session = await chrome.storage.session.get({ recordingTabId: null });
  const tabId = session.recordingTabId;
  if (!tabId) return { ok: false, error: "No recording is in progress." };
  const captured = await chrome.tabs.sendMessage(tabId, { type: "FILLCALL_RECORD_STOP" });
  await chrome.storage.session.remove("recordingTabId");
  await chrome.action.setBadgeText({ text: "", tabId });
  if (!captured || !captured.fields || !captured.fields.length) {
    return { ok: false, error: "No filled fields were captured. Record again and enter the form." };
  }
  const recordings = vault.data.recordings || [];
  const entry = {
    id: "rec-" + Date.now(),
    name: String(name || captured.title || "Recorded form").trim() || "Recorded form",
    url: captured.url,
    title: captured.title || "",
    fields: captured.fields,
    clicks: captured.clicks || [],
    updatedAt: Date.now(),
  };
  recordings.unshift(entry);
  vault.data.recordings = recordings.slice(0, 40);
  await saveVault(vault.data);
  return { ok: true, message: "Saved " + entry.fields.length + " recorded fields.", recording: entry };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return undefined;

  if (message.type === "FILLCALL_FILL_ACTIVE") {
    fillActiveTab().then(sendResponse).catch((error) => {
      sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
    });
    return true;
  }

  if (message.type === "FILLCALL_MATCH_QUESTIONS") {
    matcher.ensureLoaded(readModel).then(() => {
      const matches = matcher.matchFields(message.fields || [], message.questions || []);
      sendResponse({ ok: true, matches });
    }).catch((error) => {
      sendResponse({ ok: false, matches: [], error: error && error.message ? error.message : "Matcher failed." });
    });
    return true;
  }

  if (message.type === "FILLCALL_RECORD_START") {
    startRecording().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === "FILLCALL_RECORD_STOP") {
    stopRecording(message.name).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === "FILLCALL_SAVE_VAULT") {
    saveVault(message.data).then(() => sendResponse({ ok: true })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : "Could not save the vault." });
    });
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
    chrome.contextMenus.create({ id: "fillcall-fill", title: "Fill this page with Fillcall", contexts: ["page", "editable"] });
    chrome.contextMenus.create({ id: "fillcall-record", title: "Record this form with Fillcall", contexts: ["page", "editable"] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;
  if (info.menuItemId === "fillcall-fill") fillActiveTab();
  if (info.menuItemId === "fillcall-record") startRecording();
});
