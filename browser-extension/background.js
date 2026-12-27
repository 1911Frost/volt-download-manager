const NATIVE_HOST = "com.voltdm.native";

let enabled = true;
const handledIds = new Set();

chrome.storage.local.get(["enabled"], (res) => {
  if (typeof res.enabled === "boolean") enabled = res.enabled;
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.enabled) enabled = changes.enabled.newValue;
});

function sendToVoltDM(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(NATIVE_HOST, payload, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ status: "offline", error: chrome.runtime.lastError.message });
      } else {
        resolve(response || { status: "ok" });
      }
    });
  });
}

// Keep VoltDM titlebar indicator green reliably across MV3 service worker sleep cycles
function ensureHeartbeatAlarm() {
  chrome.alarms.create("voltdm-ping", { periodInMinutes: 0.25 });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureHeartbeatAlarm();
  sendToVoltDM({ type: "ping" });
});

chrome.runtime.onStartup.addListener(() => {
  ensureHeartbeatAlarm();
  sendToVoltDM({ type: "ping" });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "voltdm-ping") {
    sendToVoltDM({ type: "ping" });
  }
});

ensureHeartbeatAlarm();
sendToVoltDM({ type: "ping" });

async function interceptDownload(downloadItem, suggestedFilename) {
  if (!enabled) return false;
  if (handledIds.has(downloadItem.id)) return false;

  const url = downloadItem.finalUrl || downloadItem.url;
  if (!url || !/^https?:\/\//i.test(url)) return false;

  handledIds.add(downloadItem.id);
  setTimeout(() => handledIds.delete(downloadItem.id), 30000);

  try {
    await chrome.downloads.pause(downloadItem.id);
  } catch (_) {}

  const rawName =
    suggestedFilename ||
    downloadItem.filename ||
    url.split("?")[0].split("/").pop() ||
    "download.bin";
  const filename = rawName.split(/[\\/]/).pop() || "download.bin";

  let cookieHeader = "";
  try {
    const cookies = await chrome.cookies.getAll({ url });
    cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch (_) {}

  const res = await sendToVoltDM({
    url,
    filename,
    referrer: downloadItem.referrer || null,
    user_agent: navigator.userAgent,
    cookies: cookieHeader || null,
    file_size: downloadItem.fileSize > 0 ? downloadItem.fileSize : null,
    browser: "Chromium",
  });

  if (res && res.status === "captured") {
    try {
      await chrome.downloads.cancel(downloadItem.id);
      await chrome.downloads.erase({ id: downloadItem.id });
    } catch (_) {}
    return true;
  } else {
    try {
      await chrome.downloads.resume(downloadItem.id);
    } catch (_) {}
    return false;
  }
}

// Capture ALL HTTP/HTTPS downloads as soon as the browser resolves the filename
chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
  if (!enabled) {
    suggest();
    return;
  }

  const url = downloadItem.finalUrl || downloadItem.url;
  if (!url || !/^https?:\/\//i.test(url)) {
    suggest();
    return;
  }

  interceptDownload(downloadItem, downloadItem.filename).finally(() => {
    try {
      suggest();
    } catch (_) {}
  });

  return true;
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "check_status") {
    sendToVoltDM({ type: "ping" }).then(sendResponse);
    return true;
  }
  if (msg.type === "media_capture" && msg.url) {
    sendToVoltDM({
      type: "media_capture",
      url: msg.url,
      title: msg.title || null,
      preset: msg.preset || null,
    }).then(sendResponse);
    return true;
  }
});
