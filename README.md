# ChalkSync go/no-go harness (disposable)

## Tonight's decision rule

| Result tonight | Decision |
| --- | --- |
| Photo gives accurate notes and quiz answers **offline** | Keep the photo flow. |
| Model runs locally but **misreads the board** | Type the same board into **B. Typed board notes** and click **Typed via photo model**. If that works, pivot to typed notes → revision pack. |
| Chrome reports **image input unavailable** (photo availability line is `"unavailable"`) | Before concluding local text fails, run the **Text-only diagnostic** (separate model, English text in/out only). Check its own availability line and raw `inferenceSource`. If it gives `"on_device"` with a good pack, local text works: pivot to typed notes → revision pack. |
| **Local inference fails** (photo model and text-only diagnostic both fail on-device) | Fix the recording setup (machine, Chrome, flags, model download) before building any UI. |

**A correct badge proves routing; a correct revision pack proves the product.**

Value proposition (for the eventual project): a tutor at a small coaching centre photographs the board after class and gets short revision notes plus a 3-question quiz to share. Generation runs on-device in Chrome when the local model is available and falls back to a cloud Gemini model through Firebase AI Logic when it isn't.

This repo is **only** a go/no-go test. It has one job: prove that the real photo → notes + quiz request runs through Firebase AI Logic hybrid inference, both on-device (offline) and in the cloud (hosted, no debug token). There is no polished UI, no parsing, no editing or export.

What it does:
**A. Photo model:** `[Initialize local model]` → choose a board photo (JPEG/PNG) → `[Generate from photo]`.
**B. Typed board notes:** one text box, two clearly labelled buttons:
- **Typed via photo model**: same photo-model config (declares text + image input). Use it when the photo runs but misreads handwriting.
- **Text-only diagnostic**: a *separate* `PREFER_ON_DEVICE` model whose on-device options declare only English text input and output. It has its own availability line and its own Initialize button. Use it only when Chrome reports image input unavailable, to check whether local text works at all.

Every button shows the raw output text, the raw `result.response.inferenceSource` value, elapsed ms, and any error. A **local availability check** line shows the raw result of `LanguageModel.availability()` called with the same `expectedInputs` / `expectedOutputs` as the model (or "LanguageModel undefined"). It is printed before every Generate and is read-only, so it never changes routing. The **Log** panel records every step with timestamps, including the verbatim `result.response.inferenceSource`.

Photo tests (a), (b), (c) all use the **same** photo-model `InferenceMode.PREFER_ON_DEVICE` configuration. There are no test-specific code paths. The text-only model is a diagnostic only and is never used for the photo tests. The path that ran is whatever `result.response.inferenceSource` reports. It is never inferred from whether Initialize was clicked, from Wi-Fi state, or from the configured mode.

Code that matters: `src/main.js` (imports `firebase/ai`, creates a `PREFER_ON_DEVICE` model with image input declared, calls `initializeDeviceModel()` on a click and `generateContent()` on Generate).

> **App Check fails fast.** Outside `npm run dev` (`import.meta.env.DEV` is false), the page requires `VITE_APPCHECK_MODE=recaptcha` **and** a real `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` (not empty, not the `.env.example` value or another placeholder). Otherwise it does **not** initialize Firebase or AI at all, shows a red configuration error at the top of the page, logs it, and disables every button. `off`, `debug` or a typo can never silently skip App Check in a hosted build. In `npm run dev`, the allowed modes are `debug`, `recaptcha` (real key required) or `off` (expect 403).

> Use staged board photos only: no student names or faces. Never commit `.env*` files or App Check debug tokens.

---

## 0. Requirements on the recording laptop

From Chrome's Prompt API docs (https://developer.chrome.com/docs/ai/prompt-api):
- Chrome on desktop: Windows 10/11, macOS 13+, Linux, or ChromeOS on Chromebook Plus. Android, iOS and other ChromeOS devices aren't supported.
- At least 22 GB free on the drive that holds your Chrome profile.
- GPU with more than 4 GB VRAM, **or** CPU with 16 GB RAM and 4+ cores.
- Unmetered network for the first model download.

Firebase AI Logic needs Chrome desktop 139+ for on-device web inference.

## 1. Chrome setup (on-device model)

1. Update Chrome at `chrome://settings/help`. Note the version number.
2. Enable flags at `chrome://flags`, then restart Chrome:
   - `#prompt-api-for-gemini-nano-multimodal-input` → **Enabled** (Firebase hybrid docs; needed for image input).
   - Search **"Gemma 4 for Built-in AI"** → **Enabled** (hackathon FAQ wording).
   - If a flag isn't listed in your version, skip it. Chrome docs say the Prompt API shipped on the web in Chrome 148.
3. Start the model download. Either click **Initialize local model** in the harness (step 4), or open DevTools → Console on the harness page and run:
   ```js
   await LanguageModel.availability({ expectedInputs: [{type:"text",languages:["en"]},{type:"image"}], expectedOutputs:[{type:"text",languages:["en"]}] });
   // "downloadable" -> start it from a click (the Initialize button does this), then wait for "available"
   ```
   `chrome://on-device-internals` shows the model status and size. **`available` from `availability()` does NOT pass the test.** Only a real image generation whose raw `result.response.inferenceSource` is `"on_device"` does.

## 2. Firebase project (about 10 minutes)

1. Go to https://console.firebase.google.com and click **Create project** (Google Analytics isn't needed).
2. Open **AI Services → AI Logic → Get started** and choose **Gemini Developer API** (free tier). Finish the workflow. App Check for AI Logic is enforced automatically.
3. Go to **Project settings → Your apps → Add app → Web**. Copy the config values into `.env.local` (copy from `.env.example`).
4. Set up **App Check for local dev (debug token)**:
   - Set `VITE_APPCHECK_MODE=debug` in `.env.local`.
   - Run `npm run dev`, open the page, and find `AppCheck debug token: "..."` in the DevTools console.
   - Go to Firebase console → **Security → App Check → Apps** → your web app → ⋮ → **Manage debug tokens**, and add the token. Never commit it.
5. Set up **App Check for the hosted build (reCAPTCHA Enterprise)**:
   - In Google Cloud console (same project), open **Security → reCAPTCHA** and create a **website** key. Add the domains `YOUR_PROJECT.web.app` and `YOUR_PROJECT.firebaseapp.com`. Do **not** add `localhost`.
   - In Firebase console → **Security → App Check → Apps** → your web app, register it with **reCAPTCHA Enterprise** using that site key.
   - Create `.env.production.local` (git-ignored) with the same Firebase values plus `VITE_APPCHECK_MODE=recaptcha` and `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY=<key>`. If either value is wrong, the hosted page shows a red configuration error instead of running (see the fail-fast note above). Check for it right after deploying.

## 3. Run locally

```bash
npm install
npm run dev        # http://localhost:5173  (uses .env.local, debug App Check)
npm run build      # production build into dist/ (uses .env.production.local)
```

## 4. Deploy to Firebase Hosting

```bash
npm install -g firebase-tools     # or prefix commands with: npx firebase-tools
firebase login
firebase use --add                # pick your project
npm run build
firebase deploy --only hosting    # prints https://YOUR_PROJECT.web.app
```
Keep this URL working until **Dec 16, 2026, 2:00 PM PT** (end of judging).

---

## 5. Go/no-go run sheet

### Test matrix

| Test | Environment | Expected `result.response.inferenceSource` | Pass |
| --- | --- | --- | --- |
| (a) Offline | Recording laptop. Wi-Fi off, app already open (loaded and initialized while online, not reloaded) | `on_device` | Board-faithful notes + 3-question quiz (matches the actual board's topic, terms, numbers) |
| (b) Online, local model unavailable (confirmed) | Hosted URL, online, on a machine/browser where the local availability check shows `LanguageModel undefined` or `"unavailable"` for the image request | `in_cloud` | Usable pack (notes + 3 questions), no App Check 403, no debug token |
| (c) Repeat (a) on hosted URL | Hosted URL on the recording laptop, Wi-Fi off, app already open | `on_device` | Board-faithful notes + 3-question quiz. Run this before recording |

Use a **new, unused** staged board photo for each pass run. Copy the availability line, the raw `inferenceSource` and the elapsed ms from the Log panel into the results template.

### (a) Offline, on-device: recording laptop
1. Online, open the harness (`npm run dev` or the hosted URL).
2. Click **Initialize local model** and wait for `initializeDeviceModel() resolved`. The availability line should then read `"available"`.
3. Turn Wi-Fi off with the page open. **Do not reload.**
4. Choose an unused board photo and click **Generate from photo**.
5. Pass: the Log shows `[photo model / photo input] result.response.inferenceSource (raw): "on_device"` **and** the notes and quiz are faithful to that board.
6. If it runs but misreads the board: type the same board into **B** and click **Typed via photo model** (still offline).
7. If the photo availability line reads `"unavailable"` or the photo request fails on-device: click **Initialize text-only model** (online), then go offline and click **Text-only diagnostic**. Record its availability line and raw source separately. Apply the decision rule at the top.

### (b) Online, local model confirmed unavailable: cloud
1. Use a machine or browser where local inference is **confirmed unavailable for the image request**. The harness's local availability check must read `LanguageModel undefined (...)` or `"unavailable"`. A clean Chrome profile alone is **not** proof: if it reads `"downloadable"`, `"downloading"` or `"available"`, pick another environment (for example a machine below the hardware requirements, or a non-Chrome / mobile browser).
2. Online, open `https://YOUR_PROJECT.web.app` (reCAPTCHA Enterprise build, no debug token).
3. Use the same steps as (a): you may click Initialize; it doesn't change the test. Choose a board photo and click **Generate from photo**.
4. Pass: the Log shows `result.response.inferenceSource (raw): "in_cloud"`, the pack is usable, and there's no 403 error.

### (c) Hosted URL, offline: repeat before recording
1. On the recording laptop, online, open the **hosted** URL. Click **Initialize local model** and wait for it to finish.
2. Turn Wi-Fi off with the page open (no reload). Choose an unused board photo and click **Generate from photo**.
3. Pass: `"on_device"` and a board-faithful pack. Only then record the demo.

Offline claim: "works offline after setup, while the app is open". Don't claim offline launch, because this harness has no cached app shell.

## 6. Results template (copy per run)

```
Run #:
Date/time (IST):
Test: a / b / c / text-only diagnostic
URL: localhost | hosted
Machine + Chrome version (chrome://version):
Profile: normal | clean
Network at Generate: online | offline (Wi-Fi off)
Local availability check (raw, from Log):
Button: Generate from photo | Typed via photo model | Text-only diagnostic
Input: image (file name) | typed
result.response.inferenceSource (raw, from Log):
Elapsed ms:
Raw output (paste) or error (paste):
Does output match the board? yes / partly / no
Pass / Fail:
Notes:
```

## Doc notes
- Inference modes: `InferenceMode.PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, `PREFER_IN_CLOUD`, `ONLY_IN_CLOUD`.
- `result.response.inferenceSource` values in the JS SDK are the `InferenceSource` constants: `ON_DEVICE` = `"on_device"`, `IN_CLOUD` = `"in_cloud"` (this page prints the raw string).
- On-device web supports single-turn text and text+image (JPEG/PNG only, inline data), with a maximum of 9216 tokens.

Sources: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started · https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options · https://firebase.google.com/docs/ai-logic/app-check · https://developer.chrome.com/docs/ai/prompt-api

## License
Apache-2.0, see `LICENSE`.
