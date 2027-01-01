(function () {
  if (window.__fillcallInstalled) return;
  window.__fillcallInstalled = true;

  const engine = globalThis.FillcallEngine;
  let recording = false;
  const recorded = new Map();
  const recordedClicks = [];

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
      type: (el.getAttribute("type") || el.type || "").toLowerCase(),
      tag: el.tagName.toLowerCase(),
    };
  }

  function questionText(el) {
    const meta = fieldMeta(el);
    return [meta.label, meta.ariaLabel, meta.placeholder, meta.name, meta.id].filter(Boolean).join(" ");
  }

  function isVisible(el) {
    if (el.disabled) return false;
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    if (el.getClientRects().length === 0) return false;
    return true;
  }

  function collectFields(root, out) {
    root.querySelectorAll("input, textarea, select").forEach((el) => out.push(el));
    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) collectFields(el.shadowRoot, out);
    });
  }

  function setNativeValue(el, value) {
    const view = el.ownerDocument.defaultView;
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
    const descriptor = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, "checked");
    if (descriptor && descriptor.set) descriptor.set.call(el, checked);
    else el.checked = checked;
    el.dispatchEvent(new view.Event("input", { bubbles: true }));
    el.dispatchEvent(new view.Event("change", { bubbles: true }));
  }

  function currentValue(el) {
    if (el.type === "checkbox" || el.type === "radio") return el.checked ? (el.value || "on") : "";
    return String(el.value || "").trim();
  }

  function cssEscape(value) {
    if (window.CSS && CSS.escape) return CSS.escape(value);
    return String(value).replace(/"/g, '\\"');
  }

  function selectorFor(el) {
    if (el.id) return "#" + cssEscape(el.id);
    if (el.name) {
      const tag = el.tagName.toLowerCase();
      const base = tag + '[name="' + cssEscape(el.name) + '"]';
      if (el.type === "radio" || el.type === "checkbox") {
        return base + '[value="' + cssEscape(el.value || "") + '"]';
      }
      return base;
    }
    return "";
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function truthyAnswer(value) {
    return /^(yes|true|y|1|on|checked)$/i.test(String(value || "").trim());
  }

  function falsyAnswer(value) {
    return /^(no|false|n|0|off|unchecked)$/i.test(String(value || "").trim());
  }

  function fillRaw(el, value, overwrite) {
    const next = String(value == null ? "" : value);
    if (el.type === "checkbox") {
      const shouldCheck = truthyAnswer(next) || next === el.value;
      const shouldClear = falsyAnswer(next);
      if (!shouldCheck && !shouldClear) return false;
      if (!overwrite && el.checked && shouldClear) return false;
      if (el.checked === shouldCheck) return false;
      setChecked(el, shouldCheck);
      return el.checked === shouldCheck;
    }
    if (el.type === "radio") {
      const label = labelText(el).toLowerCase();
      const wanted = next.trim().toLowerCase();
      if (String(el.value).toLowerCase() !== wanted && label !== wanted && !label.includes(wanted)) return false;
      if (el.checked) return false;
      setChecked(el, true);
      return el.checked;
    }
    if (el.readOnly) return false;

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
    el.focus({ preventScroll: true });
    setNativeValue(el, chosen);
    el.setAttribute("data-fillcall", "filled");
    return currentValue(el) === String(chosen).trim() || el.tagName === "SELECT" || el.type === "checkbox";
  }

  function fillElement(el, key, values, overwrite) {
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
    } else if (meta.type === "date") {
      if (key !== "birthday" || !/^\d{4}-\d{2}-\d{2}$/.test(values.birthday)) return false;
      next = values.birthday;
    } else if (meta.type === "checkbox" || meta.type === "radio" || meta.type === "password" || meta.type === "hidden") {
      return false;
    }
    return fillRaw(el, next, overwrite);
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
      if (field.label && labelText(el) === field.label && el.tagName.toLowerCase() === field.tag) return true;
      return false;
    }) || null;
  }

  async function replayRecording(recordingData, settings) {
    const overwrite = Boolean(settings && settings.overwrite);
    const delay = Math.max(0, Number(settings && settings.delayMs) || 0);
    let filled = 0;
    for (const field of recordingData.fields || []) {
      const el = findRecorded(field);
      if (!el || !isVisible(el)) continue;
      if (field.type === "checkbox" || field.type === "radio") {
        if (!overwrite && el.checked && !field.checked) continue;
        if (el.checked !== Boolean(field.checked)) {
          setChecked(el, Boolean(field.checked));
          filled += 1;
        }
      } else if (fillRaw(el, field.value, overwrite)) {
        filled += 1;
      }
      if (delay) await sleep(delay);
    }
    if (settings && settings.replayClicks) {
      for (const click of recordingData.clicks || []) {
        let target = null;
        try { target = click.selector ? document.querySelector(click.selector) : null; } catch (_error) { target = null; }
        if (target) {
          target.click();
          if (delay) await sleep(Math.max(delay, 120));
        }
      }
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

    if (payload.recording) {
      filled += await replayRecording(payload.recording, settings);
    }

    const values = engine.buildValues(payload.profile || {});
    const fields = [];
    collectFields(document, fields);
    const unmatched = [];

    for (const el of fields) {
      if (!isVisible(el) || el.readOnly) continue;
      if (el.type === "password" || el.type === "hidden" || el.type === "file") continue;
      const meta = fieldMeta(el);
      if (engine.shouldSkip(meta) && el.type !== "checkbox" && el.type !== "radio") continue;
      const key = engine.classifyField(meta);
      if (key && payload.profile) {
        matched += 1;
        if (fillElement(el, key, values, overwrite)) {
          filled += 1;
          if (delay) await sleep(delay);
        }
        continue;
      }
      if (!currentValue(el) || overwrite) {
        unmatched.push({ el, text: questionText(el) });
      }
    }

    if (settings.smartMatch !== false && unmatched.length && payload.questions && payload.questions.length) {
      const answers = await chrome.runtime.sendMessage({
        type: "FILLCALL_MATCH_QUESTIONS",
        fields: unmatched.map((item, index) => ({ index, text: item.text })),
        questions: payload.questions,
      });
      for (const hit of answers && answers.matches ? answers.matches : []) {
        const target = unmatched[hit.index];
        if (!target) continue;
        matched += 1;
        if (fillRaw(target.el, hit.answer, overwrite)) {
          filled += 1;
          if (delay) await sleep(delay);
        }
      }
    }

    return { ok: true, filled, matched };
  }

  function rememberField(el) {
    if (!recording || !el || !el.tagName) return;
    const tag = el.tagName.toLowerCase();
    if (tag !== "input" && tag !== "textarea" && tag !== "select") return;
    if (el.type === "password" || el.type === "hidden" || el.type === "file" || el.type === "submit" || el.type === "button") return;
    const key = selectorFor(el) || (el.name || el.id || labelText(el) || tag);
    recorded.set(key, {
      selector: selectorFor(el),
      name: el.name || "",
      id: el.id || "",
      label: labelText(el),
      type: (el.type || "").toLowerCase(),
      tag,
      value: el.type === "checkbox" || el.type === "radio" ? (el.value || "on") : String(el.value || ""),
      checked: Boolean(el.checked),
    });
  }

  function onRecordEvent(event) {
    rememberField(event.target);
  }

  function onRecordClick(event) {
    if (!recording) return;
    const button = event.target.closest("button, input[type='submit'], input[type='button'], a");
    if (!button) return;
    const selector = selectorFor(button) || (button.id ? "#" + cssEscape(button.id) : "");
    if (!selector && !button.innerText) return;
    recordedClicks.push({
      selector,
      text: String(button.innerText || button.value || "").trim().slice(0, 80),
    });
  }

  function startRecording() {
    recording = true;
    recorded.clear();
    recordedClicks.length = 0;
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
    return {
      ok: true,
      url: location.href,
      title: document.title,
      fields: [...recorded.values()].filter((field) => field.value || field.checked),
      clicks: recordedClicks.slice(),
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) return undefined;
    if (message.type === "FILLCALL_FILL") {
      fillPage(message).then(sendResponse).catch((error) => {
        sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
      });
      return true;
    }
    if (message.type === "FILLCALL_RECORD_START") {
      sendResponse(startRecording());
      return false;
    }
    if (message.type === "FILLCALL_RECORD_STOP") {
      sendResponse(stopRecording());
      return false;
    }
    return undefined;
  });
})();
