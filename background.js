const DEFAULT_SETTINGS = { overwrite: false };

function restrictedUrl(url) {
  // Tab URLs are hidden until the user invokes the extension. An empty URL is
  // not itself a blocked page; injection fails later if the page is restricted.
  if (!url) return false;
  return /^(chrome|chrome-extension|edge|about|devtools|view-source|chrome-search|chrome-untrusted):/i.test(url)
    || /^https:\/\/chrome\.google\.com\/webstore/i.test(url)
    || /^https:\/\/chromewebstore\.google\.com/i.test(url);
}

async function readState() {
  const stored = await chrome.storage.local.get({ profile: {}, settings: DEFAULT_SETTINGS });
  return {
    profile: stored.profile || {},
    settings: { ...DEFAULT_SETTINGS, ...(stored.settings || {}) },
  };
}

async function inject(tabId) {
  const files = ["fill-engine.js", "content.js"];
  try {
    return await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files,
    });
  } catch (_error) {
    return await chrome.scripting.executeScript({
      target: { tabId },
      files,
    });
  }
}

async function fillTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (restrictedUrl(tab.url)) {
    return { ok: false, filled: 0, error: "This page cannot be filled. Open a normal website form and try again." };
  }

  const { profile, settings } = await readState();
  if (!profileHasDetails(profile)) {
    return { ok: false, filled: 0, error: "Save your details in the Fillcall popup first." };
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
        profile,
        settings,
      }, { frameId });
      if (result && result.ok) {
        reached += 1;
        filled += result.filled || 0;
        matched += result.matched || 0;
      }
    } catch (_error) {
      // A frame may block the script. Keep filling the frames that answered.
    }
  }

  if (!reached) {
    return { ok: false, filled: 0, error: "Fillcall could not reach this page. Reload the tab and try again." };
  }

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

  return {
    ok: true,
    filled,
    matched,
    message: filled === 1 ? "Filled 1 field." : "Filled " + filled + " fields.",
  };
}

function profileHasDetails(profile) {
  if (!profile) return false;
  return ["firstName", "lastName", "email", "phone", "address1", "city", "postalCode", "company", "username", "website", "jobTitle", "country", "state"]
    .some((key) => String(profile[key] || "").trim());
}

async function remember(result) {
  try {
    await chrome.storage.session.set({ lastFill: { ...result, at: Date.now() } });
  } catch (_error) {
    await chrome.storage.local.set({ lastFill: { ...result, at: Date.now() } });
  }
}

async function showBadge(tabId, result) {
  const text = result.ok && result.filled ? String(result.filled) : result.ok ? "0" : "!";
  try {
    await chrome.action.setBadgeBackgroundColor({ color: result.ok ? "#0f6e56" : "#8f2d2d", tabId });
    await chrome.action.setBadgeText({ text, tabId });
    setTimeout(() => {
      chrome.action.setBadgeText({ text: "", tabId }).catch(() => {});
    }, 4000);
  } catch (_error) {
    // Badge is optional feedback.
  }
}

async function fillActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    return { ok: false, filled: 0, error: "No active tab to fill." };
  }
  const result = await fillTab(tab.id);
  await remember(result);
  await showBadge(tab.id, result);
  return result;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "FILLCALL_FILL_ACTIVE") return undefined;
  fillActiveTab().then(sendResponse).catch((error) => {
    sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
  });
  return true;
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "fill-form") return;
  fillActiveTab().then(async () => {
    try {
      await chrome.action.openPopup();
    } catch (_error) {
      // Shortcut still fills the page when the popup cannot open.
    }
  });
});
