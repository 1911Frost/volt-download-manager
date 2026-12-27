const dot = document.getElementById("dot");
const statusText = document.getElementById("statusText");
const toggle = document.getElementById("toggleCapture");

chrome.storage.local.get(["enabled"], (res) => {
  toggle.checked = typeof res.enabled === "boolean" ? res.enabled : true;
});

toggle.addEventListener("change", () => {
  chrome.storage.local.set({ enabled: toggle.checked });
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
