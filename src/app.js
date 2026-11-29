// ChalkSync tutor app: board photo -> short notes + 3-question quiz.
// All AI calls go through Firebase AI Logic hybrid inference (PREFER_ON_DEVICE).
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";

const env = import.meta.env;
const $ = (id) => document.getElementById(id);

const GENERATE_TIMEOUT_MS = 60_000;
const MAX_IMAGE_SIDE = 2000; // larger photos are scaled down before sending (keeps text legible, cuts upload size)
const CLOUD_MODEL = env.VITE_CLOUD_MODEL || "gemini-3.5-flash-lite";

// Same on-device options as the go/no-go harness (tests a, b, c passed with these).
const ON_DEVICE_CREATE_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};

// ---------- Log ----------
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  $("log").textContent += line + "\n";
  console.log(line);
}
$("dUa").textContent = navigator.userAgent;
$("dCloud").textContent = CLOUD_MODEL;
log(`userAgent: ${navigator.userAgent}`);
log(`build: ${env.DEV ? "dev (npm run dev)" : "production"}`);

// ---------- App Check config check (fail fast, same rules as the harness) ----------
const appCheckMode = (env.VITE_APPCHECK_MODE ?? "").trim();
const siteKey = (env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ?? "").trim();
function isPlaceholderKey(k) {
  return !k || /placeholder|your-|example|changeme|xxx/i.test(k) || k.length < 20;
}
function appCheckConfigError() {
  if (!env.DEV) {
    if (appCheckMode !== "recaptcha") return `VITE_APPCHECK_MODE is "${appCheckMode || "(unset)"}". Hosted builds require "recaptcha".`;
    if (isPlaceholderKey(siteKey)) return "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is missing or a placeholder. Set it in .env.production.local and rebuild.";
    return null;
  }
  if (!["debug", "recaptcha", "off"].includes(appCheckMode)) return `VITE_APPCHECK_MODE is "${appCheckMode || "(unset)"}". In npm run dev use "debug", "recaptcha" or "off".`;
  if (appCheckMode === "recaptcha" && isPlaceholderKey(siteKey)) return 'VITE_APPCHECK_MODE is "recaptcha" but the site key is missing.';
  return null;
}

let model = null;
const configError = appCheckConfigError();
if (configError) {
  const msg = `Setup problem: the AI service was not started.\n${configError}`;
  $("configError").textContent = msg;
  $("configError").hidden = false;
  log(`CONFIGURATION ERROR: ${configError}`);
} else {
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  if (appCheckMode === "debug") self.FIREBASE_APPCHECK_DEBUG_TOKEN = true; // dev only
  if (appCheckMode === "recaptcha" || appCheckMode === "debug") {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
  } else {
    log("WARNING: App Check is off (dev only). Expect 403 errors.");
  }
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  model = getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: { createOptions: ON_DEVICE_CREATE_OPTIONS },
    inCloudParams: { model: CLOUD_MODEL },
  });
  log(`config: mode=${InferenceMode.PREFER_ON_DEVICE}, cloud model=${CLOUD_MODEL}, appCheck=${appCheckMode}`);
}

// ---------- On-device availability (read-only; never changes routing) ----------
const AVAIL_UI = {
  available: {
    dot: "dot-green",
    text: "On-device AI is ready",
    help: "Chrome's built-in AI is downloaded. Generation should run on this device, even with Wi-Fi off.",
    notice: "on-device AI is ready, so your photo should be processed on this device.",
  },
  downloadable: {
    dot: "dot-amber",
    text: "On-device AI needs a one-time download",
    help: "Tap “Prepare on-device AI” while online (needs about 22 GB free disk). Until then, ChalkSync uses the cloud.",
    notice: "on-device AI is not downloaded yet, so your photo will be sent to the cloud.",
  },
  downloading: {
    dot: "dot-amber",
    text: "On-device AI is downloading",
    help: "Keep this tab open. Until the download finishes, ChalkSync uses the cloud.",
    notice: "on-device AI is still downloading, so your photo will be sent to the cloud for now.",
  },
  unavailable: {
    dot: "dot-blue",
    text: "On-device AI isn't available here",
    help: "This device or Chrome version can't run the built-in model for photos. ChalkSync will use the cloud.",
    notice: "this device can't run on-device AI, so your photo will be sent to the cloud.",
  },
  none: {
    dot: "dot-blue",
    text: "This browser has no built-in AI",
    help: "On-device AI needs desktop Chrome with the built-in model. On this browser ChalkSync uses the cloud.",
    notice: "this browser has no built-in AI, so your photo will be sent to the cloud.",
  },
};
let availability = "unknown";

async function checkAvailability() {
  let raw;
  let key;
  try {
    if (typeof self.LanguageModel === "undefined") {
      raw = "LanguageModel undefined";
      key = "none";
    } else {
      const a = await self.LanguageModel.availability(ON_DEVICE_CREATE_OPTIONS);
      raw = JSON.stringify(a);
      key = AVAIL_UI[a] ? a : "unavailable";
    }
  } catch (e) {
    raw = `availability() threw: ${e?.name || "Error"}: ${e?.message || e}`;
    key = "unavailable";
  }
  availability = key;
  const ui = AVAIL_UI[key];
  $("availDot").className = `dot ${ui.dot}`;
  $("availText").textContent = ui.text;
  $("availHelp").textContent = ui.help;
  $("noticeStatus").textContent = ui.notice;
  $("dAvail").textContent = raw;
  $("prepareBtn").hidden = key === "none" || key === "unavailable" || key === "available";
  log(`local availability (text(en)+image): ${raw}`);
  return key;
}
checkAvailability();
$("recheckBtn").addEventListener("click", checkAvailability);

// initializeDeviceModel() must run from a user gesture. It creates the session and downloads the model if needed.
$("prepareBtn").addEventListener("click", async () => {
  if (!model) return;
  const btn = $("prepareBtn");
  btn.disabled = true;
  $("prepareStatus").textContent = "Preparing… (first time can take several minutes)";
  log("Prepare on-device AI clicked");
  const t0 = performance.now();
  try {
    await model.initializeDeviceModel((p) => {
      const pct = Math.round(p * 100);
      $("progressWrap").hidden = false;
      $("progressBar").style.width = `${pct}%`;
      $("prepareStatus").textContent = `Downloading on-device model: ${pct}%`;
    });
    $("prepareStatus").textContent = `On-device AI prepared in ${Math.round((performance.now() - t0) / 1000)} s.`;
  } catch (e) {
    $("prepareStatus").textContent = `Couldn't prepare on-device AI: ${e?.message || e}. ChalkSync will use the cloud.`;
  }
  log($("prepareStatus").textContent);
  btn.disabled = false;
  await checkAvailability();
});

// ---------- Photo selection ----------
let photo = null; // { part, previewUrl, name }

async function prepareImage(file) {
  if (!["image/jpeg", "image/png"].includes(file.type)) {
    throw new Error(`That file is ${file.type || "an unknown type"}. Please use a JPEG or PNG photo.`);
  }
  let blob = file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
    if (scale < 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
      log(`photo scaled ${bmp.width}x${bmp.height} -> ${canvas.width}x${canvas.height}`);
    }
    bmp.close?.();
  } catch (e) {
    log(`photo resize skipped: ${e?.message || e}`);
    blob = file;
  }
  if (!blob) blob = file;
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
  return { type: "inlineData", inlineData: { data, mimeType: blob.type || file.type } };
}

async function onFile(input) {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const part = await prepareImage(file);
    if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    photo = { part, previewUrl: URL.createObjectURL(file), name: file.name };
    $("preview").src = photo.previewUrl;
    $("fileMeta").textContent = `${file.name} · ${Math.round(file.size / 1024)} KB`;
    $("previewWrap").hidden = false;
    $("genStatus").textContent = "";
    log(`photo selected: ${file.name}, ${file.type}, ${file.size} bytes`);
  } catch (e) {
    photo = null;
    $("previewWrap").hidden = true;
    $("genStatus").textContent = e.message;
  }
  updateGenerateButton();
}
$("fileInput").addEventListener("change", (e) => onFile(e.target));
$("cameraInput").addEventListener("change", (e) => onFile(e.target));

let busy = false;
function updateGenerateButton() {
  $("generateBtn").disabled = !model || !photo || busy;
}

// ---------- Prompt + parsing ----------
const PROMPT = `You help a tutor at a small coaching centre turn a photo of a classroom board (or a notebook page) into revision material.
First decide whether the image shows a board (whiteboard, blackboard) or handwritten/printed study notes.
Reply with ONLY one JSON object. No other text, no code fences.

If it is NOT a board or study notes, reply:
{"is_board": false, "message": "<one friendly sentence saying what the image seems to show and asking for a photo of the board>"}

If it IS a board or study notes, use ONLY what is written on it and reply:
{"is_board": true,
 "title": "<topic in at most 8 words>",
 "notes": ["<4 to 6 short bullet points>"],
 "quiz": [{"question": "<question>", "options": ["<A>", "<B>", "<C>", "<D>"], "answer": "<the correct option, copied exactly>"}],
 "unreadable": "<which part of the board was unreadable, or an empty string>"}

The quiz must have exactly 3 multiple-choice questions with 4 options each, all answerable from the board. Do not guess unreadable parts.`;

function tryJson(s) {
  try { return JSON.parse(s); } catch { /* fall through */ }
  const cleaned = s
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, "$1");
  try { return JSON.parse(cleaned); } catch { return null; }
}

function parsePack(text) {
  if (!text) return null;
  let s = text.trim().replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```\s*$/, "");
  let obj = tryJson(s);
  if (!obj) {
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    if (a !== -1 && b > a) obj = tryJson(s.slice(a, b + 1));
  }
  if (!obj || typeof obj !== "object") return null;

  const isBoard = !(obj.is_board === false || String(obj.is_board).toLowerCase() === "false");
  if (!isBoard) return { notBoard: true, message: String(obj.message || "This doesn't look like a board or notes photo.") };

  let notes = obj.notes ?? obj.Notes ?? [];
  if (typeof notes === "string") notes = notes.split(/\n+/);
  notes = (Array.isArray(notes) ? notes : []).map((n) => String(typeof n === "object" ? n.text ?? JSON.stringify(n) : n).replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);

  let quiz = obj.quiz ?? obj.Quiz ?? [];
  if (!Array.isArray(quiz)) quiz = [];
  quiz = quiz
    .map((q) => {
      if (!q || typeof q !== "object") return null;
      const question = String(q.question ?? q.q ?? "").trim();
      const options = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [];
      const rawAnswer = q.answer ?? q.correct ?? q.answer_index ?? "";
      return question ? { question, options, answerIndex: findAnswer(options, rawAnswer), answerText: String(rawAnswer).trim() } : null;
    })
    .filter(Boolean)
    .slice(0, 3);

  if (!notes.length && !quiz.length) return null;
  return { notBoard: false, title: String(obj.title || "").trim(), notes, quiz, unreadable: String(obj.unreadable || "").trim() };
}

function findAnswer(options, answer) {
  if (!options.length) return -1;
  if (typeof answer === "number") return answer >= 0 && answer < options.length ? answer : -1;
  const a = String(answer).trim();
  if (/^[A-Da-d][).:]?$/.test(a)) return "abcd".indexOf(a[0].toLowerCase());
  const norm = (x) => x.toLowerCase().replace(/^[a-d][).:]\s*/, "").replace(/\s+/g, " ").trim();
  const na = norm(a);
  let i = options.findIndex((o) => norm(o) === na);
  if (i === -1 && na) i = options.findIndex((o) => norm(o).includes(na) || na.includes(norm(o)));
  return i;
}

// ---------- Rendering ----------
const LETTERS = ["A", "B", "C", "D", "E", "F"];

function resetResult() {
  for (const id of ["errorBox", "notBoardBox", "packBox", "rawBox", "badge", "unreadable"]) $(id).hidden = true;
  $("notesList").innerHTML = "";
  $("quizList").innerHTML = "";
  $("resultMeta").textContent = "";
  $("copyStatus").textContent = "";
}

function showBadge(source) {
  const b = $("badge");
  if (source === "on_device") { b.textContent = "Ran on this device"; b.className = "badge badge-device"; }
  else if (source === "in_cloud") { b.textContent = "Ran in the cloud"; b.className = "badge badge-cloud"; }
  else { b.textContent = `Source: ${source ?? "unknown"}`; b.className = "badge badge-unknown"; }
  b.hidden = false;
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

let currentPack = null;
function renderPack(pack) {
  currentPack = pack;
  $("packTitle").textContent = pack.title ? `Notes: ${pack.title}` : "Notes";
  pack.notes.forEach((n) => $("notesList").appendChild(el("li", n)));
  if (pack.unreadable) {
    $("unreadable").textContent = `Couldn't read: ${pack.unreadable}`;
    $("unreadable").hidden = false;
  }
  pack.quiz.forEach((q) => {
    const li = el("li");
    li.appendChild(el("div", q.question, "q"));
    const opts = el("ul", null, "options");
    const optEls = q.options.map((o, i) => {
      const oe = el("li", `${LETTERS[i]}. ${o}`);
      opts.appendChild(oe);
      return oe;
    });
    if (q.options.length) li.appendChild(opts);
    const btn = el("button", "Show answer", "btn btn-secondary reveal");
    btn.type = "button";
    const ans = el("p", null, "answer small");
    ans.hidden = true;
    ans.textContent = q.answerIndex >= 0 ? `Answer: ${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}` : `Answer: ${q.answerText || "not given"}`;
    btn.addEventListener("click", () => {
      const show = ans.hidden;
      ans.hidden = !show;
      if (q.answerIndex >= 0) optEls[q.answerIndex].classList.toggle("correct", show);
      btn.textContent = show ? "Hide answer" : "Show answer";
    });
    li.appendChild(btn);
    li.appendChild(ans);
    $("quizList").appendChild(li);
  });
  if (!pack.quiz.length) $("quizList").appendChild(el("li", "The model didn't return quiz questions for this board.", "muted"));
  $("packBox").hidden = false;
}

function packToText(p) {
  const lines = [p.title ? `${p.title}` : "Revision notes", ""];
  p.notes.forEach((n) => lines.push(`• ${n}`));
  lines.push("", "Quiz");
  p.quiz.forEach((q, i) => {
    lines.push(`${i + 1}. ${q.question}`);
    q.options.forEach((o, j) => lines.push(`   ${LETTERS[j]}. ${o}`));
  });
  lines.push("", "Answers");
  p.quiz.forEach((q, i) => lines.push(`${i + 1}. ${q.answerIndex >= 0 ? `${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}` : q.answerText}`));
  return lines.join("\n");
}
$("copyBtn").addEventListener("click", async () => {
  if (!currentPack) return;
  try {
    await navigator.clipboard.writeText(packToText(currentPack));
    $("copyStatus").textContent = "Copied. Paste it into your class group.";
  } catch {
    $("copyStatus").textContent = "Couldn't copy on this browser.";
  }
});

// ---------- Generate ----------
function withTimeout(promise, ms, controller) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const err = new Error(`No answer after ${ms / 1000} seconds.`);
      err.name = "TimeoutError";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function friendlyError(e) {
  const msg = `${e?.name || "Error"}: ${e?.message || e}`;
  if (e?.name === "TimeoutError")
    return "This took longer than 60 seconds, so ChalkSync stopped waiting. Check your connection (or prepare on-device AI) and try again.";
  if (!navigator.onLine && availability !== "available")
    return "You're offline and on-device AI isn't ready on this device. Connect to the internet, or prepare on-device AI first.";
  if (/403|app.?check|permission/i.test(msg)) return "The AI service rejected this request (security check). Reload the page and try again.";
  if (/429|quota|resource.?exhausted/i.test(msg)) return "The cloud AI is busy right now. Wait a minute and try again.";
  return "Something went wrong while making the notes. Please try again.";
}

let runId = 0;
$("generateBtn").addEventListener("click", async () => {
  if (!model || !photo || busy) return;
  const myRun = ++runId;
  busy = true;
  updateGenerateButton();
  resetResult();
  $("resultCard").hidden = false;
  $("dSource").textContent = "-";
  $("dElapsed").textContent = "-";
  $("genStatus").textContent = "Reading the board…";
  await checkAvailability(); // read-only, for the log
  log(`Generate: photo=${photo.name}, navigator.onLine=${navigator.onLine} (context only; badge uses inferenceSource)`);

  const controller = new AbortController();
  const t0 = performance.now();
  try {
    const result = await withTimeout(
      model.generateContent([PROMPT, photo.part], { signal: controller.signal, timeout: GENERATE_TIMEOUT_MS }),
      GENERATE_TIMEOUT_MS,
      controller
    );
    if (myRun !== runId) return;
    const ms = Math.round(performance.now() - t0);
    const source = result.response.inferenceSource;
    const text = result.response.text();
    $("dSource").textContent = source === undefined ? "undefined" : String(source);
    $("dElapsed").textContent = `${ms} ms`;
    log(`result.response.inferenceSource (raw): ${JSON.stringify(source)}`);
    log(`elapsed: ${ms} ms, output chars: ${text.length}`);
    log(`raw output:\n${text}`);
    showBadge(source);
    $("resultMeta").textContent = `${(ms / 1000).toFixed(1)} s · ${photo.name}`;

    const pack = parsePack(text);
    if (pack?.notBoard) {
      $("notBoardBox").textContent = `${pack.message}\n\nTry a photo of the board or a notebook page.`;
      $("notBoardBox").hidden = false;
    } else if (pack) {
      renderPack(pack);
    } else {
      $("rawText").textContent = text || "(empty answer)";
      $("rawBox").hidden = false;
      log("parse: could not read JSON, showing raw text");
    }
    $("genStatus").textContent = "";
  } catch (e) {
    if (myRun !== runId) return;
    const ms = Math.round(performance.now() - t0);
    $("dElapsed").textContent = `${ms} ms`;
    $("errorBox").textContent = `${friendlyError(e)}\n\nDetails: ${e?.name || "Error"}: ${e?.message || e}`;
    $("errorBox").hidden = false;
    $("genStatus").textContent = "";
    log(`ERROR after ${ms} ms: ${e?.name || "Error"}: ${e?.message || e}`);
    console.error(e);
  } finally {
    if (myRun === runId) {
      busy = false;
      updateGenerateButton();
      $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
});

updateGenerateButton();
