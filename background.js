const LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql";
const GITHUB_API_BASE = "https://api.github.com";
const MAX_SYNCED_IDS = 50;

const LANGUAGE_EXTENSIONS = {
  cpp: ".cpp",
  "c++": ".cpp",
  java: ".java",
  python: ".py",
  python3: ".py",
  pythondata: ".py",
  pandas: ".py",
  c: ".c",
  csharp: ".cs",
  "c#": ".cs",
  javascript: ".js",
  typescript: ".ts",
  php: ".php",
  swift: ".swift",
  kotlin: ".kt",
  dart: ".dart",
  golang: ".go",
  go: ".go",
  ruby: ".rb",
  scala: ".scala",
  rust: ".rs",
  racket: ".rkt",
  erlang: ".erl",
  elixir: ".ex",
  mysql: ".sql",
  mssql: ".sql",
  "ms sql server": ".sql",
  oraclesql: ".sql",
  oracle: ".sql",
  postgresql: ".sql",
  bash: ".sh",
  clojure: ".clj",
  haskell: ".hs",
  lua: ".lua",
  perl: ".pl",
  r: ".r",
};

const SUBMISSION_DETAILS_QUERY = `
  query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      code
      lang {
        name
        verboseName
      }
      question {
        questionFrontendId
        title
        titleSlug
        difficulty
      }
    }
  }
`;

const QUESTION_DETAILS_QUERY = `
  query questionData($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      title
      difficulty
    }
  }
`;

const inFlightSubmissions = new Set();

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["autoSync", "syncStatus"]);
  const updates = {};

  if (typeof existing.autoSync !== "boolean") {
    updates.autoSync = true;
  }
  if (!existing.syncStatus) {
    updates.syncStatus = {
      state: "idle",
      message: "Waiting for accepted submission",
      timestamp: Date.now(),
    };
  }

  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === "SUBMISSION_ACCEPTED") {
    handleAcceptedSubmission(String(message.submissionId || ""), message.csrfToken || "")
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => {
        console.error("[LC->GH] Sync failed:", error);
        sendResponse({ ok: false, error: error.message });
      });
    return true;
  }

  if (message.type === "TEST_GITHUB_CONNECTION") {
    testGitHubConnection()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});

async function setStatus(state, message, extra = {}) {
  await chrome.storage.local.set({
    syncStatus: {
      state,
      message,
      timestamp: Date.now(),
      ...extra,
    },
  });
}

function getFileExtension(lang) {
  const nameKey = (lang?.name || "").trim().toLowerCase();
  if (LANGUAGE_EXTENSIONS[nameKey]) {
    return LANGUAGE_EXTENSIONS[nameKey];
  }

  const verboseKey = (lang?.verboseName || "").trim().toLowerCase();
  if (LANGUAGE_EXTENSIONS[verboseKey]) {
    return LANGUAGE_EXTENSIONS[verboseKey];
  }

  return ".txt";
}

function toPascalCase(text) {
  const words = String(text || "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

function buildFileName(title, titleSlug, submissionId, lang) {
  const baseName =
    toPascalCase(title) ||
    toPascalCase(titleSlug) ||
    `Solution${submissionId}`;
  const extension = getFileExtension(lang);
  return `${baseName}${extension}`;
}

function encodeBase64Utf8(content) {
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function normalizeGitHubBase64(content) {
  return String(content || "").replace(/\s+/g, "");
}

function buildGitHubHeaders(token, hasBody = false) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

async function fetchLeetCodeGraphQL(query, variables, csrfToken) {
  const headers = {
    "Content-Type": "application/json",
  };
  if (csrfToken) {
    headers["x-csrftoken"] = csrfToken;
  }

  const response = await fetch(LEETCODE_GRAPHQL_URL, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    throw new Error(`LeetCode GraphQL returned HTTP ${response.status}. Make sure you are signed in.`);
  }

  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new Error(`LeetCode GraphQL error: ${payload.errors[0].message}`);
  }

  return payload.data;
}

async function fetchSubmissionDetails(submissionId, csrfToken) {
  const numericId = Number(submissionId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw new Error(`Invalid submission ID: ${submissionId}`);
  }

  const data = await fetchLeetCodeGraphQL(
    SUBMISSION_DETAILS_QUERY,
    { submissionId: numericId },
    csrfToken
  );

  const details = data?.submissionDetails;
  if (!details) {
    throw new Error("LeetCode returned empty submission details. Confirm you are logged in.");
  }

  let title = details.question?.title || "";
  let difficulty = details.question?.difficulty || "";
  const titleSlug = details.question?.titleSlug || "";

  if ((!title || !difficulty) && titleSlug) {
    const fallback = await fetchLeetCodeGraphQL(
      QUESTION_DETAILS_QUERY,
      { titleSlug },
      csrfToken
    );
    title = title || fallback?.question?.title || "";
    difficulty = difficulty || fallback?.question?.difficulty || "";
  }

  if (typeof details.code !== "string" || details.code.length === 0) {
    throw new Error("Submission code was empty.");
  }
  if (!title) {
    throw new Error("Could not resolve problem title from LeetCode.");
  }

  return {
    code: details.code,
    lang: details.lang || {},
    title,
    titleSlug,
    difficulty: difficulty || "Unknown",
  };
}

async function getExistingFile(owner, repo, filePath, token) {
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeURIComponent(filePath)}`;

  const response = await fetch(url, {
    method: "GET",
    headers: buildGitHubHeaders(token),
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const detail = errorData.message || `HTTP ${response.status}`;
    throw new Error(`GitHub lookup failed (${detail}).`);
  }

  const data = await response.json();
  return {
    sha: data.sha || null,
    content: data.content || "",
  };
}

async function putFileToGitHub({
  owner,
  repo,
  filePath,
  token,
  encodedContent,
  commitMessage,
  sha,
}) {
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeURIComponent(filePath)}`;

  const body = {
    message: commitMessage,
    content: encodedContent,
  };
  if (sha) {
    body.sha = sha;
  }

  const response = await fetch(url, {
    method: "PUT",
    headers: buildGitHubHeaders(token, true),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const detail = errorData.message || `HTTP ${response.status}`;
    if (response.status === 404) {
      throw new Error(
        `GitHub repository ${owner}/${repo} not found or token lacks Contents write access.`
      );
    }
    throw new Error(`GitHub commit failed (${detail}).`);
  }

  return response.json();
}

async function recordSyncedSubmission(submissionId) {
  const data = await chrome.storage.local.get("syncedSubmissionIds");
  const list = Array.isArray(data.syncedSubmissionIds)
    ? data.syncedSubmissionIds
    : [];

  if (!list.includes(submissionId)) {
    list.push(submissionId);
    const trimmed = list.slice(-MAX_SYNCED_IDS);
    await chrome.storage.local.set({ syncedSubmissionIds: trimmed });
  }
}

async function handleAcceptedSubmission(submissionId, csrfToken) {
  if (!submissionId || inFlightSubmissions.has(submissionId)) {
    return { skipped: true, reason: "already_in_flight" };
  }

  const config = await chrome.storage.local.get([
    "githubUsername",
    "githubRepo",
    "githubToken",
    "autoSync",
    "syncedSubmissionIds",
  ]);

  if (config.autoSync === false) {
    await setStatus("paused", "Auto-sync is paused");
    return { skipped: true, reason: "paused" };
  }

  const syncedIds = Array.isArray(config.syncedSubmissionIds)
    ? config.syncedSubmissionIds
    : [];
  if (syncedIds.includes(submissionId)) {
    return { skipped: true, reason: "already_synced" };
  }

  const owner = (config.githubUsername || "").trim();
  const repo = (config.githubRepo || "").trim();
  const token = (config.githubToken || "").trim();

  if (!owner || !repo || !token) {
    await setStatus("error", "Configure GitHub username, repo, and PAT in popup");
    throw new Error("Missing GitHub configuration.");
  }

  inFlightSubmissions.add(submissionId);

  try {
    await setStatus("syncing", `Fetching submission #${submissionId}...`);

    const submission = await fetchSubmissionDetails(submissionId, csrfToken);
    const filePath = buildFileName(
      submission.title,
      submission.titleSlug,
      submissionId,
      submission.lang
    );
    const commitMessage = `feat: solve ${submission.title} (${submission.difficulty})`;
    const encodedContent = encodeBase64Utf8(submission.code);

    await setStatus("syncing", `Syncing ${filePath}...`, { file: filePath });

    const existing = await getExistingFile(owner, repo, filePath, token);
    if (
      existing &&
      normalizeGitHubBase64(existing.content) === encodedContent
    ) {
      await recordSyncedSubmission(submissionId);
      await setStatus("success", `Already up to date: ${filePath}`, {
        file: filePath,
      });
      return { skipped: true, reason: "unchanged", filePath };
    }

    const result = await putFileToGitHub({
      owner,
      repo,
      filePath,
      token,
      encodedContent,
      commitMessage,
      sha: existing?.sha || null,
    });

    await recordSyncedSubmission(submissionId);

    const actionVerb = existing ? "Updated" : "Committed";
    await setStatus("success", `${actionVerb} ${filePath}`, {
      file: filePath,
      commitUrl: result?.commit?.html_url || "",
    });

    return { filePath, commitMessage, commitUrl: result?.commit?.html_url || "" };
  } catch (error) {
    await setStatus("error", error.message || "Failed to sync submission");
    throw error;
  } finally {
    inFlightSubmissions.delete(submissionId);
  }
}

async function testGitHubConnection() {
  const config = await chrome.storage.local.get([
    "githubUsername",
    "githubRepo",
    "githubToken",
  ]);

  const owner = (config.githubUsername || "").trim();
  const repo = (config.githubRepo || "").trim();
  const token = (config.githubToken || "").trim();

  if (!owner || !repo || !token) {
    throw new Error("Enter username, repository name, and PAT first.");
  }

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: buildGitHubHeaders(token),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const detail = errorData.message || `HTTP ${response.status}`;
    if (response.status === 404) {
      throw new Error(`Repo ${owner}/${repo} not found or inaccessible with this PAT.`);
    }
    if (response.status === 401) {
      throw new Error("Invalid or expired GitHub token.");
    }
    throw new Error(`GitHub check failed (${detail}).`);
  }

  const repoData = await response.json();
  const message = `Connected to ${repoData.full_name}`;
  await setStatus("success", message);
  return { fullName: repoData.full_name, private: Boolean(repoData.private) };
}
