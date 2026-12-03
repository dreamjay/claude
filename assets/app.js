"use strict";

const byId = id => document.getElementById(id);

let currentLang = "pt";
const T = () => window.I18N[currentLang] || window.I18N.pt;

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

async function copyText(text, fallbackInput) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (fallbackInput) {
      fallbackInput.focus();
      fallbackInput.select();
      try {
        return document.execCommand("copy");
      } catch {
        return false;
      }
    }
    return false;
  }
}

/* ============================================================
   1. CONVERSOR SOCKS5 -> v2rayNG (100% LOCAL NO NAVEGADOR)
   ============================================================ */
function fromFields(line, name) {
  const t = T();
  const match = /^(\[[^\]]+\]|[^:\s]+):(\d+):([^:]+):(.+)$/u.exec(line);
  if (!match) throw new Error(t.errFormat);
  const [, address, portText, username, password] = match;
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(t.errPort);
  if (/[/@?#%\\\s\x00-\x1f\x7f]/u.test(address)) throw new Error(t.errAddr);
  let host;
  try {
    host = new URL("http://" + address).hostname;
    if (
      !host ||
      (!host.startsWith("[") &&
        !host
          .replace(/\.$/, "")
          .split(".")
          .every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))
    ) {
      throw new Error();
    }
  } catch {
    throw new Error(t.errHost);
  }
  const utf8 = new TextEncoder();
  if ([username, password].some(field => utf8.encode(field).length > 255)) {
    throw new Error(t.errCredLen);
  }
  const auth = btoa(String.fromCharCode(...utf8.encode(username + ":" + password))).replaceAll("/", "%2F");
  const endpoint = host + ":" + port;
  return {
    name,
    endpoint,
    uri: "socks://" + auth + "@" + endpoint + "#" + encodeURIComponent(name),
  };
}

function fromSocksLink(link, defaultName) {
  const t = T();
  let url;
  try {
    url = new URL(link);
  } catch {
    throw new Error(t.errSocksFmt);
  }
  if (url.search || (url.pathname && url.pathname !== "/")) throw new Error(t.errSocksPath);
  if (!url.hostname || !url.port || !url.username) throw new Error(t.errSocksMissing);
  let credentials, name;
  try {
    const userInfo = decodeURIComponent(url.username);
    if (url.password) {
      if (userInfo.includes(":")) throw new Error();
      credentials = userInfo + ":" + decodeURIComponent(url.password);
    } else {
      const bytes = Uint8Array.from(
        atob(userInfo.replace(/-/g, "+").replace(/_/g, "/")),
        ch => ch.charCodeAt(0)
      );
      credentials = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
    name = decodeURIComponent(url.hash.slice(1)) || defaultName;
  } catch {
    throw new Error(t.errSocksDecode);
  }
  if (/[\u0000-\u001f\u007f]/u.test(credentials + name)) throw new Error(t.errCtrlChars);
  return fromFields(url.hostname + ":" + url.port + ":" + credentials, name);
}

function convertLine(line, name) {
  if (/^socks(?:5)?:\/\//i.test(line)) return fromSocksLink(line, name);
  if (/^[a-z][\w+.-]*:\/\//i.test(line)) throw new Error(T().errOnlySocks);
  return fromFields(line, name);
}

async function readQRFromFile(file) {
  const t = T();
  const image = new Image();
  const source = URL.createObjectURL(file);
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error(t.errImgOpen));
      image.src = source;
    });
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    for (const limit of [1280, 2560]) {
      const scale = Math.min(1, limit / longest);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(pixels.data, canvas.width, canvas.height);
      if (code) return code.data;
      if (scale === 1) break;
    }
    throw new Error(t.errQrNotFound);
  } finally {
    URL.revokeObjectURL(source);
  }
}

function makeQRCanvas(uri) {
  const qr = new QRCode(-1, 0);
  qr.addData(uri);
  qr.make();
  const quiet = 4, pixel = 12, count = qr.getModuleCount();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = (count + quiet * 2) * pixel;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "v2rayNG QR Code");
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) {
        ctx.fillRect((col + quiet) * pixel, (row + quiet) * pixel, pixel, pixel);
      }
    }
  }
  return canvas;
}

function downloadBtn(label, href, filename) {
  const link = el("a", label, "btn");
  link.href = href;
  link.download = filename;
  return link;
}

function renderResultCard(profile) {
  const t = T();
  const card = el("article", "", "converter-card");
  const info = el("div");
  const figure = el("figure");

  const field = el("textarea");
  field.readOnly = true;
  field.rows = 3;
  field.spellcheck = false;
  field.value = profile.uri;
  field.setAttribute("aria-label", profile.name);

  const actions = el("div", "", "actions");
  const feedback = el("div", "", "status-msg");
  feedback.setAttribute("role", "status");

  const copyBtn = el("button", t.btnCopyLink, "btn btn-primary");
  copyBtn.type = "button";
  copyBtn.onclick = async () => {
    const ok = await copyText(profile.uri, field);
    feedback.textContent = ok ? T().copyLinkOk : T().copyLinkFallback;
  };

  actions.append(
    copyBtn,
    downloadBtn(t.btnSaveTxt, "data:text/plain;charset=utf-8," + encodeURIComponent(profile.uri), profile.name + ".txt")
  );

  info.append(el("h4", profile.name), el("p", profile.endpoint, "endpoint"), field, actions, feedback);

  const canvas = makeQRCanvas(profile.uri);
  figure.append(canvas, downloadBtn(t.btnSaveQr, canvas.toDataURL("image/png"), profile.name + ".png"));

  card.append(info, figure);
  return card;
}

let refreshConverterIfOpen = () => {};

function initConverter() {
  const source = byId("proxySource");
  const resultsWrap = byId("converterResults");
  const cardsEl = byId("converterCards");
  const reportEl = byId("converterReport");
  const errorsEl = byId("converterErrors");
  const imageReportEl = byId("imageReport");
  const imageErrorsEl = byId("imageErrors");
  const picker = byId("qrImages");
  const pickBtn = byId("pickQrImages");
  let importVersion = 0;

  function resetResults() {
    cardsEl.replaceChildren();
    errorsEl.replaceChildren();
    resultsWrap.hidden = true;
    reportEl.textContent = "";
  }

  function generateResults() {
    const t = T();
    resetResults();
    const lines = source.value.split(/\r?\n/);
    let total = 0, success = 0;
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      total++;
      try {
        const profile = convertLine(line.trimStart(), total === 1 ? "SOCKS5" : "SOCKS5-" + total);
        cardsEl.append(renderResultCard(profile));
        success++;
      } catch (error) {
        errorsEl.append(el("li", t.linePrefix(i + 1) + error.message));
      }
    });
    reportEl.textContent = total ? t.reportGenerated(success, total) : t.reportEmpty;
    resultsWrap.hidden = success === 0;
  }

  refreshConverterIfOpen = () => {
    if (!resultsWrap.hidden && source.value.trim()) {
      generateResults();
    }
  };

  async function importImages(files) {
    if (!files.length) return;
    const version = ++importVersion;
    pickBtn.disabled = true;
    imageErrorsEl.replaceChildren();
    const imported = [];
    try {
      for (const [i, file] of files.entries()) {
        if (version !== importVersion) return;
        imageReportEl.textContent = T().imgReading(i + 1, files.length);
        try {
          const payload = (await readQRFromFile(file)).trimStart();
          if (version !== importVersion) return;
          if (/[\r\n]/.test(payload.trimEnd())) throw new Error(T().errSingleQr);
          const row = payload.replace(/[\r\n]+$/, "");
          convertLine(row, "SOCKS5");
          imported.push(row);
        } catch (error) {
          if (version !== importVersion) return;
          imageErrorsEl.append(el("li", (file.name || "Image") + ": " + error.message));
        }
      }
      if (imported.length) {
        const sep = source.value && !source.value.endsWith("\n") ? "\n" : "";
        source.value += sep + imported.join("\n");
        generateResults();
      }
      imageReportEl.textContent = T().imgDone(imported.length, files.length);
    } finally {
      if (version === importVersion) pickBtn.disabled = false;
    }
  }

  byId("btnGenerate").onclick = generateResults;
  pickBtn.onclick = () => picker.click();
  picker.onchange = () => {
    const files = Array.from(picker.files);
    picker.value = "";
    importImages(files);
  };
  source.addEventListener("input", resetResults);
  byId("btnClearProxy").onclick = () => {
    importVersion++;
    pickBtn.disabled = false;
    imageReportEl.textContent = "";
    imageErrorsEl.replaceChildren();
    source.value = "";
    resetResults();
    source.focus();
  };

  document.addEventListener("paste", event => {
    const data = event.clipboardData;
    if (!data) return;
    const images = Array.from(data.items || [])
      .filter(item => item.kind === "file" && item.type.startsWith("image/"))
      .map(item => item.getAsFile())
      .filter(Boolean);
    if (!images.length) {
      images.push(...Array.from(data.files || []).filter(f => f.type.startsWith("image/")));
    }
    if (!images.length) return;
    event.preventDefault();
    if (!pickBtn.disabled) importImages(images);
  });
}

/* ============================================================
   2. GALERIA INTERATIVA DOS 21 PRINTS + LIGHTBOX MULTILÍNGUE
   ============================================================ */
let currentLightboxIdx = 0;
let renderGallery = () => {};
let renderLightbox = () => {};

function initGallery() {
  const containers = {
    C: byId("phaseC"),
    D: byId("phaseD"),
  };

  const lb = byId("lightbox");
  const lbImg = byId("lbImg");
  const lbCounter = byId("lbCounter");
  const lbCaption = byId("lbCaption");

  renderLightbox = () => {
    const t = T();
    const s = t.steps[currentLightboxIdx];
    const imgId = s.img || s.n;
    lbImg.src = "assets/images/" + currentLang + "/" + imgId + ".webp";
    lbImg.alt = t.stepBadge(s.n) + ": " + s.title;
    lbCounter.textContent = t.lbCounter(s.n, t.steps.length, s.title);
    lbCaption.textContent = s.desc;
  };

  function openLightbox(idx) {
    currentLightboxIdx = idx;
    renderLightbox();
    lb.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeLightbox() {
    lb.hidden = true;
    document.body.style.overflow = "";
  }

  renderGallery = () => {
    const t = T();
    Object.values(containers).forEach(c => { if (c) c.replaceChildren(); });
    t.steps.forEach((step, idx) => {
      const target = containers[step.phase];
      if (!target) return;
      const imgId = step.img || step.n;
      const card = el("div", "", "shot-card");
      const thumb = el("div", "", "shot-thumb");
      const img = document.createElement("img");
      img.src = "assets/images/" + currentLang + "/" + imgId + ".webp";
      img.alt = t.stepBadge(step.n) + ": " + step.title;
      img.loading = "lazy";
      img.decoding = "async";
      img.width = 599;
      img.height = 1064;

      thumb.append(img, el("span", t.stepBadge(step.n), "shot-num"), el("span", t.zoomHint, "shot-zoom-hint"));
      thumb.onclick = () => openLightbox(idx);

      const cap = el("div", "", "shot-caption");
      const strong = el("strong", step.n + ". " + step.title + " — ");
      cap.append(strong, document.createTextNode(step.desc));

      card.append(thumb, cap);
      target.append(card);
    });
    if (!lb.hidden) renderLightbox();
  };

  byId("lbClose").onclick = closeLightbox;
  byId("lbPrev").onclick = () => {
    const len = T().steps.length;
    currentLightboxIdx = (currentLightboxIdx - 1 + len) % len;
    renderLightbox();
  };
  byId("lbNext").onclick = () => {
    const len = T().steps.length;
    currentLightboxIdx = (currentLightboxIdx + 1) % len;
    renderLightbox();
  };
  lb.addEventListener("click", e => {
    if (e.target === lb) closeLightbox();
  });
  document.addEventListener("keydown", e => {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") byId("lbPrev").click();
    if (e.key === "ArrowRight") byId("lbNext").click();
  });
}

/* ============================================================
   3. GERADOR 2FA (TOTP) INTEGRADO — COMPATÍVEL COM 2fa.run
   ============================================================ */
function parseSecretInput(raw) {
  let text = raw.trim();
  if (!text) return "";
  if (/^otpauth:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      const sec = u.searchParams.get("secret");
      if (sec) text = sec;
    } catch {}
  }
  return text.toUpperCase().replace(/[^A-Z2-7]/g, "");
}

function base32ToBytes(base32) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const out = [];
  for (const ch of base32) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function generateTOTP(base32Secret, period = 30, digits = 6) {
  const keyBytes = base32ToBytes(base32Secret);
  if (!keyBytes.length) throw new Error("Invalid Base32");
  const counter = Math.floor(Date.now() / 1000 / period);
  const counterBytes = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, counterBytes));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % Math.pow(10, digits)).padStart(digits, "0");
}

let refreshTotpTick = () => {};

function initTwoFA() {
  const input = byId("totpSecret");
  const codeEl = byId("totpCode");
  const remainEl = byId("totpRemaining");
  const barEl = byId("totpBar");
  const statusEl = byId("totpStatus");
  const copyBtn = byId("btnCopyTotp");
  let lastCode = "";

  async function tick() {
    const t = T();
    const nowSec = Math.floor(Date.now() / 1000);
    const remain = 30 - (nowSec % 30);
    remainEl.textContent = t.totpExpires(remain);
    barEl.style.width = ((remain / 30) * 100).toFixed(1) + "%";

    const clean = parseSecretInput(input.value);
    if (!clean) {
      lastCode = "";
      codeEl.textContent = "------";
      copyBtn.disabled = true;
      return;
    }
    try {
      const code = await generateTOTP(clean);
      lastCode = code;
      codeEl.textContent = code.slice(0, 3) + " " + code.slice(3);
      copyBtn.disabled = false;
    } catch {
      lastCode = "";
      codeEl.textContent = t.totpInvalid;
      copyBtn.disabled = true;
    }
  }

  refreshTotpTick = tick;

  input.addEventListener("input", () => {
    statusEl.textContent = "";
    tick();
  });

  copyBtn.onclick = async () => {
    if (!lastCode) return;
    const ok = await copyText(lastCode);
    statusEl.textContent = ok ? T().totpCopied(lastCode) : T().totpCopyFallback(lastCode);
  };

  byId("btnClearTotp").onclick = () => {
    input.value = "";
    statusEl.textContent = "";
    tick();
    input.focus();
  };

  tick();
  setInterval(tick, 1000);
}

/* ============================================================
   4. ORGANIZADOR DE DADOS PARA ENVIO (ETAPA 4)
   ============================================================ */
function initSubmissionHelper() {
  const email = byId("subEmail");
  const pass = byId("subPass");
  const key = byId("subKey");
  const status = byId("subStatus");

  byId("btnCopySub").onclick = async () => {
    const t = T();
    const e = email.value.trim();
    const p = pass.value.trim();
    const k = key.value.trim();
    if (!e && !p && !k) {
      status.textContent = t.subEmpty;
      return;
    }
    const [l1, l2, l3] = t.subLabels;
    const summary = [
      l1 + ": " + (e || "-"),
      l2 + ": " + (p || "-"),
      l3 + ": " + (k || "-"),
    ].join("\n");
    const ok = await copyText(summary);
    status.textContent = ok ? t.subCopied : t.subCopyFail;
  };

  byId("btnClearSub").onclick = () => {
    email.value = "";
    pass.value = "";
    key.value = "";
    status.textContent = "";
  };
}

/* ============================================================
   5. LANGUAGE SWITCHER ENGINE (PT / ZH / EN)
   ============================================================ */
function applyLanguage(lang) {
  if (!window.I18N[lang]) lang = "pt";
  currentLang = lang;
  try {
    localStorage.setItem("tutorial_lang", lang);
  } catch {}

  const t = T();
  document.documentElement.lang = t.htmlLang;
  document.title = t.pageTitle;
  const badge = byId("brandBadge");
  if (badge) badge.textContent = t.badge;

  document.querySelectorAll(".lang-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.lang === lang);
    btn.setAttribute("aria-pressed", btn.dataset.lang === lang ? "true" : "false");
  });

  document.querySelectorAll("[data-i18n]").forEach(node => {
    const key = node.dataset.i18n;
    if (key in t) node.textContent = t[key];
  });

  document.querySelectorAll("[data-i18n-html]").forEach(node => {
    const key = node.dataset.i18nHtml;
    if (key in t) node.innerHTML = t[key];
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach(node => {
    const key = node.dataset.i18nPlaceholder;
    if (key in t) node.setAttribute("placeholder", t[key]);
  });

  renderGallery();
  refreshTotpTick();
  refreshConverterIfOpen();
}

function detectInitialLang() {
  const params = new URLSearchParams(window.location.search);
  const q = (params.get("lang") || "").toLowerCase();
  if (q === "pt" || q === "zh" || q === "en") return q;
  try {
    const saved = localStorage.getItem("tutorial_lang");
    if (saved && window.I18N[saved]) return saved;
  } catch {}
  return "pt";
}

document.addEventListener("DOMContentLoaded", () => {
  initConverter();
  initGallery();
  initTwoFA();
  initSubmissionHelper();

  document.querySelectorAll(".lang-btn").forEach(btn => {
    btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
  });

  applyLanguage(detectInitialLang());
});
