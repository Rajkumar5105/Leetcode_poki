# Leetcode Poki

Leetcode Poki is a Chrome extension that turns a LeetCode problem page into an assisted practice session. It reads the current problem, extracts the code in the editor, tracks solving behavior, and sends a mode-specific prompt to Gemini.

The extension supports three modes:

- Friend Mode: gives hints, explains code, and nudges the user without revealing the full solution by default.
- Interviewer Mode: asks technical interview questions about correctness, complexity, edge cases, and tradeoffs.
- Report Mode: summarizes the solving session using time, typing, idle/thinking time, edits, keystrokes, and code snapshots.

## Project Structure

```text
.
├── manifest.json              Chrome extension manifest
├── popup.html                 First-run Gemini API key setup screen
├── popup.css                  Setup screen styles
├── popup.js                   API key validation and popup routing
├── dashboard.html             Main practice console
├── dashboard.css              Practice console styles
├── dashboard.js               Mode handling, Gemini requests, and UI rendering
├── content.js                 LeetCode page extraction and session tracking
├── marked.min.js              Local markdown renderer for Gemini responses
├── icon.png                   Extension icon
└── docs/
    └── INTERVIEW_GUIDE.md     Architecture and component walkthrough
```

## How It Works

1. The user saves a Gemini API key in the setup popup.
2. The popup switches to the dashboard.
3. On a LeetCode problem page, `content.js` extracts the problem statement, current code, language, and session telemetry.
4. `dashboard.js` asks the active tab for that context.
5. The selected mode adds its own instruction layer to the prompt.
6. Gemini returns markdown, which is sanitized and rendered inside the popup.

## Installing Locally

1. Open Chrome and visit `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this project folder.
5. Open a LeetCode problem page.
6. Click the extension and save your Gemini API key.

## Modes

Friend Mode focuses on guidance. It uses supportive instructions and quick prompts such as small hints, code explanation, next-step reasoning, and data structure selection.

Interviewer Mode focuses on evaluation. It asks questions about edge cases, complexity, proof of correctness, and possible follow-up variants.

Report Mode focuses on reflection. It sends telemetry and code snapshots so Gemini can discuss time usage, typing versus thinking, possible wrong turns, and improvement advice.

## Notes

- The API key is stored with `chrome.storage.sync`.
- The dashboard includes an API Key action so the saved key can be replaced.
- Session telemetry is stored per problem in the LeetCode tab's `sessionStorage`.
- The extension does not submit code or interact with LeetCode's judge.
- Gemini responses are rendered with `marked.min.js` and sanitized before insertion into the popup DOM.

For a deeper explanation, read [docs/INTERVIEW_GUIDE.md](docs/INTERVIEW_GUIDE.md).
