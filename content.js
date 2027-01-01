(() => {
  const MESSAGE_SOURCE = "leetcode-git-sync";

  function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }

  window.addEventListener("message", (event) => {
    if (
      event.source !== window ||
      event.origin !== window.location.origin ||
      !event.data ||
      event.data.source !== MESSAGE_SOURCE ||
      event.data.type !== "SUBMISSION_ACCEPTED"
    ) {
      return;
    }

    const submissionId = String(event.data.submissionId || "");
    if (!/^\d+$/.test(submissionId)) {
      return;
    }

    const payload = {
      type: "SUBMISSION_ACCEPTED",
      submissionId,
      csrfToken: getCsrfToken(),
    };

    chrome.runtime.sendMessage(payload, () => {
      if (chrome.runtime.lastError) {
        console.warn(
          "[LC->GH] Could not reach background service worker:",
          chrome.runtime.lastError.message
        );
      }
    });
  });
})();
