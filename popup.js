"use strict";

const globalToggle = document.getElementById("globalToggle");
const siteToggle = document.getElementById("siteToggle");
const siteRow = document.getElementById("siteRow");
const siteHostEl = document.getElementById("siteHost");
const statusPill = document.getElementById("statusPill");
const forcePasteBtn = document.getElementById("forcePasteBtn");
const feedbackEl = document.getElementById("feedback");

let currentHost = "";
let state = {
  globalEnabled: true,
  disabledHosts: [],
};

function render() {
  globalToggle.checked = state.globalEnabled;

  const siteAllowed =
    Boolean(currentHost) && !state.disabledHosts.includes(currentHost);
  const effectiveOn = state.globalEnabled && (!currentHost || siteAllowed);

  if (currentHost) {
    siteHostEl.textContent = currentHost;
    siteToggle.checked = siteAllowed;
    siteToggle.disabled = !state.globalEnabled;
    siteRow.classList.toggle("disabled", !state.globalEnabled);
  } else {
    siteHostEl.textContent = "Not available on this page";
    siteToggle.checked = false;
    siteToggle.disabled = true;
    siteRow.classList.add("disabled");
  }

  statusPill.textContent = effectiveOn ? "Active" : "Paused";
  statusPill.classList.toggle("pill-on", effectiveOn);
  statusPill.classList.toggle("pill-off", !effectiveOn);
}

async function init() {
  const [stored, tabs] = await Promise.all([
    browser.storage.local.get({ globalEnabled: true, disabledHosts: [] }),
    browser.tabs.query({ active: true, currentWindow: true }),
  ]);

  state.globalEnabled = Boolean(stored.globalEnabled);
  state.disabledHosts = Array.isArray(stored.disabledHosts)
    ? stored.disabledHosts.map((h) => String(h).toLowerCase())
    : [];

  const activeTab = tabs && tabs[0];
  if (activeTab && activeTab.url) {
    try {
      const url = new URL(activeTab.url);
      if (url.protocol === "http:" || url.protocol === "https:") {
        currentHost = url.hostname.toLowerCase();
      }
    } catch {
      currentHost = "";
    }
  }

  render();
}

globalToggle.addEventListener("change", async () => {
  state.globalEnabled = globalToggle.checked;
  await browser.storage.local.set({ globalEnabled: state.globalEnabled });
  render();
});

siteToggle.addEventListener("change", async () => {
  if (!currentHost) return;
  const set = new Set(state.disabledHosts);
  if (siteToggle.checked) {
    set.delete(currentHost);
  } else {
    set.add(currentHost);
  }
  state.disabledHosts = Array.from(set);
  await browser.storage.local.set({ disabledHosts: state.disabledHosts });
  render();
});

forcePasteBtn.addEventListener("click", async () => {
  feedbackEl.textContent = "";
  try {
    const res = await browser.runtime.sendMessage({ type: "POPUP_FORCE_PASTE" });
    if (res && res.ok) {
      window.close();
    } else {
      feedbackEl.textContent = (res && res.error) || "Focus an input field first.";
    }
  } catch {
    feedbackEl.textContent = "Could not paste into this page.";
  }
});

init();
