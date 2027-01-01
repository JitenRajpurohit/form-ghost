(function () {
  if (window.__formGhostInstalled) return;
  window.__formGhostInstalled = true;

  const engine = globalThis.FormGhostEngine;
  let recording = false;
  const recorded = new Map();
  const recordedSteps = [];

  function labelText(el) {
    const bits = [];
    if (el.id) {
      const safeId = (window.CSS && CSS.escape) ? CSS.escape(el.id) : el.id.replace(/"/g, "");
      const labels = el.ownerDocument.querySelectorAll('label[for="' + safeId + '"]');
      labels.forEach((label) => bits.push(label.innerText || label.textContent || ""));
    }
    const wrapped = el.closest("label");
    if (wrapped) bits.push(wrapped.innerText || wrapped.textContent || "");
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach((id) => {
        const node = el.ownerDocument.getElementById(id);
        if (node) bits.push(node.innerText || node.textContent || "");
      });
    }
    const group = el.closest("fieldset");
    if (group) {
      const legend = group.querySelector("legend");
      if (legend) bits.push(legend.innerText || legend.textContent || "");
    }
    return bits.join(" ").replace(/\s+/g, " ").trim();
  }

  function fieldMeta(el) {
    return {
      autocomplete: el.getAttribute("autocomplete") || "",
      name: el.getAttribute("name") || "",
      id: el.id || "",
      placeholder: el.getAttribute("placeholder") || "",
      ariaLabel: el.getAttribute("aria-label") || "",
      label: labelText(el),
      type: (el.getAttribute("type") || el.type || el.getAttribute("role") || "").toLowerCase(),
      tag: el.tagName.toLowerCase(),
    };
  }

  function questionText(el) {
    const meta = fieldMeta(el);
    return [meta.label, meta.ariaLabel, meta.placeholder, meta.name, meta.id].filter(Boolean).join(" ");
  }

  function isVisible(el) {
    if (!el || el.disabled) return false;
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    if (el.getClientRects().length === 0) return false;
    return true;
  }

  function isField(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (el.isContentEditable) return true;
    const role = (el.getAttribute("role") || "").toLowerCase();
    return role === "textbox" || role === "checkbox" || role === "radio" || role === "combobox" || role === "listbox";
  }

  function collectFields(root, out) {
    root.querySelectorAll("input, textarea, select, [contenteditable='true'], [role='textbox'], [role='checkbox'], [role='radio'], [role='combobox']").forEach((el) => out.push(el));
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) collectFields(el.shadowRoot, out);
    });
  }

  function cssEscape(value) {
    if (window.CSS && CSS.escape) return CSS.escape(value);
    return String(value).replace(/"/g, '\\"');
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) return "#" + cssEscape(el.id);
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 7) {
      let part = node.tagName.toLowerCase();
      if (node.id) {
        parts.unshift("#" + cssEscape(node.id));
        break;
      }
      const parent = node.parentElement;
      if (parent) {
        const same = [...parent.children].filter((child) => child.tagName === node.tagName);
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(" > ");
  }

  function selectorFor(el) {
    if (!el) return "";
    if (el.id) return "#" + cssEscape(el.id);
    if (el.name && el.tagName) {
      const tag = el.tagName.toLowerCase();
      const base = tag + '[name="' + cssEscape(el.name) + '"]';
      if (el.type === "radio" || el.type === "checkbox") {
        return base + '[value="' + cssEscape(el.value || "") + '"]';
      }
      return base;
    }
    return cssPath(el);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function speedDelay(settings) {
    const speed = (settings && settings.fillSpeed) || "normal";
    if (speed === "instant") return 0;
    if (speed === "fast") return 12;
    if (speed === "slow") return 45;
    return 24;
  }

  function truthyAnswer(value) {
    return /^(yes|true|y|1|on|checked)$/i.test(String(value || "").trim());
  }

  function falsyAnswer(value) {
    return /^(no|false|n|0|off|unchecked)$/i.test(String(value || "").trim());
  }

  function markFilled(el) {
    el.setAttribute("data-form-ghost", "filled");
    const previous = el.style.outline;
    el.style.outline = "2px solid #0f6e56";
    setTimeout(() => { el.style.outline = previous; }, 700);
  }

  function setNativeValue(el, value) {
    const view = el.ownerDocument.defaultView;
    if (el.isContentEditable || el.getAttribute("role") === "textbox") {
      el.textContent = value;
      el.dispatchEvent(new view.Event("input", { bubbles: true }));
      el.dispatchEvent(new view.Event("change", { bubbles: true }));
      return;
    }
    const proto = el instanceof view.HTMLTextAreaElement
      ? view.HTMLTextAreaElement.prototype
      : el instanceof view.HTMLSelectElement
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new view.Event("input", { bubbles: true }));
    el.dispatchEvent(new view.Event("change", { bubbles: true }));
  }

  function setChecked(el, checked) {
    const view = el.ownerDocument.defaultView;
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "checkbox" || role === "radio") {
      const on = el.getAttribute("aria-checked") === "true";
      if (on !== checked) el.click();
      return;
    }
    const descriptor = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, "checked");
    if (descriptor && descriptor.set) descriptor.set.call(el, checked);
    else el.checked = checked;
    el.dispatchEvent(new view.Event("input", { bubbles: true }));
    el.dispatchEvent(new view.Event("change", { bubbles: true }));
  }

  function currentValue(el) {
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (el.type === "checkbox" || el.type === "radio" || role === "checkbox" || role === "radio") {
      if (role === "checkbox" || role === "radio") return el.getAttribute("aria-checked") === "true" ? (el.getAttribute("aria-label") || el.textContent || "on") : "";
      return el.checked ? (el.value || "on") : "";
    }
    if (el.isContentEditable || role === "textbox") return String(el.textContent || "").trim();
    return String(el.value || "").trim();
  }

  function isChecked(el) {
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "checkbox" || role === "radio") return el.getAttribute("aria-checked") === "true";
    return Boolean(el.checked);
  }

  async function typeValue(el, value, settings) {
    const next = String(value == null ? "" : value);
    const delay = speedDelay(settings);
    el.focus({ preventScroll: true });
    if (!delay || el.tagName === "SELECT" || next.length > 80) {
      setNativeValue(el, next);
    } else {
      setNativeValue(el, "");
      let built = "";
      for (const ch of next) {
        built += ch;
        setNativeValue(el, built);
        await sleep(delay);
      }
    }
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    markFilled(el);
  }

  function pageBusy() {
    if (document.readyState !== "complete" && document.readyState !== "interactive") return true;
    return Boolean(document.querySelector("[aria-busy='true'], [role='progressbar'], [data-loading='true']"));
  }

  async function waitForIdle(settings) {
    if (!settings || settings.smartWait === false) return;
    const maxMs = Math.max(400, Number(settings.waitMs) || 4000);
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      if (!pageBusy()) {
        await sleep(140);
        if (!pageBusy()) return;
      }
      await sleep(90);
    }
  }

  async function waitFor(finder, settings) {
    const maxMs = settings && settings.smartWait === false ? 0 : Math.max(400, Number(settings && settings.waitMs) || 4000);
    const start = Date.now();
    let found = finder();
    while (!found && Date.now() - start < maxMs) {
      await sleep(100);
      found = finder();
    }
    return found;
  }

  async function chooseCustomOption(el, value) {
    const wanted = String(value || "").trim().toLowerCase();
    if (!wanted) return false;
    el.click();
    await sleep(120);
    const options = [...document.querySelectorAll("[role='option'], [role='listbox'] button, [role='listbox'] li, option")];
    const match = options.find((option) => String(option.textContent || option.value || "").trim().toLowerCase() === wanted)
      || options.find((option) => String(option.textContent || "").trim().toLowerCase().includes(wanted));
    if (!match) return false;
    match.click();
    return true;
  }

  async function fillRaw(el, value, overwrite, settings) {
    const next = String(value == null ? "" : value);
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (el.type === "checkbox" || role === "checkbox") {
      const shouldCheck = truthyAnswer(next) || next === el.value || next === "on";
      const shouldClear = falsyAnswer(next);
      if (!shouldCheck && !shouldClear) return false;
      if (!overwrite && isChecked(el) && shouldClear) return false;
      if (isChecked(el) === shouldCheck) return false;
      setChecked(el, shouldCheck);
      markFilled(el);
      return isChecked(el) === shouldCheck;
    }
    if (el.type === "radio" || role === "radio") {
      const label = labelText(el).toLowerCase();
      const wanted = next.trim().toLowerCase();
      const own = String(el.value || el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
      if (own !== wanted && label !== wanted && !label.includes(wanted) && !own.includes(wanted)) return false;
      if (isChecked(el)) return false;
      setChecked(el, true);
      markFilled(el);
      return isChecked(el);
    }
    if (el.readOnly) return false;
    if (role === "combobox" && el.tagName !== "INPUT" && el.tagName !== "SELECT") {
      if (!overwrite && currentValue(el)) return false;
      const chosen = await chooseCustomOption(el, next);
      if (chosen) markFilled(el);
      return chosen;
    }

    let chosen = next;
    if (el.tagName === "SELECT") {
      const options = Array.from(el.options).map((option) => ({
        value: option.value,
        text: option.text,
        disabled: option.disabled,
      }));
      const matched = engine.matchSelectOption(options, "custom", next)
        || options.find((option) => option.value === next || option.text === next);
      if (!matched) return false;
      chosen = matched.value;
    }

    if (!overwrite && currentValue(el) && currentValue(el) !== chosen) return false;
    if (currentValue(el) === String(chosen).trim()) return false;
    await typeValue(el, chosen, settings);
    return currentValue(el) === String(chosen).trim() || el.tagName === "SELECT" || el.isContentEditable;
  }

  async function fillElement(el, key, values, overwrite, settings) {
    const meta = fieldMeta(el);
    let next = engine.valueForField(values, key, meta);
    if (!next) return false;
    if (el.tagName === "SELECT") {
      const options = Array.from(el.options).map((option) => ({
        value: option.value,
        text: option.text,
        disabled: option.disabled,
      }));
      const matched = engine.matchSelectOption(options, key, next);
      if (!matched) return false;
      next = matched.value;
    } else if (meta.type === "date" || meta.type === "datetime-local" || meta.type === "month") {
      if (key !== "birthday" || !values.birthday) return false;
    } else if (meta.type === "checkbox" || meta.type === "radio" || meta.type === "password" || meta.type === "hidden") {
      return false;
    }
    return fillRaw(el, next, overwrite, settings);
  }

  function findRecorded(field) {
    if (field.selector) {
      try {
        const found = document.querySelector(field.selector);
        if (found) return found;
      } catch (_error) {
        // Fall through to name and label matching.
      }
    }
    const fields = [];
    collectFields(document, fields);
    return fields.find((el) => {
      if (field.id && el.id === field.id) return true;
      if (field.name && el.name === field.name && (!field.value || el.type !== "radio" || el.value === field.value)) return true;
      if (field.label && labelText(el) === field.label) return true;
      return false;
    }) || null;
  }

  function findClickTarget(step) {
    if (step.selector) {
      try {
        const found = document.querySelector(step.selector);
        if (found) return found;
      } catch (_error) {
        // Fall through to the visible text.
      }
    }
    const text = String(step.text || "").trim();
    if (!text) return null;
    const nodes = [...document.querySelectorAll("button, a, input[type='submit'], input[type='button'], [role='button']")];
    return nodes.find((node) => String(node.innerText || node.value || node.getAttribute("aria-label") || "").trim() === text) || null;
  }

  function isSubmitControl(el) {
    const text = String(el.innerText || el.value || el.getAttribute("aria-label") || "").toLowerCase();
    if (/\b(next|continue|proceed|back)\b/.test(text)) return false;
    if (el.tagName === "BUTTON" && (el.type === "submit" || !el.getAttribute("type"))) return true;
    if (el.tagName === "INPUT" && el.type === "submit") return true;
    return /\b(submit|send|apply|register|save|pay)\b/.test(text);
  }

  function recordingSteps(recordingData) {
    if (recordingData.steps && recordingData.steps.length) return recordingData.steps;
    return [
      ...(recordingData.fields || []).map((field) => ({ kind: "field", ...field })),
      ...(recordingData.clicks || []).map((click) => ({ kind: "click", ...click })),
    ];
  }

  async function applyFieldStep(field, settings) {
    const el = await waitFor(() => {
      const found = findRecorded(field);
      return found && isVisible(found) ? found : null;
    }, settings);
    if (!el) return false;
    const overwrite = Boolean(settings && settings.overwrite);
    if (field.type === "checkbox" || field.type === "radio" || field.checked != null && (field.type === "checkbox" || field.type === "radio")) {
      if (!overwrite && isChecked(el) && !field.checked) return false;
      if (isChecked(el) !== Boolean(field.checked)) {
        setChecked(el, Boolean(field.checked));
        markFilled(el);
        return true;
      }
      return false;
    }
    return fillRaw(el, field.value, overwrite || !currentValue(el), settings);
  }

  async function replayFrom(recordingData, settings, startIndex) {
    const steps = recordingSteps(recordingData);
    const delay = Math.max(0, Number(settings && settings.delayMs) || 0);
    let filled = 0;
    let index = Math.max(0, Number(startIndex) || 0);
    await waitForIdle(settings);

    while (index < steps.length) {
      const step = steps[index];
      if (step.kind === "click") {
        if (!settings || settings.replayClicks === false) {
          index += 1;
          continue;
        }
        const target = await waitFor(() => findClickTarget(step), settings);
        if (target && isVisible(target)) {
          const remaining = steps.slice(index + 1);
          const finalSubmit = isSubmitControl(target) && !remaining.some((item) => item.kind === "field" || item.kind === "click");
          if (!finalSubmit || settings.clickSubmit) {
            target.click();
            index += 1;
            return { ok: true, filled, nextIndex: index, done: index >= steps.length, paused: true };
          }
        }
        index += 1;
        continue;
      }
      if (await applyFieldStep(step, settings)) filled += 1;
      if (delay) await sleep(delay);
      index += 1;
    }
    return { ok: true, filled, nextIndex: index, done: true, paused: false };
  }

  async function replayRecording(recordingData, settings) {
    let filled = 0;
    let index = 0;
    let guard = 0;
    while (guard < 40) {
      const result = await replayFrom(recordingData, settings, index);
      filled += result.filled || 0;
      index = result.nextIndex;
      if (result.done) break;
      if (result.paused) await waitForIdle(settings);
      guard += 1;
    }
    return filled;
  }

  async function fillPage(payload) {
    if (!engine) return { ok: false, filled: 0, error: "Fill engine did not load." };
    const settings = payload.settings || {};
    const overwrite = Boolean(settings.overwrite);
    const delay = Math.max(0, Number(settings.delayMs) || 0);
    let filled = 0;
    let matched = 0;

    if (payload.recording && !payload.skipRecording) {
      filled += await replayRecording(payload.recording, settings);
    }

    await waitForIdle(settings);
    const values = engine.buildValues(payload.profile || {});
    const fields = [];
    collectFields(document, fields);
    const unmatched = [];
    const recognize = settings.recognizeFields !== false;

    for (const el of fields) {
      if (!isVisible(el) || el.readOnly) continue;
      if (el.type === "password" || el.type === "hidden" || el.type === "file") continue;
      const meta = fieldMeta(el);
      if (engine.shouldSkip(meta) && el.type !== "checkbox" && el.type !== "radio") continue;
      const key = recognize ? engine.classifyField(meta) : null;
      if (key && payload.profile) {
        matched += 1;
        if (await fillElement(el, key, values, overwrite, settings)) {
          filled += 1;
          if (delay) await sleep(delay);
        }
        continue;
      }
      if (!currentValue(el) || overwrite) unmatched.push({ el, text: questionText(el) });
    }

    if (settings.smartMatch !== false && unmatched.length && payload.questions && payload.questions.length) {
      const answers = await chrome.runtime.sendMessage({
        type: "FORM_GHOST_MATCH_QUESTIONS",
        fields: unmatched.map((item, index) => ({ index, text: item.text })),
        questions: payload.questions,
      });
      for (const hit of answers && answers.matches ? answers.matches : []) {
        const target = unmatched[hit.index];
        if (!target) continue;
        matched += 1;
        if (await fillRaw(target.el, hit.answer, overwrite, settings)) {
          filled += 1;
          if (delay) await sleep(delay);
        }
      }
    }

    return { ok: true, filled, matched };
  }

  function fieldSnapshot(el) {
    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute("role") || "").toLowerCase();
    const type = (el.type || role || (el.isContentEditable ? "contenteditable" : "")).toLowerCase();
    return {
      kind: "field",
      selector: selectorFor(el),
      name: el.name || "",
      id: el.id || "",
      label: labelText(el) || el.getAttribute("aria-label") || "",
      type,
      tag,
      value: type === "checkbox" || type === "radio" ? (el.value || el.getAttribute("aria-label") || "on") : currentValue(el),
      checked: isChecked(el),
    };
  }

  function rememberField(el) {
    if (!recording || !isField(el)) return;
    if (el.type === "password" || el.type === "hidden" || el.type === "file" || el.type === "submit" || el.type === "button") return;
    const snap = fieldSnapshot(el);
    if (!snap.value && !snap.checked) return;
    const key = snap.selector || snap.name || snap.id || snap.label || snap.tag;
    const previous = recorded.get(key);
    recorded.set(key, snap);
    if (!previous || previous.value !== snap.value || previous.checked !== snap.checked) {
      recordedSteps.push(snap);
      chrome.runtime.sendMessage({ type: "FORM_GHOST_RECORD_STEP", step: snap, url: location.href, title: document.title }).catch(() => {});
    }
  }

  function onRecordEvent(event) {
    const target = event.target;
    if (isField(target)) rememberField(target);
    else if (target && target.closest) {
      const field = target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], [role='checkbox'], [role='radio'], [role='combobox']");
      if (field) rememberField(field);
    }
  }

  function onRecordClick(event) {
    if (!recording) return;
    const button = event.target.closest("button, input[type='submit'], input[type='button'], a, [role='button']");
    if (!button) return;
    const step = {
      kind: "click",
      selector: selectorFor(button),
      text: String(button.innerText || button.value || button.getAttribute("aria-label") || "").trim().slice(0, 80),
      submit: isSubmitControl(button),
    };
    if (!step.selector && !step.text) return;
    recordedSteps.push(step);
    chrome.runtime.sendMessage({ type: "FORM_GHOST_RECORD_STEP", step, url: location.href, title: document.title }).catch(() => {});
  }

  function startRecording() {
    recording = true;
    recorded.clear();
    recordedSteps.length = 0;
    document.addEventListener("input", onRecordEvent, true);
    document.addEventListener("change", onRecordEvent, true);
    document.addEventListener("click", onRecordClick, true);
    const fields = [];
    collectFields(document, fields);
    fields.forEach(rememberField);
    return { ok: true, recording: true };
  }

  function stopRecording() {
    recording = false;
    document.removeEventListener("input", onRecordEvent, true);
    document.removeEventListener("change", onRecordEvent, true);
    document.removeEventListener("click", onRecordClick, true);
    const fields = [];
    collectFields(document, fields);
    fields.forEach(rememberField);
    const latest = [...recorded.values()].filter((field) => field.value || field.checked);
    return {
      ok: true,
      url: location.href,
      title: document.title,
      fields: latest,
      clicks: recordedSteps.filter((step) => step.kind === "click"),
      steps: recordedSteps.slice(),
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) return undefined;
    if (message.type === "FORM_GHOST_FILL") {
      fillPage(message).then(sendResponse).catch((error) => {
        sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
      });
      return true;
    }
    if (message.type === "FORM_GHOST_REPLAY") {
      replayFrom(message.recording, message.settings || {}, message.startIndex || 0).then(sendResponse).catch((error) => {
        sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Replay failed." });
      });
      return true;
    }
    if (message.type === "FORM_GHOST_RECORD_START" || message.type === "FORM_GHOST_RECORD_RESUME") {
      sendResponse(startRecording());
      return false;
    }
    if (message.type === "FORM_GHOST_RECORD_STOP") {
      sendResponse(stopRecording());
      return false;
    }
    return undefined;
  });
})();
