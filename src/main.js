// ChalkSync go/no-go harness. Disposable. All AI calls go through Firebase AI Logic.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";

const env = import.meta.env;
const $ = (id) => document.getElementById(id);
$("ua").textContent = navigator.userAgent;

// ---- Log panel ----
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  $("log").textContent += line + "\n";
  console.log(line);
}
log(`userAgent: ${navigator.userAgent}`);
log(`build: ${env.DEV ? "dev (npm run dev)" : "production (hosted / npm run build)"}`);

// ---- App Check configuration check (fail fast) ----
// Production (import.meta.env.DEV === false): VITE_APPCHECK_MODE must be exactly "recaptcha"
// AND VITE_RECAPTCHA_ENTERPRISE_SITE_KEY must be a real key. Anything else (off, debug, typo,
// missing or placeholder key) stops the page: no Firebase app, no App Check, no AI.
// Dev (npm run dev): "debug" (localhost debug token), "recaptcha" (real key required) or "off" (expect 403).
const appCheckMode = (env.VITE_APPCHECK_MODE ?? "").trim();
const siteKey = (env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ?? "").trim();
const PLACEHOLDER_KEYS = ["debug-placeholder", "your-recaptcha-enterprise-site-key"];
function isPlaceholderKey(k) {
  return !k || PLACEHOLDER_KEYS.includes(k) || /placeholder|your-|example|changeme|xxx/i.test(k) || k.length < 20;
}

function appCheckConfigError() {
  if (!env.DEV) {
    if (appCheckMode !== "recaptcha")
      return `VITE_APPCHECK_MODE is "${appCheckMode || "(unset)"}". Hosted/production builds require exactly "recaptcha".`;
    if (isPlaceholderKey(siteKey))
      return `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is missing or a placeholder ("${siteKey || "(unset)"}"). Set the real reCAPTCHA Enterprise site key in .env.production.local and rebuild.`;
    return null;
  }
  if (!["debug", "recaptcha", "off"].includes(appCheckMode))
    return `VITE_APPCHECK_MODE is "${appCheckMode || "(unset)"}". In npm run dev use "debug", "recaptcha" or "off".`;
  if (appCheckMode === "recaptcha" && isPlaceholderKey(siteKey))
    return `VITE_APPCHECK_MODE is "recaptcha" but VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is missing or a placeholder.`;
  return null;
}

const configError = appCheckConfigError();
const ALL_BUTTONS = ["initBtn", "genBtn", "typedPhotoBtn", "initTextBtn", "textOnlyBtn"];

// ---- On-device options ----
// Photo model: used for photo tests (a), (b), (c). Keep this config unchanged across tests.
const ON_DEVICE_CREATE_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};
// Text-only diagnostic model: English text in, English text out. Diagnostic only.
const TEXT_ONLY_CREATE_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};
const CLOUD_MODEL = env.VITE_CLOUD_MODEL || "gemini-3.5-flash-lite";

let model = null; // photo model
let textOnlyModel = null; // text-only diagnostic model

if (configError) {
  const msg = `CONFIGURATION ERROR: Firebase AI Logic was NOT initialized.\n${configError}`;
  $("configError").textContent = msg;
  $("configError").style.display = "";
  log(msg);
  ALL_BUTTONS.forEach((id) => ($(id).disabled = true));
} else {
  // ---- Firebase config (values come from .env.local / .env.production.local, never committed) ----
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });

  if (appCheckMode === "debug") {
    // Dev only (guarded by appCheckConfigError). Prints a debug token in the console to register in Firebase.
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  if (appCheckMode === "recaptcha" || appCheckMode === "debug") {
    // In debug mode the debug provider replaces reCAPTCHA, so the key is not used and may be empty.
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } else {
    log("WARNING: App Check is off (dev only). Firebase AI Logic enforces App Check, so expect 403 errors.");
  }

  // ---- Firebase AI Logic hybrid models ----
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  model = getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: { createOptions: ON_DEVICE_CREATE_OPTIONS },
    // Cloud fallback model. Default for JS SDK 13.x is gemini-3.5-flash-lite.
    inCloudParams: { model: CLOUD_MODEL },
  });
  textOnlyModel = getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: { createOptions: TEXT_ONLY_CREATE_OPTIONS },
    inCloudParams: { model: CLOUD_MODEL },
  });
  log(`config: mode=${InferenceMode.PREFER_ON_DEVICE}, cloud model=${CLOUD_MODEL}, appCheck=${appCheckMode}`);
}

const PROMPT = `You are helping a tutor turn a classroom board into revision material.
Using ONLY what is written on the board below, write:
1. "Notes": 4 to 6 short bullet points.
2. "Quiz": exactly 3 questions, each with its answer.
If any part of the board is unreadable, say which part instead of guessing.`;

// Read-only diagnostics. Call Chrome's availability() with the SAME options as each model.
// They do NOT change routing; the SDK alone decides the path.
async function availabilityFor(options, label, elId) {
  let raw;
  try {
    if (typeof self.LanguageModel === "undefined") raw = "LanguageModel undefined (no local Prompt API in this browser)";
    else raw = JSON.stringify(await self.LanguageModel.availability(options));
  } catch (e) {
    raw = `availability() threw: ${e?.name || "Error"}: ${e?.message || e}`;
  }
  $(elId).textContent = raw;
  log(`local availability check (${label}): ${raw}`);
  return raw;
}
const checkLocalAvailability = () => availabilityFor(ON_DEVICE_CREATE_OPTIONS, "photo model: text(en)+image", "avail");
const checkTextOnlyAvailability = () => availabilityFor(TEXT_ONLY_CREATE_OPTIONS, "text-only model: text(en)", "availText");
checkLocalAvailability();
checkTextOnlyAvailability();
$("availBtn").addEventListener("click", checkLocalAvailability);
$("availTextBtn").addEventListener("click", checkTextOnlyAvailability);

// initializeDeviceModel() must be called from a user gesture (button click), per Firebase docs.
async function initModel(m, statusId, label, recheck) {
  if (!m) return;
  $(statusId).textContent = "initializing...";
  log(`Initialize clicked (${label})`);
  const t0 = performance.now();
  try {
    await m.initializeDeviceModel((p) => {
      $(statusId).textContent = `downloading ${Math.round(p * 10000) / 100}%`;
    });
    $(statusId).textContent = `initializeDeviceModel() resolved in ${Math.round(performance.now() - t0)} ms`;
  } catch (e) {
    $(statusId).textContent = `initialize error: ${e?.message || e}`;
  }
  log(`${label}: ${$(statusId).textContent}`);
  await recheck();
}
$("initBtn").addEventListener("click", () => initModel(model, "initStatus", "photo model", checkLocalAvailability));
$("initTextBtn").addEventListener("click", () => initModel(textOnlyModel, "initTextStatus", "text-only model", checkTextOnlyAvailability));

async function fileToGenerativePart(file) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return { type: "inlineData", inlineData: { data, mimeType: file.type } };
}

function typedRequest() {
  const typed = $("typedNotes").value.trim();
  if (!typed) throw new Error("Type the board notes first.");
  return `${PROMPT}\n\nBoard notes (typed):\n${typed}`;
}

// One runner for every button. The path is read ONLY from result.response.inferenceSource.
async function run({ m, label, buildRequest, recheck }) {
  if (!m) return;
  $("modelUsed").textContent = label;
  $("source").textContent = "-";
  $("elapsed").textContent = "-";
  $("output").textContent = "";
  $("error").textContent = "";
  let request;
  try {
    request = await buildRequest();
  } catch (e) {
    $("error").textContent = String(e?.message || e);
    log(`input error: ${e?.message || e}`);
    return;
  }
  ALL_BUTTONS.forEach((id) => ($(id).disabled = true));
  await recheck(); // printed BEFORE the request; routing is unchanged
  log(`Generate [${label}]: navigator.onLine=${navigator.onLine} (context only, not used for the badge)`);
  const t0 = performance.now();
  try {
    const result = await m.generateContent(request);
    const ms = Math.round(performance.now() - t0);
    $("elapsed").textContent = String(ms);
    const rawSource = result.response.inferenceSource;
    $("source").textContent = rawSource === undefined ? "undefined" : String(rawSource);
    $("output").textContent = result.response.text();
    log(`[${label}] result.response.inferenceSource (raw): ${JSON.stringify(rawSource)}`);
    log(`[${label}] elapsed: ${ms} ms, output chars: ${$("output").textContent.length}`);
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    $("elapsed").textContent = String(ms);
    $("error").textContent = `${e?.name || "Error"}: ${e?.message || e}`;
    log(`[${label}] ERROR after ${ms} ms: ${$("error").textContent}`);
    console.error(e);
  } finally {
    ALL_BUTTONS.forEach((id) => ($(id).disabled = false));
  }
}

$("genBtn").addEventListener("click", () =>
  run({
    m: model,
    label: "photo model / photo input",
    recheck: checkLocalAvailability,
    buildRequest: async () => {
      const file = $("fileInput").files[0];
      if (!file) throw new Error("Pick a JPEG or PNG board photo first.");
      if (!["image/jpeg", "image/png"].includes(file.type)) throw new Error(`Unsupported type ${file.type}; use JPEG or PNG.`);
      return [PROMPT + "\n\nThe board is in the attached image.", await fileToGenerativePart(file)];
    },
  })
);
$("typedPhotoBtn").addEventListener("click", () =>
  run({ m: model, label: "photo model / typed input", recheck: checkLocalAvailability, buildRequest: async () => typedRequest() })
);
$("textOnlyBtn").addEventListener("click", () =>
  run({ m: textOnlyModel, label: "TEXT-ONLY DIAGNOSTIC model / typed input", recheck: checkTextOnlyAvailability, buildRequest: async () => typedRequest() })
);
