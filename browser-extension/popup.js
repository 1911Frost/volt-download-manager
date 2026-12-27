const dot = document.getElementById("dot");
const statusText = document.getElementById("statusText");
const toggle = document.getElementById("toggleCapture");
const toggleVideoBtn = document.getElementById("toggleVideoBtn");

chrome.storage.local.get(["enabled", "videoButtonEnabled"], (res) => {
  toggle.checked = typeof res.enabled === "boolean" ? res.enabled : true;
  toggleVideoBtn.checked =
    typeof res.videoButtonEnabled === "boolean" ? res.videoButtonEnabled : true;
});

toggle.addEventListener("change", () => {
  chrome.storage.local.set({ enabled: toggle.checked });
});

toggleVideoBtn.addEventListener("change", () => {
  chrome.storage.local.set({ videoButtonEnabled: toggleVideoBtn.checked });
});

chrome.runtime.sendMessage({ type: "check_status" }, (res) => {
  if (res && res.status === "ok") {
    dot.classList.add("online");
    statusText.textContent = "Connected to VoltDM";
  } else {
    dot.classList.remove("online");
    statusText.textContent = "VoltDM app offline";
  }
});
