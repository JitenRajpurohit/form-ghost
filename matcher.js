(function (root) {
  const DIM = 256;
  let ready = null;
  let vocab = null;
  let tokenToId = null;
  let table = null;
  let scales = null;

  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stripAccents(text) {
    return text.normalize("NFD").replace(/\p{M}+/gu, "");
  }

  function bertNormalize(text) {
    let out = "";
    for (const ch of String(text || "")) {
      const code = ch.codePointAt(0);
      if (code === 0 || code === 0xfffd) continue;
      if (/\s/u.test(ch)) {
        out += " ";
        continue;
      }
      if (code < 32 || (code >= 127 && code < 160)) continue;
      out += ch;
    }
    out = stripAccents(out.toLowerCase());
    return out;
  }

  function isPunct(ch) {
    const code = ch.codePointAt(0);
    if ((code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126)) {
      return true;
    }
    return /\p{P}/u.test(ch);
  }

  function pretokenize(text) {
    const words = [];
    let current = "";
    for (const ch of text) {
      if (/\s/u.test(ch)) {
        if (current) words.push(current);
        current = "";
      } else if (isPunct(ch)) {
        if (current) words.push(current);
        words.push(ch);
        current = "";
      } else {
        current += ch;
      }
    }
    if (current) words.push(current);
    return words;
  }

  function wordpiece(word) {
    if (tokenToId.has(word)) return [tokenToId.get(word)];
    const ids = [];
    let start = 0;
    while (start < word.length) {
      let end = word.length;
      let found = -1;
      while (start < end) {
        let piece = word.slice(start, end);
        if (start > 0) piece = "##" + piece;
        if (tokenToId.has(piece)) {
          found = tokenToId.get(piece);
          break;
        }
        end -= 1;
      }
      if (found < 0) return [tokenToId.get("[UNK]")];
      ids.push(found);
      start = end;
    }
    return ids;
  }

  function tokenize(text) {
    const ids = [];
    for (const word of pretokenize(bertNormalize(text))) {
      ids.push(...wordpiece(word));
    }
    return ids.length ? ids : [tokenToId.get("[UNK]")];
  }

  function embed(text) {
    const ids = tokenize(text);
    const vector = new Float32Array(DIM);
    for (const id of ids) {
      const scale = scales[id] / 127;
      const offset = id * DIM;
      for (let i = 0; i < DIM; i += 1) vector[i] += table[offset + i] * scale;
    }
    let norm = 0;
    for (let i = 0; i < DIM; i += 1) {
      vector[i] /= ids.length;
      norm += vector[i] * vector[i];
    }
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < DIM; i += 1) vector[i] /= norm;
    return vector;
  }

  function cosine(a, b) {
    let sum = 0;
    for (let i = 0; i < DIM; i += 1) sum += a[i] * b[i];
    return sum;
  }

  async function loadFrom(read) {
    const vocabJson = JSON.parse(await read("model/vocab.json", "text"));
    const tableBuffer = await read("model/embeddings.i8", "buffer");
    const scaleBuffer = await read("model/scales.f32", "buffer");
    vocab = vocabJson;
    tokenToId = new Map(vocab.map((token, id) => [token, id]));
    table = new Int8Array(tableBuffer);
    scales = new Float32Array(scaleBuffer);
    if (table.length !== vocab.length * DIM) {
      throw new Error("The local matcher files are incomplete.");
    }
  }

  function ensureLoaded(read) {
    if (!ready) ready = loadFrom(read);
    return ready;
  }

  function lexicalScore(fieldText, question) {
    const field = normalizeText(fieldText);
    const saved = normalizeText(question);
    if (!field || !saved) return 0;
    if (field === saved) return 1;
    if (saved.length >= 4 && field.includes(saved)) return 0.96;
    if (field.length >= 4 && saved.includes(field)) return 0.9;
    const fieldWords = new Set(field.split(" "));
    const savedWords = saved.split(" ").filter((word) => word.length > 2);
    if (!savedWords.length) return 0;
    const hit = savedWords.filter((word) => fieldWords.has(word)).length;
    return hit / savedWords.length >= 0.8 ? 0.84 : 0;
  }

  function bestAnswer(fieldText, savedQuestions) {
    let best = null;
    let second = 0;
    const fieldVector = embed(fieldText);
    for (const item of savedQuestions) {
      const question = String(item.question || "").trim();
      const answer = String(item.answer || "").trim();
      if (!question || !answer) continue;
      const lexical = lexicalScore(fieldText, question);
      const semantic = cosine(fieldVector, embed(question));
      const score = Math.max(lexical, semantic);
      if (!best || score > best.score) {
        second = best ? best.score : second;
        best = { answer, question, score, semantic, lexical };
      } else if (score > second) {
        second = score;
      }
    }
    if (!best) return null;
    const strongLexical = best.lexical >= 0.84;
    const strongSemantic = best.semantic >= 0.62 && best.semantic - second >= 0.05;
    if (!strongLexical && !strongSemantic) return null;
    return best;
  }

  function matchFields(fields, savedQuestions) {
    return fields.map((field) => {
      const match = bestAnswer(field.text, savedQuestions);
      return match ? { index: field.index, answer: match.answer, score: match.score } : null;
    }).filter(Boolean);
  }

  const api = { ensureLoaded, matchFields, bestAnswer, embed, tokenize, normalizeText };
  root.FormGhostMatcher = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
