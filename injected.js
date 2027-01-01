(() => {
  if (window.__lcGitSyncPatched) {
    return;
  }
  window.__lcGitSyncPatched = true;

  const CHECK_URL_REGEX = /\/submissions\/detail\/(\d+)\/(?:v\d+\/)?check\/?(?:\?|$)/;
  const MESSAGE_SOURCE = "leetcode-git-sync";
  const seenSubmissionIds = new Set();
  const originalFetch = window.fetch;

  function extractUrl(input) {
    if (typeof input === "string") {
      return input;
    }
    if (input instanceof URL) {
      return input.href;
    }
    if (input && typeof input.url === "string") {
      return input.url;
    }
    return "";
  }

  function handleCheckResponse(urlMatch, response) {
    if (!response || !response.ok) {
      return;
    }

    response
      .clone()
      .json()
      .then((data) => {
        if (
          !data ||
          data.state !== "SUCCESS" ||
          data.status_msg !== "Accepted"
        ) {
          return;
        }

        const submissionId = data.submission_id
          ? String(data.submission_id)
          : urlMatch[1];

        if (!submissionId || seenSubmissionIds.has(submissionId)) {
          return;
        }

        seenSubmissionIds.add(submissionId);
        if (seenSubmissionIds.size > 100) {
          const oldest = seenSubmissionIds.values().next().value;
          seenSubmissionIds.delete(oldest);
        }

        window.postMessage(
          {
            source: MESSAGE_SOURCE,
            type: "SUBMISSION_ACCEPTED",
            submissionId,
          },
          window.location.origin
        );
      })
      .catch(() => {
        // Ignore non-JSON or aborted responses
      });
  }

  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);
    try {
      const url = extractUrl(args[0]);
      const match = CHECK_URL_REGEX.exec(url);
      if (match) {
        handleCheckResponse(match, response);
      }
    } catch {
      // Never interfere with the page's fetch behavior
    }
    return response;
  };
})();
