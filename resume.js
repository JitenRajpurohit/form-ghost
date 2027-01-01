(function (root) {
  const SECTION = /^(experience|work experience|professional experience|employment|work history|education|skills|technical skills|summary|professional summary|profile|about|projects|certifications)\b/i;

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function linesOf(text) {
    return String(text || "")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((line) => clean(line))
      .filter(Boolean);
  }

  function titleCase(value) {
    const text = clean(value);
    if (text && text === text.toUpperCase()) {
      return text.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
    }
    return text;
  }

  function looksLikeName(line) {
    const text = clean(line);
    if (!text || text.length > 60) return false;
    if (/[@\d]|https?:|linkedin|github|resume|curriculum|vitae/i.test(text)) return false;
    const words = text.split(" ");
    if (words.length < 2 || words.length > 4) return false;
    return words.every((word) => /^[A-Za-z][A-Za-z'.-]*$/.test(word));
  }

  function splitName(fullName) {
    const parts = titleCase(fullName).split(" ").filter(Boolean);
    if (parts.length === 2) return { firstName: parts[0], middleName: "", lastName: parts[1] };
    if (parts.length > 2) return { firstName: parts[0], middleName: parts.slice(1, -1).join(" "), lastName: parts[parts.length - 1] };
    return { firstName: parts[0] || "", middleName: "", lastName: "" };
  }

  function firstMatch(text, pattern) {
    const match = String(text || "").match(pattern);
    return match ? clean(match[1] || match[0]) : "";
  }

  function sectionLines(lines, names) {
    const start = lines.findIndex((line) => names.some((name) => line.toLowerCase() === name || line.toLowerCase().startsWith(name + " ")));
    if (start < 0) return [];
    const out = [];
    for (let i = start + 1; i < lines.length; i += 1) {
      if (SECTION.test(lines[i]) && !names.some((name) => lines[i].toLowerCase().startsWith(name))) break;
      out.push(lines[i]);
    }
    return out;
  }

  function parseJob(lines) {
    const block = sectionLines(lines, ["experience", "work experience", "professional experience", "employment", "work history"]);
    if (!block.length) return { jobTitle: "", company: "" };
    const usable = block.filter((line) => !/^\d{4}|present|current/i.test(line) && !/^[A-Za-z .'-]+,\s*[A-Z]{2}\b/.test(line));
    const joined = usable[0] || "";
    const at = joined.match(/^(.+?)\s+(?:at|@|—|-)\s+(.+)$/i);
    if (at) return { jobTitle: clean(at[1]), company: clean(at[2]) };
    if (usable.length >= 2) return { jobTitle: usable[0], company: usable[1] };
    return { jobTitle: joined, company: "" };
  }

  function parseResume(text) {
    const source = String(text || "");
    const lines = linesOf(source);
    const details = {
      firstName: "",
      middleName: "",
      lastName: "",
      birthday: "",
      email: "",
      phone: "",
      username: "",
      website: "",
      address1: "",
      address2: "",
      city: "",
      state: "",
      postalCode: "",
      country: "",
      company: "",
      jobTitle: "",
    };
    const extras = [];

    details.email = firstMatch(source, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const phone = source.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/);
    if (phone && phone[0].replace(/\D/g, "").length >= 10) details.phone = clean(phone[0]);

    const urls = source.match(/https?:\/\/[^\s)]+|www\.[^\s)]+|(?:linkedin\.com|github\.com)\/[^\s)]+/gi) || [];
    const normalizedUrls = urls.map((url) => url.replace(/[.,;]+$/, "")).map((url) => (/^https?:\/\//i.test(url) ? url : "https://" + url));
    const linkedin = normalizedUrls.find((url) => /linkedin\.com/i.test(url)) || "";
    const github = normalizedUrls.find((url) => /github\.com/i.test(url)) || "";
    const site = normalizedUrls.find((url) => !/linkedin\.com|github\.com/i.test(url)) || "";
    details.website = site || linkedin || github;
    if (linkedin) {
      const slug = linkedin.split("/").filter(Boolean).pop();
      if (slug && !/^(in|pub)$/i.test(slug)) details.username = slug;
      extras.push({ question: "LinkedIn profile", answer: linkedin });
    }
    if (github) extras.push({ question: "GitHub profile", answer: github });

    const labeledName = firstMatch(source, /(?:^|\n)\s*(?:name|full name)\s*[:\-]\s*([A-Za-z][A-Za-z .'-]{2,60})/i);
    const nameLine = labeledName || lines.find(looksLikeName) || "";
    if (nameLine) Object.assign(details, splitName(nameLine));

    const birthday = firstMatch(source, /(?:date of birth|birthday|dob)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})/i);
    if (/^\d{4}-\d{2}-\d{2}$/.test(birthday)) details.birthday = birthday;
    else {
      const parts = birthday.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
      if (parts) {
        const year = parts[3].length === 2 ? "19" + parts[3] : parts[3];
        details.birthday = year + "-" + parts[1].padStart(2, "0") + "-" + parts[2].padStart(2, "0");
      }
    }

    const street = firstMatch(source, /(\d{1,6}\s+[A-Za-z0-9 .'-]+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|Court|Ct)\.?)/i);
    if (street) details.address1 = street;
    const apt = firstMatch(source, /\b(?:apt|apartment|suite|unit)\b\.?\s*#?\s*([A-Za-z0-9-]+)/i);
    if (apt) details.address2 = apt;
    const cityLine = source.match(/([A-Za-z .'-]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)/);
    if (cityLine) {
      details.city = clean(cityLine[1].split("\n").pop());
      details.state = cityLine[2];
      details.postalCode = cityLine[3];
      details.country = "United States";
    } else {
      const zip = firstMatch(source, /\b(\d{5}(?:-\d{4})?)\b/);
      if (zip) details.postalCode = zip;
    }
    const country = firstMatch(source, /(?:^|\n)\s*(United States|USA|India|Canada|United Kingdom|Australia)\s*(?:\n|$)/i);
    if (country) details.country = /^(usa|united states)$/i.test(country) ? "United States" : titleCase(country);

    const job = parseJob(lines);
    details.jobTitle = job.jobTitle;
    details.company = job.company;

    const summary = sectionLines(lines, ["summary", "professional summary", "profile", "about"]).slice(0, 4).join(" ");
    if (summary) extras.push({ question: "Professional summary", answer: summary.slice(0, 500) });
    const skills = sectionLines(lines, ["skills", "technical skills"]).slice(0, 6).join(", ");
    if (skills) extras.push({ question: "Skills", answer: skills.slice(0, 500) });
    const education = sectionLines(lines, ["education"]).slice(0, 4).join(" · ");
    if (education) extras.push({ question: "Education", answer: education.slice(0, 500) });

    const found = Object.values(details).filter(Boolean).length + extras.length;
    return { details, extras, found, text: lines.join("\n") };
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot unpack the resume.");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function readU16(view, offset) { return view.getUint16(offset, true); }
  function readU32(view, offset) { return view.getUint32(offset, true); }

  async function unzipEntry(buffer, wanted) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 22 - 65536; i -= 1) {
      if (readU32(view, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("That Word file could not be read.");
    const entries = readU16(view, eocd + 10);
    let offset = readU32(view, eocd + 16);
    const decoder = new TextDecoder();
    for (let i = 0; i < entries; i += 1) {
      if (readU32(view, offset) !== 0x02014b50) break;
      const method = readU16(view, offset + 10);
      const compressed = readU32(view, offset + 20);
      const nameLen = readU16(view, offset + 28);
      const extraLen = readU16(view, offset + 30);
      const commentLen = readU16(view, offset + 32);
      const local = readU32(view, offset + 42);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
      if (name === wanted) {
        const localName = readU16(view, local + 26);
        const localExtra = readU16(view, local + 28);
        const start = local + 30 + localName + localExtra;
        const data = bytes.subarray(start, start + compressed);
        const raw = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
        if (!raw) throw new Error("That Word file uses an unsupported compression.");
        return decoder.decode(raw);
      }
      offset += 46 + nameLen + extraLen + commentLen;
    }
    throw new Error("That Word file has no readable document text.");
  }

  function xmlToText(xml) {
    return String(xml || "")
      .replace(/<w:tab\b[^/]*\/>/g, "\t")
      .replace(/<w:br\b[^/]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  async function extractDocx(buffer) {
    return xmlToText(await unzipEntry(buffer, "word/document.xml"));
  }

  async function extractPdf(buffer) {
    const pdfjs = await import(root.chrome && chrome.runtime ? chrome.runtime.getURL("vendor/pdfjs/pdf.min.mjs") : new URL("./vendor/pdfjs/pdf.min.mjs", root.location ? root.location.href : "file:///").href);
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = root.chrome && chrome.runtime
        ? chrome.runtime.getURL("vendor/pdfjs/pdf.worker.min.mjs")
        : new URL("./vendor/pdfjs/pdf.worker.min.mjs", root.location.href).href;
    }
    const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const loading = pdfjs.getDocument({ data, disableWorker: true, isEvalSupported: false, useSystemFonts: true });
    const doc = await loading.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = "";
      const lines = [];
      for (const item of content.items) {
        const piece = item.str || "";
        line += piece;
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        } else if (piece && !piece.endsWith(" ")) line += " ";
      }
      if (line) lines.push(line);
      pages.push(lines.join("\n"));
    }
    return pages.join("\n");
  }

  async function extractResume(file) {
    const name = String(file.name || "").toLowerCase();
    const buffer = await file.arrayBuffer();
    let text = "";
    if (name.endsWith(".pdf") || file.type === "application/pdf") text = await extractPdf(buffer);
    else if (name.endsWith(".docx")) text = await extractDocx(buffer);
    else if (name.endsWith(".txt") || name.endsWith(".md") || (file.type || "").startsWith("text/")) text = new TextDecoder().decode(buffer);
    else throw new Error("Upload a PDF, Word .docx, or text resume.");
    if (!clean(text)) throw new Error("No readable text was found. Use a text PDF, Word file, or plain text resume.");
    return parseResume(text);
  }

  const api = { parseResume, extractDocx, extractPdf, extractResume, xmlToText };
  root.FormGhostResume = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
