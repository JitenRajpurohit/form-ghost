(function (root) {
  const US_STATES = {
    al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california",
    co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia",
    hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa",
    ks: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland",
    ma: "massachusetts", mi: "michigan", mn: "minnesota", ms: "mississippi",
    mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada", nh: "new hampshire",
    nj: "new jersey", nm: "new mexico", ny: "new york", nc: "north carolina",
    nd: "north dakota", oh: "ohio", ok: "oklahoma", or: "oregon", pa: "pennsylvania",
    ri: "rhode island", sc: "south carolina", sd: "south dakota", tn: "tennessee",
    tx: "texas", ut: "utah", vt: "vermont", va: "virginia", wa: "washington",
    wv: "west virginia", wi: "wisconsin", wy: "wyoming", dc: "district of columbia",
  };

  const COUNTRY_ALIASES = {
    us: ["us", "usa", "united states", "united states of america", "u s", "u s a"],
    usa: ["us", "usa", "united states", "united states of america"],
    "united states": ["us", "usa", "united states", "united states of america"],
    "united states of america": ["us", "usa", "united states", "united states of america"],
    uk: ["uk", "gb", "united kingdom", "great britain", "britain"],
    gb: ["uk", "gb", "united kingdom", "great britain"],
    "united kingdom": ["uk", "gb", "united kingdom", "great britain"],
    in: ["in", "ind", "india"],
    india: ["in", "ind", "india"],
    ca: ["ca", "can", "canada"],
    canada: ["ca", "can", "canada"],
    au: ["au", "aus", "australia"],
    australia: ["au", "aus", "australia"],
  };

  const AUTOCOMPLETE = {
    "given-name": "firstName",
    "additional-name": "middleName",
    "family-name": "lastName",
    name: "fullName",
    nickname: "firstName",
    email: "email",
    username: "username",
    tel: "phone",
    "tel-national": "phone",
    "tel-local": "phone",
    "street-address": "address1",
    "address-line1": "address1",
    "address-line2": "address2",
    "address-line3": "address2",
    "address-level2": "city",
    "address-level1": "state",
    "postal-code": "postalCode",
    country: "country",
    "country-name": "country",
    organization: "company",
    "organization-title": "jobTitle",
    url: "website",
    bday: "birthday",
    "bday-day": "birthdayDay",
    "bday-month": "birthdayMonth",
    "bday-year": "birthdayYear",
  };

  const SKIP_AUTOCOMPLETE = new Set([
    "one-time-code",
    "current-password",
    "new-password",
    "cc-name",
    "cc-given-name",
    "cc-additional-name",
    "cc-family-name",
    "cc-number",
    "cc-exp",
    "cc-exp-month",
    "cc-exp-year",
    "cc-csc",
    "cc-type",
    "transaction-currency",
    "transaction-amount",
  ]);

  const SKIP_TYPES = new Set([
    "password",
    "hidden",
    "submit",
    "button",
    "reset",
    "file",
    "image",
    "checkbox",
    "radio",
    "range",
    "color",
    "search",
  ]);

  // More specific phrases first. Each phrase is matched as whole words.
  const RULES = [
    { key: "email", phrases: ["email", "e mail", "mail address", "correo"] },
    { key: "username", phrases: ["username", "user name", "userid", "user id", "login"] },
    { key: "firstName", phrases: ["first name", "firstname", "given name", "forename", "fname"] },
    { key: "lastName", phrases: ["last name", "lastname", "family name", "surname", "lname"] },
    { key: "middleName", phrases: ["middle name", "middlename", "middle initial"] },
    { key: "fullName", phrases: ["full name", "your name", "contact name", "customer name", "recipient name", "name"] },
    { key: "phone", phrases: ["phone", "mobile", "telephone", "cell", "cellphone", "cell phone", "tel", "contact number", "phone number"] },
    { key: "address2", phrases: ["address line 2", "address 2", "address2", "apt", "apartment", "suite", "unit", "floor"] },
    { key: "address1", phrases: ["address line 1", "address 1", "address1", "street address", "street", "mailing address", "home address", "address"] },
    { key: "city", phrases: ["city", "town", "suburb", "locality"] },
    { key: "state", phrases: ["state", "province", "region", "county"] },
    { key: "postalCode", phrases: ["zip", "zip code", "zipcode", "postal", "postal code", "postcode", "post code", "pin", "pin code", "pincode"] },
    { key: "country", phrases: ["country", "nation"] },
    { key: "company", phrases: ["company", "organization", "organisation", "employer", "business", "firm"] },
    { key: "jobTitle", phrases: ["job title", "jobtitle", "position", "occupation", "designation"] },
    { key: "website", phrases: ["website", "web site", "homepage", "home page", "portfolio", "url"] },
    { key: "birthday", phrases: ["birthday", "birth date", "birthdate", "date of birth", "dob"] },
  ];

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function normalize(value) {
    return clean(value)
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .toLowerCase()
      .replace(/[_./\\-]+/g, " ")
      .replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasPhrase(text, phrase) {
    if (!text || !phrase) return false;
    return (" " + text + " ").includes(" " + phrase + " ");
  }

  function autocompleteToken(value) {
    const raw = clean(value).toLowerCase();
    if (!raw || raw === "on" || raw === "off") return "";
    const parts = raw.split(/\s+/);
    return parts[parts.length - 1];
  }

  function shouldSkip(meta) {
    const type = clean(meta.type).toLowerCase();
    if (SKIP_TYPES.has(type)) return true;
    const token = autocompleteToken(meta.autocomplete);
    if (SKIP_AUTOCOMPLETE.has(token) || token.startsWith("cc-")) return true;
    const blob = normalize([meta.name, meta.id, meta.placeholder, meta.ariaLabel, meta.label].join(" "));
    if (hasPhrase(blob, "password") || hasPhrase(blob, "passwd") || hasPhrase(blob, "cvv") || hasPhrase(blob, "cvc") || hasPhrase(blob, "card number") || hasPhrase(blob, "credit card") || hasPhrase(blob, "captcha")) {
      return true;
    }
    return false;
  }

  function classifyField(meta) {
    if (shouldSkip(meta)) return null;

    const token = autocompleteToken(meta.autocomplete);
    if (token && AUTOCOMPLETE[token]) {
      const key = AUTOCOMPLETE[token];
      if (key === "fullName" && looksLikeSplitName(meta)) {
        const split = splitNameKey(meta);
        if (split) return split;
      }
      return key;
    }

    const type = clean(meta.type).toLowerCase();
    if (type === "email") return "email";
    if (type === "tel") return "phone";
    if (type === "url") return "website";

    const sources = [meta.name, meta.id, meta.placeholder, meta.ariaLabel, meta.label]
      .map(normalize)
      .filter(Boolean);

    for (const rule of RULES) {
      for (const source of sources) {
        if (rule.phrases.some((phrase) => hasPhrase(source, phrase))) {
          if (rule.key === "fullName" && (hasPhrase(source, "first") || hasPhrase(source, "last") || hasPhrase(source, "middle") || hasPhrase(source, "user") || hasPhrase(source, "company") || hasPhrase(source, "file") || hasPhrase(source, "domain"))) {
            continue;
          }
          if (rule.key === "jobTitle" && hasPhrase(source, "title") && !hasPhrase(source, "job") && !hasPhrase(source, "job title") && (hasPhrase(source, "mr") || hasPhrase(source, "page") || sources.some((s) => hasPhrase(s, "salutation")))) {
            continue;
          }
          if (rule.key === "state" && hasPhrase(source, "united")) continue;
          return rule.key;
        }
      }
    }

    if (type === "date" && sources.some((source) => hasPhrase(source, "birth") || hasPhrase(source, "dob"))) {
      return "birthday";
    }

    return null;
  }

  function looksLikeSplitName(meta) {
    const blob = normalize([meta.name, meta.id, meta.label, meta.placeholder].join(" "));
    return hasPhrase(blob, "first") || hasPhrase(blob, "last") || hasPhrase(blob, "given") || hasPhrase(blob, "family") || hasPhrase(blob, "surname");
  }

  function splitNameKey(meta) {
    const blob = normalize([meta.name, meta.id, meta.label, meta.placeholder, meta.autocomplete].join(" "));
    if (hasPhrase(blob, "first") || hasPhrase(blob, "given") || hasPhrase(blob, "fname")) return "firstName";
    if (hasPhrase(blob, "last") || hasPhrase(blob, "family") || hasPhrase(blob, "surname") || hasPhrase(blob, "lname")) return "lastName";
    return null;
  }

  function splitBirthday(birthday) {
    const match = clean(birthday).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return { birthdayDay: "", birthdayMonth: "", birthdayYear: "" };
    return {
      birthdayYear: match[1],
      birthdayMonth: String(Number(match[2])),
      birthdayDay: String(Number(match[3])),
      birthdayMonthPadded: match[2],
      birthdayDayPadded: match[3],
    };
  }

  function buildValues(profile) {
    const firstName = clean(profile && profile.firstName);
    const lastName = clean(profile && profile.lastName);
    const middleName = clean(profile && profile.middleName);
    const fullName = clean([firstName, middleName, lastName].filter(Boolean).join(" "));
    const birthday = clean(profile && profile.birthday);
    const parts = splitBirthday(birthday);
    return {
      firstName,
      middleName,
      lastName,
      fullName,
      email: clean(profile && profile.email),
      phone: clean(profile && profile.phone),
      username: clean(profile && profile.username),
      address1: clean(profile && profile.address1),
      address2: clean(profile && profile.address2),
      city: clean(profile && profile.city),
      state: clean(profile && profile.state),
      postalCode: clean(profile && profile.postalCode),
      country: clean(profile && profile.country),
      company: clean(profile && profile.company),
      jobTitle: clean(profile && profile.jobTitle),
      website: clean(profile && profile.website),
      birthday,
      birthdayDay: parts.birthdayDay,
      birthdayMonth: parts.birthdayMonth,
      birthdayYear: parts.birthdayYear,
      birthdayDayPadded: parts.birthdayDayPadded || "",
      birthdayMonthPadded: parts.birthdayMonthPadded || "",
    };
  }

  function profileHasDetails(profile) {
    const values = buildValues(profile || {});
    return ["firstName", "lastName", "email", "phone", "address1", "city", "postalCode", "company"].some((key) => values[key]);
  }

  function aliasesFor(key, value) {
    const normalized = normalize(value);
    const aliases = new Set([normalized, clean(value).toLowerCase()]);
    if (!normalized) return aliases;

    if (key === "country") {
      const list = COUNTRY_ALIASES[normalized] || COUNTRY_ALIASES[clean(value).toLowerCase()];
      if (list) list.forEach((item) => aliases.add(normalize(item)));
    }

    if (key === "state") {
      const short = clean(value).toLowerCase();
      if (US_STATES[short]) {
        aliases.add(short);
        aliases.add(US_STATES[short]);
      }
      const found = Object.entries(US_STATES).find(([, name]) => name === normalized);
      if (found) {
        aliases.add(found[0]);
        aliases.add(found[1]);
      }
    }

    if (key === "birthdayMonth" || key === "birthdayDay") {
      aliases.add(String(Number(normalized)));
      aliases.add(normalized.padStart(2, "0"));
    }

    return aliases;
  }

  function matchSelectOption(options, key, value) {
    const wanted = aliasesFor(key, value);
    if (![...wanted].some(Boolean)) return null;

    const scored = [];
    for (const option of options) {
      if (option.disabled) continue;
      const valueNorm = normalize(option.value);
      const textNorm = normalize(option.text);
      if (!valueNorm && !textNorm) continue;
      if (wanted.has(valueNorm) || wanted.has(textNorm) || wanted.has(clean(option.value).toLowerCase()) || wanted.has(clean(option.text).toLowerCase())) {
        scored.push({ option, score: 3 });
        continue;
      }
      for (const alias of wanted) {
        if (!alias || alias.length < 2) continue;
        if (textNorm === alias || valueNorm === alias) {
          scored.push({ option, score: 3 });
          break;
        }
        if ((textNorm.startsWith(alias + " ") || textNorm.endsWith(" " + alias)) && alias.length > 2) {
          scored.push({ option, score: 1 });
          break;
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.length ? scored[0].option : null;
  }

  function formatDateValue(iso, meta) {
    const match = clean(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return clean(iso);
    const type = clean(meta && meta.type).toLowerCase();
    if (type === "date" || type === "datetime-local") return match[0];
    if (type === "month") return match[1] + "-" + match[2];
    const hint = normalize([meta && meta.placeholder, meta && meta.label, meta && meta.name].join(" "));
    if (hint.includes("dd mm") || hint.includes("dd/mm") || hint.includes("day month")) {
      return match[3] + "/" + match[2] + "/" + match[1];
    }
    if (hint.includes("mm dd") || hint.includes("mm/dd") || hint.includes("month day")) {
      return match[2] + "/" + match[3] + "/" + match[1];
    }
    return match[0];
  }

  function valueForField(values, key, meta) {
    if (!key) return "";
    if (key === "birthday") return formatDateValue(values.birthday, meta);
    if (key === "birthdayDay") return values.birthdayDayPadded || values.birthdayDay;
    if (key === "birthdayMonth") return values.birthdayMonthPadded || values.birthdayMonth;
    return values[key] || "";
  }

  const api = {
    classifyField,
    buildValues,
    profileHasDetails,
    matchSelectOption,
    valueForField,
    formatDateValue,
    shouldSkip,
    normalize,
  };

  root.FormGhostEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
