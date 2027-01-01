(function (root) {
  const HEADER = ["kind", "profile", "url_pattern", "key", "value", "extra"];

  function escapeCell(value) {
    const text = String(value == null ? "" : value);
    if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    const source = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (quoted) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else quoted = false;
        } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") cell += ch;
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter((item) => item.some((value) => String(value || "").trim()));
  }

  function exportVaultCsv(data) {
    const lines = [HEADER.join(",")];
    for (const profile of data.profiles || []) {
      lines.push(["profile", profile.name || "", profile.urlPattern || "", profile.id || "", "", ""].map(escapeCell).join(","));
      const details = profile.details || {};
      for (const key of Object.keys(details)) {
        if (!String(details[key] || "").trim()) continue;
        lines.push(["detail", profile.name || "", profile.urlPattern || "", key, details[key], ""].map(escapeCell).join(","));
      }
      for (const question of profile.questions || []) {
        lines.push(["question", profile.name || "", "", question.question || "", question.answer || "", ""].map(escapeCell).join(","));
      }
    }
    for (const recording of data.recordings || []) {
      const steps = recording.steps && recording.steps.length
        ? recording.steps
        : [
            ...(recording.fields || []).map((field) => ({ kind: "field", ...field })),
            ...(recording.clicks || []).map((click) => ({ kind: "click", ...click })),
          ];
      for (const step of steps) {
        if (step.kind === "click") {
          lines.push(["click", recording.name || "", recording.url || "", step.selector || "", step.text || "", step.submit ? "submit" : ""].map(escapeCell).join(","));
        } else {
          lines.push([
            "field",
            recording.name || "",
            recording.url || "",
            step.selector || step.name || step.id || step.label || "",
            step.value || "",
            JSON.stringify({
              name: step.name || "",
              id: step.id || "",
              label: step.label || "",
              type: step.type || "",
              tag: step.tag || "",
              checked: Boolean(step.checked),
            }),
          ].map(escapeCell).join(","));
        }
      }
    }
    return lines.join("\n") + "\n";
  }

  function findProfile(data, name) {
    const wanted = String(name || "").trim() || "Imported";
    let profile = (data.profiles || []).find((item) => item.name === wanted);
    if (!profile) {
      profile = { id: "profile-" + Date.now() + "-" + Math.random().toString(16).slice(2), name: wanted, urlPattern: "", details: {}, questions: [] };
      data.profiles.push(profile);
    }
    profile.details = profile.details || {};
    profile.questions = profile.questions || [];
    return profile;
  }

  function importVaultCsv(data, text) {
    const rows = parseCsv(text);
    if (!rows.length) throw new Error("The CSV file is empty.");
    const header = rows[0].map((cell) => String(cell || "").trim().toLowerCase());
    const index = Object.fromEntries(HEADER.map((name) => [name, header.indexOf(name)]));
    if (index.kind < 0 || index.profile < 0) throw new Error("The CSV needs kind and profile columns.");
    const recordings = new Map();
    let imported = 0;

    for (const row of rows.slice(1)) {
      const kind = String(row[index.kind] || "").trim().toLowerCase();
      const profileName = String(row[index.profile] || "").trim();
      const urlPattern = index.url_pattern >= 0 ? String(row[index.url_pattern] || "").trim() : "";
      const key = index.key >= 0 ? String(row[index.key] || "") : "";
      const value = index.value >= 0 ? String(row[index.value] || "") : "";
      const extra = index.extra >= 0 ? String(row[index.extra] || "") : "";
      if (!kind) continue;

      if (kind === "profile") {
        const profile = findProfile(data, profileName);
        if (urlPattern) profile.urlPattern = urlPattern;
        imported += 1;
      } else if (kind === "detail") {
        const profile = findProfile(data, profileName);
        if (urlPattern) profile.urlPattern = urlPattern;
        if (key) profile.details[key] = value;
        imported += 1;
      } else if (kind === "question") {
        const profile = findProfile(data, profileName);
        if (key && value && !profile.questions.some((item) => item.question === key && item.answer === value)) {
          profile.questions.push({ id: "q-" + Date.now() + "-" + imported, question: key, answer: value });
        }
        imported += 1;
      } else if (kind === "field" || kind === "click") {
        const mapKey = profileName + "\n" + urlPattern;
        if (!recordings.has(mapKey)) {
          recordings.set(mapKey, {
            id: "rec-" + Date.now() + "-" + recordings.size,
            name: profileName || "Imported recording",
            url: urlPattern,
            title: "",
            fields: [],
            clicks: [],
            steps: [],
            updatedAt: Date.now(),
          });
        }
        const recording = recordings.get(mapKey);
        if (kind === "click") {
          const click = { kind: "click", selector: key, text: value, submit: extra === "submit" };
          recording.clicks.push(click);
          recording.steps.push(click);
        } else {
          let meta = {};
          try { meta = extra ? JSON.parse(extra) : {}; } catch (_error) { meta = {}; }
          const field = {
            kind: "field",
            selector: key,
            name: meta.name || "",
            id: meta.id || "",
            label: meta.label || "",
            type: meta.type || "",
            tag: meta.tag || "input",
            value,
            checked: Boolean(meta.checked),
          };
          recording.fields.push(field);
          recording.steps.push(field);
        }
        imported += 1;
      }
    }

    data.recordings = data.recordings || [];
    for (const recording of recordings.values()) {
      const existing = data.recordings.findIndex((item) => item.name === recording.name && item.url === recording.url);
      if (existing >= 0) data.recordings[existing] = recording;
      else data.recordings.unshift(recording);
    }
    return imported;
  }

  const api = { parseCsv, exportVaultCsv, importVaultCsv };
  root.FormGhostCsv = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
