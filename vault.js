(function (root) {
  const ITERATIONS = 310000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function bytesToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function deriveKey(passphrase, salt) {
    const material = await crypto.subtle.importKey(
      "raw",
      encoder.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function exportKey(key) {
    const raw = await crypto.subtle.exportKey("raw", key);
    return bytesToBase64(new Uint8Array(raw));
  }

  async function importKey(rawBase64) {
    return crypto.subtle.importKey(
      "raw",
      base64ToBytes(rawBase64),
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptVault(passphrase, data) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(JSON.stringify(data))
    );
    return {
      record: {
        v: 1,
        kdf: "PBKDF2-SHA256",
        iterations: ITERATIONS,
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
      },
      key,
    };
  }

  async function decryptWithKey(key, record) {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(record.iv) },
      key,
      base64ToBytes(record.ciphertext)
    );
    return JSON.parse(decoder.decode(plain));
  }

  async function decryptVault(passphrase, record) {
    const key = await deriveKey(passphrase, base64ToBytes(record.salt));
    const data = await decryptWithKey(key, record);
    return { data, key };
  }

  async function reseal(key, record, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(JSON.stringify(data))
    );
    return {
      ...record,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    };
  }

  function emptyVault(seedProfile) {
    const id = "profile-default";
    return {
      version: 2,
      activeProfileId: id,
      profiles: [
        {
          id,
          name: "Personal",
          urlPattern: "",
          details: seedProfile || {},
          questions: [],
        },
      ],
      recordings: [],
      settings: {
        overwrite: false,
        smartMatch: true,
        delayMs: 0,
        replayClicks: false,
      },
    };
  }

  const api = {
    encryptVault,
    decryptVault,
    decryptWithKey,
    reseal,
    exportKey,
    importKey,
    emptyVault,
    bytesToBase64,
    base64ToBytes,
  };

  root.FillcallVault = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
