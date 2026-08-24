const MODES = {
  friend: {
    label: "Friend",
    quickPrompts: [
      "Give me a small hint without revealing the full solution.",
      "Explain what my current code is doing.",
      "Point out the next idea I should test.",
      "Help me reason about the best data structure.",
    ],
    instruction:
      "Act as a supportive LeetCode friend. Give small hints, explain intuition, and guide the user step by step. Do not provide the full solution unless the user explicitly asks.",
  },
  interviewer: {
    label: "Interviewer",
    quickPrompts: [
      "Ask me edge-case questions about this approach.",
      "Challenge my time and space complexity.",
      "Review my approach like a technical interviewer.",
      "Give me one follow-up variation for this problem.",
    ],
    instruction:
      "Act as a strict technical interviewer. Ask probing questions about correctness, complexity, edge cases, tradeoffs, and communication. Prefer questions and critique over direct hints.",
  },
  report: {
    label: "Report",
    quickPrompts: [
      "Generate my full solving report.",
      "Analyze where I spent the most time.",
      "Identify whether my initial direction was wrong.",
      "Give me a focused improvement plan.",
    ],
    instruction:
      "Create a concise session report. Analyze solving behavior, code evolution, typing versus thinking time, possible wrong turns, correctness risks, and next practice advice.",
  },
};

const GEMINI_MODEL = "gemini-3.6-flash";
const askBtn = document.getElementById("askBtn");
const resetSessionBtn = document.getElementById("resetSessionBtn");
const changeKeyBtn = document.getElementById("changeKeyBtn");
const resultDiv = document.getElementById("result");
const customPrompt = document.getElementById("customPrompt");
const quickPromptContainer = document.getElementById("quickPrompts");
const toggleDarkModeBtn = document.getElementById("toggleDarkMode");
const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));
const statsList = document.getElementById("statsList");
const problemTitle = document.getElementById("problemTitle");
const statusText = document.getElementById("statusText");

let currentMode = "friend";
let darkMode = true;
let latestContext = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  const settings = await getStorage(["theme", "mode"]);
  darkMode = settings.theme !== "light";
  currentMode = MODES[settings.mode] ? settings.mode : "friend";

  applyTheme();
  renderMode();
  await refreshContext();

  modeButtons.forEach((button) => {
    button.addEventListener("click", async () => {
      currentMode = button.dataset.mode;
      await setStorage({ mode: currentMode });
      renderMode();
    });
  });

  toggleDarkModeBtn.addEventListener("click", async () => {
    darkMode = !darkMode;
    await setStorage({ theme: darkMode ? "dark" : "light" });
    applyTheme();
  });

  askBtn.addEventListener("click", handleAsk);
  resetSessionBtn.addEventListener("click", resetSession);
  changeKeyBtn.addEventListener("click", changeApiKey);
}

function renderMode() {
  modeButtons.forEach((button) => {
    const selected = button.dataset.mode === currentMode;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  quickPromptContainer.innerHTML = "";
  MODES[currentMode].quickPrompts.forEach((prompt) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quick-prompt";
    button.textContent = prompt;
    button.addEventListener("click", () => {
      customPrompt.value = prompt;
      customPrompt.focus();
    });
    quickPromptContainer.appendChild(button);
  });

  customPrompt.placeholder =
    currentMode === "report"
      ? "Ask for a report angle, or use the default full report..."
      : `Ask in ${MODES[currentMode].label} Mode...`;
}

function applyTheme() {
  document.body.classList.toggle("dark", darkMode);
  toggleDarkModeBtn.textContent = darkMode ? "Light" : "Dark";
}

async function handleAsk() {
  const userPrompt = customPrompt.value.trim() || defaultPromptForMode();

  setLoading(true, "Reading the LeetCode page...");
  const context = await refreshContext();
  if (!context) {
    setLoading(false);
    showResult(
      "Open a LeetCode problem tab first, then reopen this popup and try again."
    );
    return;
  }

  const apiKey = await getApiKey();
  if (!apiKey) {
    setLoading(false);
    showResult("Gemini API key was not found. Reopen the setup popup and save it.");
    return;
  }

  try {
    setLoading(true, "Asking Gemini...");
    const responseText = await callGemini(apiKey, buildPrompt(context, userPrompt));
    showResult(responseText);
  } catch (error) {
    showResult(`Gemini request failed: ${error.message}`);
  } finally {
    setLoading(false);
  }
}

async function refreshContext() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith("https://leetcode.com/problems/")) {
      latestContext = null;
      renderContext(null);
      return null;
    }

    latestContext = await getContextFromTab(tab.id);
    renderContext(latestContext);
    return latestContext;
  } catch {
    latestContext = null;
    renderContext(null);
    return null;
  }
}

async function resetSession() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  await sendMessageToTab(tab.id, { type: "LEETCODE_POKI_RESET_SESSION" });
  await refreshContext();
  showResult("Session telemetry has been reset for this problem.");
}

async function changeApiKey() {
  await removeStorage("geminiKey");
  chrome.action.setPopup({ popup: extensionPagePath("popup.html") }, () => {
    window.location.href = extensionPagePath("popup.html");
  });
}

function renderContext(context) {
  if (!context) {
    problemTitle.textContent = "No LeetCode problem detected";
    statusText.textContent = "Open a problem page to enable tracking.";
    statsList.innerHTML = "";
    return;
  }

  const telemetry = context.telemetry;
  problemTitle.textContent = context.problem.title || "Current problem";
  statusText.textContent = context.language
    ? `${context.language} solution detected`
    : "Solution editor detected";

  statsList.innerHTML = "";
  [
    ["Total", formatDuration(telemetry.totalMs)],
    ["Typing", formatDuration(telemetry.typingMs)],
    ["Thinking", formatDuration(telemetry.thinkingMs)],
    ["Keys", String(telemetry.keystrokes)],
    ["Edits", String(telemetry.edits)],
    ["Speed", `${telemetry.codingSpeed} chars/min`],
  ].forEach(([label, value]) => {
    const item = document.createElement("li");
    item.innerHTML = `<span>${label}</span><strong>${value}</strong>`;
    statsList.appendChild(item);
  });
}

function buildPrompt(context, userPrompt) {
  const telemetry = context.telemetry;
  const snapshotSummary = telemetry.snapshots
    .map(
      (snapshot, index) =>
        `Snapshot ${index + 1}: ${formatDuration(snapshot.elapsedMs)}, ${snapshot.lineCount} lines, ${snapshot.charCount} chars\n${truncate(snapshot.code, 1200)}`
    )
    .join("\n\n");

  return [
    MODES[currentMode].instruction,
    "Use markdown with short headings and bullets.",
    "Do not invent facts that are not visible in the problem, code, or telemetry.",
    "",
    `Problem title: ${context.problem.title}`,
    `Problem URL: ${context.problem.url}`,
    `Language: ${context.language || "Unknown"}`,
    "",
    `Problem statement:\n${truncate(context.problem.statement, 8000)}`,
    "",
    `Current code:\n${truncate(context.code || "No code detected.", 8000)}`,
    "",
    "Session telemetry:",
    `Total time: ${formatDuration(telemetry.totalMs)}`,
    `Typing time: ${formatDuration(telemetry.typingMs)}`,
    `Thinking/idle time: ${formatDuration(telemetry.thinkingMs)}`,
    `Keystrokes: ${telemetry.keystrokes}`,
    `Estimated edits: ${telemetry.edits}`,
    `Coding speed: ${telemetry.codingSpeed} chars/min`,
    "",
    `Code snapshots:\n${snapshotSummary || "No snapshots yet."}`,
    "",
    `User request: ${userPrompt}`,
  ].join("\n");
}

function defaultPromptForMode() {
  if (currentMode === "report") return "Generate my full solving report.";
  if (currentMode === "interviewer") return "Interview me on this solution.";
  return "Give me a helpful hint.";
}

async function callGemini(apiKey, fullPrompt) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: fullPrompt }] }],
      }),
    }
  );

  const data = await response.json();
  if (!response.ok) {
    const message = data.error?.message || `HTTP ${response.status}`;
    throw new Error(message);
  }

  return data.candidates?.[0]?.content?.parts?.[0]?.text || "No response.";
}

function showResult(markdownText) {
  const html = window.marked?.parse?.(markdownText) || escapeHtml(markdownText);
  resultDiv.innerHTML = sanitizeHtml(html);
  resultDiv.classList.add("show");
}

function setLoading(isLoading, message = "") {
  askBtn.disabled = isLoading;
  askBtn.textContent = isLoading ? "Working..." : "Ask Poki";
  if (message) statusText.textContent = message;
}

function sendMessageToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function getContextFromTab(tabId) {
  try {
    return await sendMessageToTab(tabId, { type: "LEETCODE_POKI_GET_CONTEXT" });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [extensionPagePath("content.js")],
    });
    return sendMessageToTab(tabId, { type: "LEETCODE_POKI_GET_CONTEXT" });
  }
}

function getApiKey() {
  return getStorage(["geminiKey"]).then((data) => data.geminiKey);
}

function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.sync.get(keys, resolve));
}

function setStorage(value) {
  return new Promise((resolve) => chrome.storage.sync.set(value, resolve));
}

function removeStorage(key) {
  return new Promise((resolve) => chrome.storage.sync.remove(key, resolve));
}

function formatDuration(ms) {
  const totalSeconds = Math.max(Math.floor(ms / 1000), 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function sanitizeHtml(html) {
  const template = document.createElement("template");
  template.innerHTML = html;

  template.content.querySelectorAll("script, iframe, object, embed").forEach((node) => {
    node.remove();
  });

  template.content.querySelectorAll("*").forEach((node) => {
    Array.from(node.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      const unsafeLink =
        (name === "href" || name === "src") &&
        (value.startsWith("javascript:") || value.startsWith("data:"));

      if (name.startsWith("on") || unsafeLink) {
        node.removeAttribute(attribute.name);
      }
    });
  });

  return template.innerHTML;
}

function truncate(value, maxLength) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}\n...[truncated]`;
}

function extensionPagePath(fileName) {
  const parts = window.location.pathname.split("/").filter(Boolean);
  parts.pop();
  return `${parts.length ? `${parts.join("/")}/` : ""}${fileName}`;
}
