(function (root) {
  const CHUNK = 7000;
  const LIMIT = 90000;
  const META = "fc_meta";
  const PREFIX = "fc_chunk_";

  function splitPayload(payload) {
    const text = String(payload || "");
    const chunks = [];
    for (let i = 0; i < text.length; i += CHUNK) chunks.push(text.slice(i, i + CHUNK));
    return chunks;
  }

  function joinPayload(chunks) {
    return (chunks || []).join("");
  }

  function chunkKeys(count) {
    return Array.from({ length: count }, (_, index) => PREFIX + index);
  }

  const api = { CHUNK, LIMIT, META, PREFIX, splitPayload, joinPayload, chunkKeys };

  root.FormGhostSync = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
