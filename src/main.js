// ChalkSync go/no-go harness. Disposable. All AI calls go through Firebase AI Logic.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";

const env = import.meta.env;
const $ = (id) => document.getElementById(id);
$("ua").textContent = navigator.userAgent;

// ---- Firebase config (values come from .env.local, never committed) ----
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
const app = initializeApp(firebaseConfig);

// ---- App Check ----
// VITE_APPCHECK_MODE = "recaptcha" (hosted build) | "debug" (localhost only) | "off"
// App Check is enforced for Firebase AI Logic, so "off" will normally get a 403.
const appCheckMode = env.VITE_APPCHECK_MODE || "recaptcha";
if (appCheckMode === "debug") {
  if (!env.DEV) throw new Error("Debug App Check is only allowed in `npm run dev`, never in a hosted build.");
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true; // prints a debug token in the console to register in Firebase
}
if (appCheckMode === "recaptcha" || appCheckMode === "debug") {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || "debug-placeholder"),
    isTokenAutoRefreshEnabled: true,
  });
}

// ---- Firebase AI Logic hybrid model ----
const ai = getAI(app, { backend: new GoogleAIBackend() });
// ONE model config, used for every test. No test-specific code paths.
const ON_DEVICE_CREATE_OPTIONS = {
  expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};
const model = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: { createOptions: ON_DEVICE_CREATE_OPTIONS },
  // Cloud fallback model. Default for JS SDK 13.x is gemini-3.5-flash-lite.
  inCloudParams: { model: env.VITE_CLOUD_MODEL || "gemini-3.5-flash-lite" },
});

const PROMPT = `You are helping a tutor turn a classroom board into revision material.
Using ONLY what is written on the board below, write:
1. "Notes": 4 to 6 short bullet points.
2. "Quiz": exactly 3 questions, each with its answer.
If any part of the board is unreadable, say which part instead of guessing.`;

// ---- Log panel ----
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  $("log").textContent += line + "\n";
  console.log(line);
}
log(`userAgent: ${navigator.userAgent}`);
log(`config: mode=${InferenceMode.PREFER_ON_DEVICE}, cloud model=${env.VITE_CLOUD_MODEL || "gemini-3.5-flash-lite"}, appCheck=${appCheckMode}`);

// Read-only diagnostic. Calls Chrome's availability() with the SAME expectedInputs/expectedOutputs
// as the model. It does NOT change routing; the SDK alone decides the path.
async function checkLocalAvailability() {
  let raw;
  try {
    if (typeof self.LanguageModel === "undefined") raw = "LanguageModel undefined (no local Prompt API in this browser)";
    else raw = JSON.stringify(await self.LanguageModel.availability(ON_DEVICE_CREATE_OPTIONS));
  } catch (e) {
    raw = `availability() threw: ${e?.name || "Error"}: ${e?.message || e}`;
  }
  $("avail").textContent = raw;
  log(`local availability check (image+text, en): ${raw}`);
  return raw;
}
checkLocalAvailability();
$("availBtn").addEventListener("click", checkLocalAvailability);

// ---- UI wiring ----
document.querySelectorAll('input[name="inputKind"]').forEach((r) =>
  r.addEventListener("change", () => {
    const kind = document.querySelector('input[name="inputKind"]:checked').value;
    $("imageInput").style.display = kind === "image" ? "" : "none";
    $("textInput").style.display = kind === "text" ? "" : "none";
  })
);

$("initBtn").addEventListener("click", async () => {
  // Must be called from a user gesture (button click), per Firebase docs.
  $("initStatus").textContent = "initializing...";
  log("Initialize clicked");
  const t0 = performance.now();
  try {
    await model.initializeDeviceModel((p) => {
      $("initStatus").textContent = `downloading ${Math.round(p * 10000) / 100}%`;
    });
    $("initStatus").textContent = `initializeDeviceModel() resolved in ${Math.round(performance.now() - t0)} ms`;
    log($("initStatus").textContent);
  } catch (e) {
    $("initStatus").textContent = `initialize error: ${e?.message || e}`;
    log($("initStatus").textContent);
  }
  await checkLocalAvailability();
});

async function fileToGenerativePart(file) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return { type: "inlineData", inlineData: { data, mimeType: file.type } };
}

$("genBtn").addEventListener("click", async () => {
  $("source").textContent = "-";
  $("elapsed").textContent = "-";
  $("output").textContent = "";
  $("error").textContent = "";
  const kind = document.querySelector('input[name="inputKind"]:checked').value;
  let request;
  try {
    if (kind === "image") {
      const file = $("fileInput").files[0];
      if (!file) throw new Error("Pick a JPEG or PNG board photo first.");
      if (!["image/jpeg", "image/png"].includes(file.type)) throw new Error(`Unsupported type ${file.type}; use JPEG or PNG.`);
      request = [PROMPT + "\n\nThe board is in the attached image.", await fileToGenerativePart(file)];
    } else {
      const typed = $("typedNotes").value.trim();
      if (!typed) throw new Error("Type the board notes first.");
      request = `${PROMPT}\n\nBoard notes (typed):\n${typed}`;
    }
  } catch (e) {
    $("error").textContent = String(e?.message || e);
    log(`input error: ${e?.message || e}`);
    return;
  }

  $("genBtn").disabled = true;
  await checkLocalAvailability(); // printed BEFORE the request; routing is unchanged
  log(`Generate: input=${kind}, navigator.onLine=${navigator.onLine} (context only, not used for the badge)`);
  const t0 = performance.now();
  try {
    const result = await model.generateContent(request);
    const ms = Math.round(performance.now() - t0);
    $("elapsed").textContent = String(ms);
    // Badge comes from the SDK response, not from Wi-Fi state or the configured mode.
    const rawSource = result.response.inferenceSource;
    $("source").textContent = rawSource === undefined ? "undefined" : String(rawSource);
    $("output").textContent = result.response.text();
    log(`result.response.inferenceSource (raw): ${JSON.stringify(rawSource)}`);
    log(`elapsed: ${ms} ms, output chars: ${$("output").textContent.length}`);
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    $("elapsed").textContent = String(ms);
    $("error").textContent = `${e?.name || "Error"}: ${e?.message || e}`;
    log(`ERROR after ${ms} ms: ${$("error").textContent}`);
    console.error(e);
  } finally {
    $("genBtn").disabled = false;
  }
});
