# ChalkSync

**Board photo → short revision notes + a 3-question quiz, in seconds.**
Built for tutors at small coaching centres: snap the board at the end of class and get a pack you can paste into the class group.

Live demo: **https://chalksync-demo.web.app** · Original go/no-go test page: https://chalksync-demo.web.app/harness.html

ChalkSync uses **Firebase AI Logic hybrid inference**. It runs on the AI built into Chrome (Gemini Nano) when the device has it, and falls back to a cloud Gemini model through Firebase when it doesn't. **Works offline after setup, while the app is open.**

## How to use it

1. **On-device AI setup.** The app shows whether this device can run on-device AI. If it says "needs a one-time download", tap **Prepare on-device AI** while online. A progress bar shows the download.
2. **Board photo.** Tap **Take photo** or **Choose photo** (JPEG or PNG).
3. **Generate.** Read the notice: if on-device AI isn't available, the photo is sent to Google's cloud. Tap **Generate notes + quiz**.
4. You get short notes, 3 multiple-choice questions with **Show answer** buttons, a **Copy pack** button, and a badge: **Ran on this device** or **Ran in the cloud**.

If the photo isn't a board or notes page (for example a chat screenshot), ChalkSync says so politely instead of inventing notes.

## How hybrid inference is used

All code is in `src/app.js`.

```js
const model = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: { createOptions: {
    expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
    expectedOutputs: [{ type: "text", languages: ["en"] }],
  } },
  inCloudParams: { model: "gemini-3.5-flash-lite" },
});
const result = await model.generateContent([PROMPT, imagePart]);
const source = result.response.inferenceSource; // "on_device" | "in_cloud"
```

- **One model, one code path.** The Firebase SDK alone decides where each request runs. ChalkSync never picks the route itself.
- **The badge only comes from `result.response.inferenceSource`.** `on_device` shows "Ran on this device" and `in_cloud` shows "Ran in the cloud". The badge never depends on Wi-Fi state or on the setup button.
- **Setup.** **Prepare on-device AI** calls `model.initializeDeviceModel(onProgress)` from a click, as Chrome requires. This creates the session and downloads the model if needed. The status line calls `LanguageModel.availability()` with the same options. It's read-only and never changes routing.
- **Structured output.** The prompt asks for one JSON object: `title`, `notes[]`, `quiz[{question, options[4], answer}]`, `unreadable`, or `{is_board:false, message}` for non-board photos. Parsing is forgiving: it strips code fences, pulls out the `{…}` block, fixes smart quotes and trailing commas, and matches answers given as text, a letter or an index. If parsing still fails, the app shows the model's raw text.
- **Timeout.** `generateContent` gets a 60-second limit. After that the app shows a clear error instead of spinning.
- **Image prep.** Photos larger than 2000 px on the long side are scaled down to JPEG in the browser before the request. Images are sent as inline data (JPEG or PNG), which works for both on-device and cloud.
- **App Check.** reCAPTCHA Enterprise protects the hosted build. A hosted build without a real site key refuses to start and shows a setup error. A debug token is used only on localhost.
- **Diagnostics.** A collapsible panel shows the raw `inferenceSource`, elapsed time, the raw availability value and a timestamped log, including the raw model output.

## Test matrix (go/no-go, all passed)

All three tests used the same `PREFER_ON_DEVICE` configuration, with no test-specific code. The result is the raw `result.response.inferenceSource`.

| Test | Environment | Result | Time | Pass |
| --- | --- | --- | --- | --- |
| (a) Offline, on-device | MacBook, Chrome desktop, `localhost` dev build, Wi-Fi off after setup (page not reloaded). Newton's-laws board photo | `on_device` | 18,961 ms | ✅ Board-faithful notes and quiz |
| (b) Cloud fallback | Android phone, Chrome, hosted URL (reCAPTCHA Enterprise App Check, no debug token). No on-device model on the phone | `in_cloud` | ~5.7 s | ✅ Usable pack, no 403. A non-board screenshot was correctly refused |
| (c) Offline, hosted | Same MacBook, **hosted URL**, page loaded online, then Wi-Fi off | `on_device` | n/a | ✅ Board-faithful notes and quiz |

To repeat a test, open the app, set up as needed, choose a fresh staged board photo, then read the badge and the **Diagnostics and log** panel.

## Run it yourself

Requirements for on-device AI: desktop Chrome with the built-in model (Prompt API with image input), about 22 GB free disk, and a GPU with more than 4 GB VRAM or a CPU with 16 GB RAM. See https://developer.chrome.com/docs/ai/prompt-api. Other browsers and phones use the cloud path.

1. **Firebase project.** Create a project, then open **AI Logic → Get started → Gemini Developer API**. Add a **Web app**.
2. **Env files** (git-ignored, never commit them). Copy `.env.example` to:
   - `.env.local` for `npm run dev`, with your Firebase config and `VITE_APPCHECK_MODE=debug`. Register the debug token printed in the console under **App Check → Manage debug tokens**.
   - `.env.production.local` for builds, with the same config plus `VITE_APPCHECK_MODE=recaptcha` and `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY=<key>`. Create a reCAPTCHA Enterprise website key for your `*.web.app` / `*.firebaseapp.com` domains, and register it in **App Check** for the web app.
3. **Run and deploy:**
   ```bash
   npm install
   npm run dev          # http://localhost:5173
   npm run build        # dist/ (index.html = app, harness.html = test page)
   firebase deploy --only hosting
   ```
4. **Chrome setup, if needed.** Update Chrome. If your version still has them, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`. Then use **Prepare on-device AI** in the app. `chrome://on-device-internals` shows the model status.

## Privacy

- **Use staged board images only: no student names or faces.** ChalkSync is meant for the board's content, not for photos of people.
- When on-device AI runs, the photo stays in the browser. When it doesn't, the photo goes to Google's cloud Gemini model through Firebase AI Logic. The app says this before every Generate, and the badge shows what actually happened.
- No accounts, no database, no storage. Nothing is saved after you close the tab.

## Project layout

- `index.html`, `src/app.js`, `src/styles.css`: the ChalkSync app (plain JS + CSS, Vite).
- `harness.html`, `src/main.js`: the original go/no-go test page used for the test matrix above.
- `vite.config.js`: builds both pages.

## License

Apache-2.0, see `LICENSE`.
