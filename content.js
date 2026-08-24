const SESSION_KEY_PREFIX = "leetcode_poki_session:";
const SNAPSHOT_INTERVAL_MS = 15000;
const TYPING_BURST_MS = 5000;
const MAX_SNAPSHOTS = 30;

let session = createSession();
let lastCode = "";
let lastSnapshotAt = 0;

bootstrap();

function bootstrap() {
  restoreSession();
  refreshProblemMetadata();
  sampleCodeSnapshot(true);

  document.addEventListener("keydown", handleTypingActivity, true);
  document.addEventListener("input", handleEditActivity, true);
  document.addEventListener("paste", handleEditActivity, true);

  window.setInterval(() => {
    refreshProblemMetadata();
    sampleCodeSnapshot(false);
    persistSession();
  }, 5000);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "LEETCODE_POKI_GET_CONTEXT") {
      refreshProblemMetadata();
      sampleCodeSnapshot(false);
      sendResponse(buildContext());
      return false;
    }

    if (message?.type === "LEETCODE_POKI_RESET_SESSION") {
      session = createSession();
      lastCode = "";
      lastSnapshotAt = 0;
      refreshProblemMetadata();
      sampleCodeSnapshot(true);
      persistSession();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
}

function createSession() {
  return {
    startedAt: Date.now(),
    lastActivityAt: null,
    typingMs: 0,
    keystrokes: 0,
    edits: 0,
    snapshots: [],
    problemSlug: getProblemSlug(),
    problemTitle: "",
    problemText: "",
    language: "",
  };
}

function restoreSession() {
  try {
    const raw = window.sessionStorage.getItem(getSessionKey());
    if (!raw) return;

    const parsed = JSON.parse(raw);
    if (parsed?.problemSlug === getProblemSlug()) {
      session = {
        ...createSession(),
        ...parsed,
      };
      lastCode = parsed.snapshots?.at(-1)?.code || "";
      lastSnapshotAt = parsed.snapshots?.at(-1)?.timestamp || 0;
    }
  } catch {
    session = createSession();
  }
}

function persistSession() {
  try {
    window.sessionStorage.setItem(getSessionKey(), JSON.stringify(session));
  } catch {
    // Session telemetry is helpful, but the extension should still work if storage is full.
  }
}

function getSessionKey() {
  return `${SESSION_KEY_PREFIX}${getProblemSlug() || "unknown"}`;
}

function getProblemSlug() {
  const match = window.location.pathname.match(/\/problems\/([^/]+)/);
  return match?.[1] || "";
}

function refreshProblemMetadata() {
  const currentSlug = getProblemSlug();
  if (currentSlug && session.problemSlug && currentSlug !== session.problemSlug) {
    session = createSession();
    lastCode = "";
    lastSnapshotAt = 0;
  }

  session.problemSlug = currentSlug;
  session.problemTitle = extractProblemTitle();
  session.problemText = extractProblemText();
  session.language = extractLanguage();
}

function extractProblemTitle() {
  const selectors = [
    '[data-cy="question-title"]',
    'a[href^="/problems/"]',
    ".text-title-large",
    "h1",
  ];

  for (const selector of selectors) {
    const text = document.querySelector(selector)?.textContent?.trim();
    if (text) return text.replace(/\s+/g, " ");
  }

  const titlePrefix = document.title.split("-")[0]?.trim();
  return titlePrefix || "Current LeetCode problem";
}

function extractProblemText() {
  const selectors = [
    '[data-track-load="description_content"]',
    '[data-cy="question-content"]',
    ".question-content",
    ".elfjS",
  ];

  for (const selector of selectors) {
    const element = document.querySelector(selector);
    const text = normalizeText(element?.innerText || element?.textContent || "");
    if (text.length > 80) return text;
  }

  const fallback = Array.from(document.querySelectorAll("p, pre, li"))
    .map((element) => element.innerText || element.textContent || "")
    .map(normalizeText)
    .filter(Boolean)
    .slice(0, 40)
    .join("\n");

  return fallback || "Problem statement was not detected on the page.";
}

function extractLanguage() {
  const candidates = [
    '[data-cy="lang-select"]',
    'button[aria-haspopup="listbox"]',
    ".ant-select-selection-item",
  ];

  for (const selector of candidates) {
    const text = document.querySelector(selector)?.textContent?.trim();
    if (text && text.length < 30) return text;
  }

  return "";
}

function extractCode() {
  const monacoLines = Array.from(document.querySelectorAll(".view-line"));
  if (monacoLines.length) {
    return monacoLines.map((line) => line.innerText).join("\n").trimEnd();
  }

  const textAreaCode = document.querySelector("textarea")?.value;
  if (textAreaCode) return textAreaCode.trimEnd();

  const codeMirrorLines = Array.from(document.querySelectorAll(".CodeMirror-line"));
  if (codeMirrorLines.length) {
    return codeMirrorLines.map((line) => line.innerText).join("\n").trimEnd();
  }

  return "";
}

function handleTypingActivity(event) {
  const target = event.target;
  if (!isEditorEventTarget(target)) return;

  const now = Date.now();
  if (session.lastActivityAt) {
    const delta = now - session.lastActivityAt;
    if (delta <= TYPING_BURST_MS) {
      session.typingMs += delta;
    }
  }

  session.keystrokes += 1;
  session.lastActivityAt = now;
  sampleCodeSnapshot(false);
}

function handleEditActivity(event) {
  if (!isEditorEventTarget(event.target)) return;
  session.edits += 1;
  session.lastActivityAt = Date.now();
  sampleCodeSnapshot(false);
}

function isEditorEventTarget(target) {
  if (!(target instanceof Element)) return false;

  return Boolean(
    target.closest(".monaco-editor") ||
      target.closest(".CodeMirror") ||
      target.matches("textarea") ||
      target.getAttribute("contenteditable") === "true"
  );
}

function sampleCodeSnapshot(force) {
  const now = Date.now();
  const code = extractCode();
  if (!code) return;

  const codeChanged = code !== lastCode;
  const intervalPassed = now - lastSnapshotAt >= SNAPSHOT_INTERVAL_MS;
  if (!force && (!codeChanged || !intervalPassed)) return;

  session.snapshots.push({
    timestamp: now,
    elapsedMs: now - session.startedAt,
    code,
  });

  if (session.snapshots.length > MAX_SNAPSHOTS) {
    session.snapshots.shift();
  }

  if (codeChanged && lastCode) {
    session.edits += estimateEditDistance(lastCode, code);
  }

  lastCode = code;
  lastSnapshotAt = now;
  persistSession();
}

function estimateEditDistance(previousCode, currentCode) {
  const previousLines = previousCode.split("\n");
  const currentLines = currentCode.split("\n");
  const maxLength = Math.max(previousLines.length, currentLines.length);
  let changedLines = 0;

  for (let index = 0; index < maxLength; index += 1) {
    if (previousLines[index] !== currentLines[index]) changedLines += 1;
  }

  return changedLines;
}

function buildContext() {
  const now = Date.now();
  const totalMs = now - session.startedAt;
  const typingMs = Math.min(session.typingMs, totalMs);
  const thinkingMs = Math.max(totalMs - typingMs, 0);
  const currentCode = extractCode();

  return {
    problem: {
      slug: session.problemSlug,
      title: session.problemTitle,
      statement: session.problemText,
      url: window.location.href,
    },
    code: currentCode,
    language: session.language,
    telemetry: {
      totalMs,
      typingMs,
      thinkingMs,
      keystrokes: session.keystrokes,
      edits: session.edits,
      codingSpeed: calculateCodingSpeed(currentCode, totalMs),
      snapshots: session.snapshots.map(({ timestamp, elapsedMs, code }) => ({
        timestamp,
        elapsedMs,
        lineCount: code.split("\n").length,
        charCount: code.length,
        code,
      })),
    },
  };
}

function calculateCodingSpeed(code, totalMs) {
  const minutes = Math.max(totalMs / 60000, 1 / 60);
  return Math.round((code.length / minutes) * 10) / 10;
}

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}
