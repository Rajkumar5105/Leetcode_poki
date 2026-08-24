const apiInput = document.getElementById("input");
const startButton = document.querySelector(".Start");
const message = document.getElementById("message");

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.sync.get("geminiKey", (data) => {
    if (data.geminiKey) {
      openDashboard();
    }
  });
});

startButton.addEventListener("click", saveApiKey);

apiInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") saveApiKey();
});

function saveApiKey() {
  const key = apiInput.value.trim().replace(/\s+/g, "");

  if (!key) {
    showMessage("Please enter your Gemini API key.");
    return;
  }

  startButton.disabled = true;
  chrome.storage.sync.set({ geminiKey: key }, () => {
    chrome.action.setPopup({ popup: extensionPagePath("dashboard.html") }, openDashboard);
  });
}

function openDashboard() {
  window.location.href = extensionPagePath("dashboard.html");
}

function showMessage(text) {
  message.textContent = text;
  message.classList.add("show");
}

function extensionPagePath(fileName) {
  const parts = window.location.pathname.split("/").filter(Boolean);
  parts.pop();
  return `${parts.length ? `${parts.join("/")}/` : ""}${fileName}`;
}
