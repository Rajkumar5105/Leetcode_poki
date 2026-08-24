# Leetcode Poki Interview Guide

This document explains the project from an interview perspective: what each component does, how it is implemented, and how data moves through the system.

## High-Level Architecture

Leetcode Poki is a Manifest V3 Chrome extension with two main runtime surfaces:

- Extension popup: owns setup, mode selection, prompt creation, Gemini API calls, and response rendering.
- LeetCode content script: runs inside matching LeetCode problem pages and owns page extraction plus session telemetry.

The extension deliberately separates these responsibilities. The popup is short-lived because Chrome destroys popup pages when they close. The content script lives with the LeetCode tab, so it is the right place to keep problem-specific telemetry during a solving session.

```text
User opens popup
      |
      v
dashboard.js asks active LeetCode tab for context
      |
      v
content.js extracts problem, code, and telemetry
      |
      v
dashboard.js builds a mode-specific Gemini prompt
      |
      v
Gemini API returns markdown
      |
      v
dashboard.js sanitizes and renders the response
```

## Component Walkthrough

### `manifest.json`

The manifest defines the extension as a Manifest V3 Chrome extension.

Important entries:

- `action.default_popup`: starts with `popup.html`, the API key setup screen.
- `permissions`: includes `activeTab`, `scripting`, and `storage`.
- `host_permissions`: allows LeetCode page access and Gemini API requests.
- `content_scripts`: injects `content.js` on `https://leetcode.com/problems/*`.
- `web_accessible_resources`: exposes the local `marked.min.js` asset.

Interview angle: this file is the extension's contract with Chrome. It declares what the extension can access, when scripts run, and which browser APIs are available.

### `popup.html`, `popup.css`, and `popup.js`

The setup popup is responsible for first-run configuration.

Implementation details:

- `popup.html` renders an API key form.
- `popup.css` keeps the setup UI compact and readable inside a Chrome popup.
- `popup.js` validates that the key matches the Gemini API key format, stores it in `chrome.storage.sync`, and switches the extension popup to `dashboard.html`.
- If a key already exists, the setup screen immediately redirects to the dashboard.

Interview angle: this is a simple onboarding gate. It keeps the main dashboard free from setup logic and avoids asking for the key on every request.

### `dashboard.html`

The dashboard is the primary UI after setup.

It contains:

- A problem status panel.
- Session stats such as total time, typing time, thinking time, keystrokes, edits, and coding speed.
- A segmented mode selector for Friend, Interviewer, and Report modes.
- Mode-specific quick prompts.
- A custom prompt box.
- Ask, Reset Session, and API Key actions.
- A markdown result area.

Interview angle: the dashboard acts as the coordinator. It does not scrape LeetCode directly; instead, it requests structured context from the content script.

### `dashboard.js`

This is the popup controller.

Key responsibilities:

- Maintains the selected mode.
- Loads and saves UI preferences such as theme and mode.
- Reads the active Chrome tab.
- Sends messages to `content.js`.
- Builds prompts for Gemini.
- Calls the Gemini API.
- Sanitizes and renders markdown output.
- Resets the session telemetry when requested.
- Sends the user back to setup when they want to replace the Gemini API key.

Mode implementation:

- `MODES.friend` uses supportive guidance instructions.
- `MODES.interviewer` uses stricter interview-style instructions.
- `MODES.report` asks Gemini to analyze behavior and code evolution.

Reliability details:

- If the content script is not available, `dashboard.js` attempts to inject `content.js` with `chrome.scripting.executeScript`.
- Long problem statements, current code, and snapshots are truncated before sending to Gemini to keep prompts manageable.
- Gemini markdown is sanitized before being inserted into the DOM.

Interview angle: this file demonstrates orchestration. It converts UI intent plus page context into a structured LLM request.

### `content.js`

The content script runs inside LeetCode problem pages.

Key responsibilities:

- Extracts problem title, statement, language, and current code.
- Tracks total session time.
- Estimates typing time by grouping key events into short typing bursts.
- Estimates thinking or idle time as total time minus typing time.
- Counts keystrokes and edit activity.
- Takes periodic code snapshots.
- Stores telemetry in `window.sessionStorage` scoped by problem slug.
- Responds to messages from the popup.

Important functions:

- `extractProblemTitle()`: tries several LeetCode selectors and falls back to the document title.
- `extractProblemText()`: reads known LeetCode problem content containers and falls back to visible paragraph/list/pre content.
- `extractCode()`: reads Monaco editor lines, textarea content, or CodeMirror lines.
- `sampleCodeSnapshot()`: stores code snapshots only when code changes and enough time has passed.
- `buildContext()`: returns the structured object consumed by `dashboard.js`.

Interview angle: this file is the bridge between an unpredictable third-party web page and the extension. The implementation uses multiple selectors because LeetCode UI class names can change.

### `dashboard.css` and `popup.css`

The CSS files define a compact popup-first interface.

Implementation details:

- Fixed popup widths keep Chrome extension layout predictable.
- Stats use a two-column grid to keep telemetry scannable.
- Mode buttons use an active state through the `active` class and `aria-pressed`.
- Dark mode is implemented with CSS custom properties on `body.dark`.

Interview angle: the styling is intentionally simple because browser extension popups have limited space and short interaction windows.

### `marked.min.js`

Gemini responses are markdown. `marked.min.js` converts markdown into HTML. Because model output is untrusted, `dashboard.js` sanitizes the generated HTML before rendering.

Interview angle: rendering model output directly is a security risk. The sanitization pass removes scripts, embedded objects, event attributes, and unsafe links.

## Execution Flow

### First Run

1. Chrome loads `popup.html` from `manifest.json`.
2. The user enters a Gemini API key.
3. `popup.js` validates the key format.
4. `popup.js` stores the key in `chrome.storage.sync`.
5. `chrome.action.setPopup()` changes the default popup to `dashboard.html`.
6. The popup navigates to the dashboard.

### Asking For Help

1. The user opens a LeetCode problem and opens the extension dashboard.
2. `dashboard.js` gets the active tab with `chrome.tabs.query()`.
3. It sends `LEETCODE_POKI_GET_CONTEXT` to the tab.
4. `content.js` returns problem text, code, language, and telemetry.
5. `dashboard.js` combines that context with the selected mode instruction.
6. The Gemini API is called from the extension popup.
7. The response markdown is sanitized and rendered in the result panel.

### Session Tracking

1. `content.js` starts a session when it loads on a problem page.
2. Keyboard and input events inside code editors update typing and edit telemetry.
3. Every few seconds, the script refreshes problem metadata and samples code.
4. Snapshots are stored when code changes and the snapshot interval has passed.
5. The dashboard reads this telemetry whenever it refreshes context or sends a prompt.

### Resetting A Session

1. The user clicks Reset Session.
2. `dashboard.js` sends `LEETCODE_POKI_RESET_SESSION`.
3. `content.js` creates a fresh session for the current problem.
4. The dashboard refreshes the stats panel.

## Why The Design Is Solid

- Separation of concerns: popup handles UI and AI requests; content script handles LeetCode page state.
- Resilience: page extraction uses multiple selectors and fallbacks.
- Recoverability: the dashboard can inject the content script if it is missing.
- Privacy boundaries: the extension only reads the active LeetCode problem page and sends context when the user clicks Ask.
- Security: model markdown is sanitized before rendering.
- Prompt quality: modes are explicit and stored in a central `MODES` map.
- Session continuity: telemetry survives popup close because it is kept in the page's session storage.

## Interview Talking Points

Use these points when explaining the project:

- "I used a content script because the popup cannot directly access the LeetCode DOM."
- "I kept telemetry in `sessionStorage` because the popup is ephemeral, but the tab session should last while solving the problem."
- "Each mode is implemented as a prompt strategy, not a separate API path, which keeps the system simple and extensible."
- "The dashboard sends one structured context object to Gemini, so adding future modes is mostly adding a mode instruction and quick prompts."
- "I added sanitization because LLM output should be treated as untrusted input."
- "I used selector fallbacks because LeetCode can change generated class names."

## Possible Future Improvements

- Add a background service worker for cross-tab session history.
- Add local export for session reports.
- Add token budgeting for very large code snapshots.
- Add tests with mocked Chrome APIs.
- Add a user-controlled option to avoid sending problem text or snapshots.
