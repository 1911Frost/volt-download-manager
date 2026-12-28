// VoltDM Floating Video & Audio Downloader (Shadow DOM — 100% optional, live toggle via extension popup)
(() => {
  if (window.__voltdmFloatingInjected) return;
  window.__voltdmFloatingInjected = true;

  let buttonEnabled = true;
  let hiddenOnThisUrl = null;
  let hostEl = null;
  let menuOpen = false;

  const VIDEO_PRESETS = [
    { id: "best_mp4", label: "Best Quality", tag: "4K / MP4" },
    { id: "1080p", label: "Full HD", tag: "1080p" },
    { id: "720p", label: "HD", tag: "720p" },
    { id: "480p", label: "Standard", tag: "480p" },
  ];

  const AUDIO_PRESETS = [
    { id: "mp3_320", label: "MP3 Audio", tag: "320 kbps" },
    { id: "mp3_192", label: "MP3 Audio", tag: "192 kbps" },
    { id: "m4a", label: "M4A Audio", tag: "Original" },
  ];

  function removeWidget() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    menuOpen = false;
  }

  function findLargeVideo() {
    const videos = document.querySelectorAll("video");
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width >= 240 && rect.height >= 140 && rect.bottom > 0 && rect.top < window.innerHeight) {
        const area = rect.width * rect.height;
        if (area > bestArea) {
          bestArea = area;
          best = v;
        }
      }
    }
    return best;
  }

  function createWidget() {
    hostEl = document.createElement("div");
    hostEl.id = "voltdm-floating-host";
    hostEl.style.cssText = "position:fixed;top:72px;right:18px;z-index:2147483647;font-size:12px;";
    const shadow = hostEl.attachShadow({ mode: "open" });

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Inter", "Segoe UI", system-ui, sans-serif; }
        .wrap { position: relative; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; user-select: none; }
        .pill {
          display: inline-flex; align-items: center; gap: 7px;
          height: 32px; padding: 0 8px 0 6px;
          border-radius: 8px;
          background: rgba(16, 19, 26, 0.94);
          color: #eef2f6;
          border: 1px solid rgba(255,255,255,0.14);
          box-shadow: 0 8px 24px rgba(0,0,0,0.42);
          backdrop-filter: blur(10px);
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .pill:hover { border-color: #38bdf8; background: rgba(20, 24, 33, 0.98); }
        .logo {
          width: 20px; height: 20px; border-radius: 5px;
          background: #000000; color: #ffffff;
          display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .label { font-size: 12px; font-weight: 600; letter-spacing: -0.01em; }
        .chev { opacity: 0.7; font-size: 10px; transition: transform 0.15s ease; }
        .chev.open { transform: rotate(180deg); }
        .close {
          width: 18px; height: 18px; border-radius: 4px;
          display: inline-flex; align-items: center; justify-content: center;
          color: #94a3b8; font-size: 14px; line-height: 1; margin-left: 2px;
        }
        .close:hover { background: rgba(255,255,255,0.1); color: #fff; }
        .menu {
          display: none; width: 230px; padding: 6px;
          border-radius: 10px;
          background: #141821;
          border: 1px solid #2b3242;
          box-shadow: 0 14px 36px rgba(0,0,0,0.55);
          color: #eef2f6;
        }
        .menu.open { display: flex; flex-direction: column; gap: 2px; }
        .sec {
          font-size: 10px; font-weight: 700; letter-spacing: 0.06em;
          text-transform: uppercase; color: #7c879b; padding: 5px 8px 3px;
        }
        .opt {
          width: 100%; border: none; background: transparent; color: #eef2f6;
          padding: 7px 8px; border-radius: 6px; cursor: pointer;
          display: flex; align-items: center; justify-content: space-between;
          font-size: 12px; font-weight: 500; text-align: left;
          transition: background 0.12s ease;
        }
        .opt:hover { background: #1f2636; }
        .tag {
          font-family: ui-monospace, monospace; font-size: 10.5px;
          color: #38bdf8; background: rgba(56,189,248,0.12);
          padding: 1px 6px; border-radius: 4px;
        }
        .tag.audio { color: #f472b6; background: rgba(244,114,182,0.12); }
        .divider { height: 1px; background: #262d3d; margin: 4px 2px; }
        .toast {
          display: none; padding: 6px 10px; border-radius: 6px;
          background: #141821; border: 1px solid #2b3242;
          color: #eef2f6; font-size: 11px; font-weight: 500;
          box-shadow: 0 6px 18px rgba(0,0,0,0.4);
        }
        .toast.show { display: block; }
        .toast.ok { border-color: #10b981; color: #34d399; }
        .toast.err { border-color: #ef4444; color: #f87171; }
      </style>
      <div class="wrap">
        <div class="pill" id="pillBtn" title="Download video or audio with VoltDM">
          <span class="logo">
            <svg viewBox="80 80 352 352" width="15" height="15">
              <rect x="181" y="114" width="26" height="42" rx="7" fill="currentColor"/>
              <rect x="243" y="114" width="26" height="82" rx="7" fill="currentColor"/>
              <rect x="305" y="114" width="26" height="102" rx="7" fill="currentColor"/>
              <path d="M 194 184 L 194 286 L 140 286 L 256 396 L 372 286 L 318 286 L 318 244" fill="none" stroke="currentColor" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M 256 224 L 256 392" fill="none" stroke="currentColor" stroke-width="26" stroke-linecap="round"/>
            </svg>
          </span>
          <span class="label">VoltDM</span>
          <span class="chev" id="chev">▾</span>
          <span class="close" id="closeBtn" title="Hide on this page">×</span>
        </div>

        <div class="menu" id="menu">
          <div class="sec">Video (MP4)</div>
          ${VIDEO_PRESETS.map(
            (p) => `<button class="opt" data-preset="${p.id}"><span>${p.label}</span><span class="tag">${p.tag}</span></button>`
          ).join("")}
          <div class="divider"></div>
          <div class="sec">Audio</div>
          ${AUDIO_PRESETS.map(
            (p) => `<button class="opt" data-preset="${p.id}"><span>${p.label}</span><span class="tag audio">${p.tag}</span></button>`
          ).join("")}
        </div>

        <div class="toast" id="toast"></div>
      </div>
    `;

    const pillBtn = shadow.getElementById("pillBtn");
    const closeBtn = shadow.getElementById("closeBtn");
    const menu = shadow.getElementById("menu");
    const chev = shadow.getElementById("chev");
    const toast = shadow.getElementById("toast");

    function showToast(msg, kind) {
      toast.textContent = msg;
      toast.className = `toast show ${kind || ""}`;
      setTimeout(() => {
        toast.className = "toast";
      }, 2600);
    }

    pillBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      menu.classList.toggle("open", menuOpen);
      chev.classList.toggle("open", menuOpen);
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hiddenOnThisUrl = window.location.href;
      removeWidget();
    });

    shadow.querySelectorAll(".opt").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const preset = btn.getAttribute("data-preset");
        menuOpen = false;
        menu.classList.remove("open");
        chev.classList.remove("open");
        showToast("Sending to VoltDM...", "");

        chrome.runtime.sendMessage(
          {
            type: "media_capture",
            url: window.location.href,
            title: document.title,
            preset,
          },
          (res) => {
            if (chrome.runtime.lastError || !res) {
              showToast("VoltDM app offline", "err");
            } else if (res.status === "captured") {
              showToast("Sent to VoltDM!", "ok");
            } else if (res.status === "disabled") {
              showToast("Video downloads disabled in Settings", "err");
            } else {
              showToast("VoltDM app offline", "err");
            }
          }
        );
      });
    });

    document.addEventListener("click", () => {
      if (menuOpen) {
        menuOpen = false;
        menu.classList.remove("open");
        chev.classList.remove("open");
      }
    });

    document.documentElement.appendChild(hostEl);
  }

  function updateWidget() {
    if (!buttonEnabled || hiddenOnThisUrl === window.location.href) {
      removeWidget();
      return;
    }
    const video = findLargeVideo();
    if (!video) {
      removeWidget();
      return;
    }
    if (!hostEl || !document.documentElement.contains(hostEl)) {
      createWidget();
    }
  }

  chrome.storage.local.get(["videoButtonEnabled"], (res) => {
    buttonEnabled = typeof res.videoButtonEnabled === "boolean" ? res.videoButtonEnabled : true;
    updateWidget();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.videoButtonEnabled) {
      buttonEnabled = Boolean(changes.videoButtonEnabled.newValue);
      updateWidget();
    }
  });

  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      updateWidget();
    }, 400);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
