(function () {
  if (window.__fillcallInstalled) return;
  window.__fillcallInstalled = true;

  const engine = globalThis.FillcallEngine;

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

  function isVisible(el) {
    if (el.disabled || el.readOnly) return false;
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    if (el.getClientRects().length === 0) return false;
    return true;
  }

  function collectFields(root, out) {
    const nodes = root.querySelectorAll("input, textarea, select");
    nodes.forEach((el) => out.push(el));
    const all = root.querySelectorAll("*");
    all.forEach((el) => {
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
    el.dispatchEvent(new view.Event("blur", { bubbles: true }));
  }

  function currentValue(el) {
    return String(el.value || "").trim();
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
        element: option,
      }));
      const matched = engine.matchSelectOption(options, key, next);
      if (!matched) return false;
      next = matched.value;
    } else if (meta.type === "date") {
      if (key === "birthday" && !/^\d{4}-\d{2}-\d{2}$/.test(values.birthday)) return false;
      if (key !== "birthday") return false;
      next = values.birthday;
    } else if (meta.type === "month" || meta.type === "week" || meta.type === "time" || meta.type === "datetime-local" || meta.type === "number") {
      if (meta.type === "number" && key !== "birthdayDay" && key !== "birthdayMonth" && key !== "birthdayYear" && key !== "postalCode") {
        if (!/^\d+$/.test(next)) return false;
      }
      if (meta.type !== "number" && key !== "birthday") return false;
    }

    if (!overwrite && currentValue(el) && currentValue(el) !== next) return false;
    if (currentValue(el) === next) return false;

    el.focus({ preventScroll: true });
    setNativeValue(el, next);
    el.setAttribute("data-fillcall", "filled");
    return currentValue(el) === String(next).trim() || el.tagName === "SELECT";
  }

  function fillPage(profile, settings) {
    if (!engine) return { ok: false, filled: 0, error: "Fill engine did not load." };
    const values = engine.buildValues(profile || {});
    const overwrite = Boolean(settings && settings.overwrite);
    const fields = [];
    collectFields(document, fields);

    let filled = 0;
    let matched = 0;
    const used = [];

    for (const el of fields) {
      if (!isVisible(el)) continue;
      const meta = fieldMeta(el);
      const key = engine.classifyField(meta);
      if (!key) continue;
      matched += 1;
      if (fillElement(el, key, values, overwrite)) {
        filled += 1;
        used.push(key);
      }
    }

    return { ok: true, filled, matched, fields: used };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "FILLCALL_FILL") return undefined;
    try {
      sendResponse(fillPage(message.profile, message.settings));
    } catch (error) {
      sendResponse({ ok: false, filled: 0, error: error && error.message ? error.message : "Fill failed." });
    }
    return false;
  });
})();
