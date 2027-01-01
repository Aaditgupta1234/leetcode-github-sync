# LeetCode to GitHub Sync

A Manifest V3 Chrome extension that automatically commits accepted LeetCode submissions directly to your GitHub repository.

## Features

- Detects accepted submissions by intercepting `/submissions/detail/<id>/check/` in the page's main world (`state === "SUCCESS"` and `status_msg === "Accepted"`).
- Fetches the submission code, language, problem title, and difficulty from LeetCode's GraphQL API (`https://leetcode.com/graphql`).
- Saves solutions flat at the repository root in PascalCase with the language extension (for example, `FirstBadVersion.java`, `TwoSum.py`, `LRUCache.cpp`).
- Checks whether the file already exists via the GitHub REST API (`GET /repos/{owner}/{repo}/contents/{path}`) to retrieve its `sha` when updating and skips redundant commits if the content is unchanged.
- Commits via `PUT /repos/{owner}/{repo}/contents/{path}` using the message format:
  `feat: solve <Title> (<Difficulty>)`
- Stores GitHub username, repository name, and Fine-Grained PAT locally in `chrome.storage.local`.
- Popup includes an auto-sync toggle, live status indicator with commit link, show/hide token toggle, and a repository verification button.

## Project Structure

```text
├── manifest.json       # MV3 extension manifest
├── injected.js         # Main-world fetch interceptor for submission check responses
├── content.js          # Isolated-world bridge forwarding accepted submissions to background
├── background.js       # Service worker calling LeetCode GraphQL & GitHub REST APIs
├── popup/
│   ├── popup.html      # Extension popup UI
│   ├── popup.css       # Popup styling
│   └── popup.js        # Settings storage, toggle, verification, and status listener
├── .gitignore
└── README.md
```

## Setup

### 1. Create a GitHub Fine-Grained Personal Access Token

1. Go to GitHub **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens**.
2. Click **Generate new token**.
3. Under **Repository access**, select **Only select repositories** and choose your LeetCode solutions repo.
4. Under **Repository permissions**, set **Contents** to **Read and write**.
5. Generate and copy the token (`github_pat_...`).

### 2. Load the Extension in Chrome

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder.

### 3. Configure the Popup

1. Click the extension icon in Chrome's toolbar.
2. Enter your **GitHub Username**, **Repository Name**, and **Fine-Grained PAT**.
3. Click **Save Settings** (or **Verify Repo** to save and confirm access).
4. Keep the **Auto-sync** toggle enabled.

## How It Works

1. `injected.js` runs in `MAIN` world at `document_start` and wraps `window.fetch` to inspect responses matching `/submissions/detail/<id>/check/`.
2. When `state === "SUCCESS"` and `status_msg === "Accepted"`, it sends `{ source: "leetcode-git-sync", type: "SUBMISSION_ACCEPTED", submissionId }` via `window.postMessage`.
3. `content.js` validates the message and forwards it (along with the `csrftoken` cookie if available) to `background.js` using `chrome.runtime.sendMessage`.
4. `background.js` checks that auto-sync is enabled, queries `https://leetcode.com/graphql` for `submissionDetails`, builds the PascalCase filename at repo root, encodes code safely as UTF-8 Base64, calls `GET` on GitHub Contents API for an existing `sha`, and commits via `PUT`.

## Supported File Extensions

| Language | Extension |
| --- | --- |
| C++ | `.cpp` |
| Java | `.java` |
| Python / Python3 / Pandas | `.py` |
| C | `.c` |
| C# | `.cs` |
| JavaScript | `.js` |
| TypeScript | `.ts` |
| Go | `.go` |
| Rust | `.rs` |
| Swift | `.swift` |
| Kotlin | `.kt` |
| Dart | `.dart` |
| PHP | `.php` |
| Ruby | `.rb` |
| Scala | `.scala` |
| SQL (MySQL / MS SQL / Oracle / PostgreSQL) | `.sql` |
| Bash | `.sh` |
| Racket / Erlang / Elixir / Clojure / Haskell / Lua / Perl / R | `.rkt` / `.erl` / `.ex` / `.clj` / `.hs` / `.lua` / `.pl` / `.r` |

Unknown languages fall back to `.txt`.

## Troubleshooting

- **LeetCode GraphQL error / empty submission details**: Ensure you are signed in to `leetcode.com` in the same Chrome profile.
- **404 on GitHub API**: Verify the repository name and confirm the Fine-Grained PAT includes the repository and has **Contents: Read and write** permission.
- **Inspect logs**: Open `chrome://extensions/` and click **Service worker** under this extension to view `[LC->GH]` logs.
