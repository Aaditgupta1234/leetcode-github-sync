const STORAGE_KEYS = [
  "githubUsername",
  "githubRepo",
  "githubToken",
  "autoSync",
  "syncStatus",
];

const STATUS_LABELS = {
  idle: "Idle",
  syncing: "Syncing",
  success: "Synced",
  error: "Error",
  paused: "Paused",
};

const autoSyncToggle = document.getElementById("autoSyncToggle");
const statusCard = document.getElementById("statusCard");
const statusLabel = document.getElementById("statusLabel");
const statusTime = document.getElementById("statusTime");
const statusMessage = document.getElementById("statusMessage");
const statusLink = document.getElementById("statusLink");
const settingsForm = document.getElementById("settingsForm");
const usernameInput = document.getElementById("githubUsername");
const repoInput = document.getElementById("githubRepo");
const tokenInput = document.getElementById("githubToken");
const toggleTokenBtn = document.getElementById("toggleTokenBtn");
const saveBtn = document.getElementById("saveBtn");
const verifyBtn = document.getElementById("verifyBtn");

function formatTimestamp(timestamp) {
  if (!timestamp) {
    return "";
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function renderStatus(syncStatus, autoSync) {
  const effectiveStatus = syncStatus || {
    state: autoSync === false ? "paused" : "idle",
    message:
      autoSync === false
        ? "Auto-sync is paused"
        : "Waiting for accepted submission",
  };

  const state = STATUS_LABELS[effectiveStatus.state]
    ? effectiveStatus.state
    : "idle";

  statusCard.dataset.state = state;
  statusLabel.textContent = STATUS_LABELS[state];
  statusMessage.textContent = effectiveStatus.message || "";
  statusTime.textContent = formatTimestamp(effectiveStatus.timestamp);

  if (effectiveStatus.commitUrl) {
    statusLink.href = effectiveStatus.commitUrl;
    statusLink.hidden = false;
  } else {
    statusLink.hidden = true;
    statusLink.removeAttribute("href");
  }
}

function sanitizeRepoInput(value) {
  return value.trim().replace(/\.git$/i, "");
}

function sanitizeUsernameInput(value) {
  return value.trim().replace(/^@/, "");
}

async function saveSettings({ showFeedback = true } = {}) {
  const githubUsername = sanitizeUsernameInput(usernameInput.value);
  const githubRepo = sanitizeRepoInput(repoInput.value);
  const githubToken = tokenInput.value.trim();

  if (!githubUsername || !githubRepo || !githubToken) {
    renderStatus(
      {
        state: "error",
        message: "Please fill in username, repo name, and PAT.",
        timestamp: Date.now(),
      },
      autoSyncToggle.checked
    );
    return false;
  }

  usernameInput.value = githubUsername;
  repoInput.value = githubRepo;
  tokenInput.value = githubToken;

  const updates = {
    githubUsername,
    githubRepo,
    githubToken,
    autoSync: autoSyncToggle.checked,
  };

  if (showFeedback) {
    updates.syncStatus = {
      state: autoSyncToggle.checked ? "success" : "paused",
      message: autoSyncToggle.checked
        ? `Saved settings for ${githubUsername}/${githubRepo}`
        : "Settings saved (auto-sync paused)",
      timestamp: Date.now(),
    };
  }

  await chrome.storage.local.set(updates);
  return true;
}

async function init() {
  const data = await chrome.storage.local.get(STORAGE_KEYS);

  usernameInput.value = data.githubUsername || "";
  repoInput.value = data.githubRepo || "";
  tokenInput.value = data.githubToken || "";
  autoSyncToggle.checked = data.autoSync !== false;

  renderStatus(data.syncStatus, autoSyncToggle.checked);
}

autoSyncToggle.addEventListener("change", async () => {
  const enabled = autoSyncToggle.checked;
  await chrome.storage.local.set({
    autoSync: enabled,
    syncStatus: {
      state: enabled ? "idle" : "paused",
      message: enabled
        ? "Auto-sync enabled — waiting for submission"
        : "Auto-sync is paused",
      timestamp: Date.now(),
    },
  });
});

toggleTokenBtn.addEventListener("click", () => {
  const isHidden = tokenInput.type === "password";
  tokenInput.type = isHidden ? "text" : "password";
  toggleTokenBtn.textContent = isHidden ? "Hide" : "Show";
  toggleTokenBtn.setAttribute("aria-label", isHidden ? "Hide token" : "Show token");
});

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveBtn.disabled = true;
  try {
    await saveSettings({ showFeedback: true });
  } finally {
    saveBtn.disabled = false;
  }
});

verifyBtn.addEventListener("click", async () => {
  verifyBtn.disabled = true;
  saveBtn.disabled = true;

  try {
    const saved = await saveSettings({ showFeedback: false });
    if (!saved) {
      return;
    }

    renderStatus(
      {
        state: "syncing",
        message: "Verifying GitHub repository access...",
        timestamp: Date.now(),
      },
      autoSyncToggle.checked
    );

    const response = await chrome.runtime.sendMessage({
      type: "TEST_GITHUB_CONNECTION",
    });

    if (!response || !response.ok) {
      const errorMessage =
        response?.error || "Could not verify repository connection.";
      await chrome.storage.local.set({
        syncStatus: {
          state: "error",
          message: errorMessage,
          timestamp: Date.now(),
        },
      });
    }
  } catch (error) {
    renderStatus(
      {
        state: "error",
        message: error.message || "Verification failed.",
        timestamp: Date.now(),
      },
      autoSyncToggle.checked
    );
  } finally {
    verifyBtn.disabled = false;
    saveBtn.disabled = false;
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  if (changes.autoSync) {
    autoSyncToggle.checked = changes.autoSync.newValue !== false;
  }
  if (changes.syncStatus) {
    renderStatus(changes.syncStatus.newValue, autoSyncToggle.checked);
  }
});

init();
