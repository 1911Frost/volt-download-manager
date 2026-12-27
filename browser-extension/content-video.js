// VoltDM Floating Video Button (100% optional, toggled live via extension popup)
(() => {
  let buttonEnabled = true;
  let hiddenOnThisPage = false;
  let btnEl = null;

  function removeButton() {
    if (btnEl && btnEl.parentNode) {
      btnEl.parentNode.removeChild(btnEl);
    }
    btnEl = null;
  }

  function findLargeVideo() {
    const videos = document.querySelectorAll("video");
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width >= 240 && rect.height >= 140) {
        return v;
      }
    }
    return null;
  }

  function updateFloatingButton() {
    if (!buttonEnabled || hiddenOnThisPage) {
      removeButton();
      return;
    }
    const video = findLargeVideo();
    if (!video) {
      removeButton();
      return;
    }

    if (!btnEl) {
      btnEl = document.createElement("div");
      btnEl.id = "voltdm-floating-video-btn";
      btnEl.style.cssText = [
        "position: fixed",
        "top: 76px",
        "right: 20px",
        "z-index: 2147483647",
        "display: flex",
        "align-items: center",
        "gap: 6px",
        "padding: 7px 12px",
        "border-radius: 999px",
        "background: rgba(15, 23, 42, 0.92)",
        "color: #f8fafc",
        "font-family: 'Segoe UI', system-ui, sans-serif",
        "font-size: 12px",
        "font-weight: 600",
        "box-shadow: 0 6px 20px rgba(0,0,0,0.35)",
        "border: 1px solid rgba(56, 189, 248, 0.45)",
        "backdrop-filter: blur(8px)",
        "cursor: pointer",
        "user-select: none",
      ].join(";");

      const dlSpan = document.createElement("span");
      dlSpan.textContent = "⚡ Download Video / MP3";
      dlSpan.addEventListener("click", (e) => {
        e.stopPropagation();
        chrome.runtime.sendMessage({
          type: "media_capture",
          url: window.location.href,
          title: document.title,
        });
      });

      const hideBtn = document.createElement("span");
      hideBtn.textContent = "×";
      hideBtn.title = "Hide on this page (disable permanently in VoltDM popup)";
      hideBtn.style.cssText =
        "margin-left: 4px; padding: 0 4px; opacity: 0.7; font-size: 14px; line-height: 1;";
      hideBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        hiddenOnThisPage = true;
        removeButton();
      });

      btnEl.appendChild(dlSpan);
      btnEl.appendChild(hideBtn);
      document.documentElement.appendChild(btnEl);
    }
  }

  chrome.storage.local.get(["videoButtonEnabled"], (res) => {
    buttonEnabled = typeof res.videoButtonEnabled === "boolean" ? res.videoButtonEnabled : true;
    updateFloatingButton();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.videoButtonEnabled) {
      buttonEnabled = Boolean(changes.videoButtonEnabled.newValue);
      updateFloatingButton();
    }
  });

  const observer = new MutationObserver(() => {
    updateFloatingButton();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
