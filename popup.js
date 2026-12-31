"use strict";

const globalToggle = document.getElementById("globalToggle");
const siteToggle = document.getElementById("siteToggle");
const siteRow = document.getElementById("siteRow");
const siteHostEl = document.getElementById("siteHost");
const statusPill = document.getElementById("statusPill");
const forcePasteBtn = document.getElementById("forcePasteBtn");
const feedbackEl = document.getElementById("feedback");
const bannerEl = document.getElementById("banner");
const bannerTextEl = document.getElementById("bannerText");
const bannerBtnEl = document.getElementById("bannerBtn");
const shortcutLabelEl = document.getElementById("shortcutLabel");

let activeTabId = null;
let currentProtocol = "";
let currentHost = "";
let hasHostPerm = true;
let tabScriptActive = false;
let bannerAction = null;

let state = {
  globalEnabled: true,
  disabledHosts: [],
};

function setBanner(text, btnLabel = null, onClick = null) {
  if (!text) {
    bannerEl.classList.add("hidden");
    bannerBtnEl.classList.add("hidden");
    bannerAction = null;
    return;
  }
  bannerTextEl.textContent = text;
  bannerEl.classList.remove("hidden");
  if (btnLabel && onClick) {
    bannerBtnEl.textContent = btnLabel;
    bannerBtnEl.classList.remove("hidden");
    bannerAction = onClick;
  } else {
    bannerBtnEl.classList.add("hidden");
    bannerAction = null;
  }
}

function setPill(label, variant) {
  statusPill.textContent = label;
  statusPill.classList.remove("pill-on", "pill-off", "pill-warn");
  statusPill.classList.add(`pill-${variant}`);
}

function render() {
  globalToggle.checked = state.globalEnabled;

  const isWebPage = currentProtocol === "http:" || currentProtocol === "https:";
  const isFilePage = currentProtocol === "file:";
  const isSupportedPage = isWebPage || isFilePage;

  if (isWebPage && currentHost) {
    const siteAllowed = !state.disabledHosts.includes(currentHost);
    siteRow.classList.remove("hidden");
    siteHostEl.textContent = currentHost;
    siteToggle.checked = siteAllowed;
    siteToggle.disabled = !state.globalEnabled;
    siteRow.classList.toggle("disabled", !state.globalEnabled);
  } else if (isFilePage) {
    siteRow.classList.add("hidden");
  } else {
    siteRow.classList.remove("hidden");
    siteHostEl.textContent = "Not available on browser pages";
    siteToggle.checked = false;
    siteToggle.disabled = true;
    siteRow.classList.add("disabled");
  }

  const siteAllowed = !currentHost || !state.disabledHosts.includes(currentHost);
  const effectiveOn = state.globalEnabled && siteAllowed;

  if (!hasHostPerm) {
    setPill("Needs Access", "warn");
    setBanner(
      "Firefox has not granted website access yet. Click below to allow ForcePaste on sites.",
      "Grant Website Access",
      async () => {
        try {
          const granted = await browser.permissions.request({
            origins: ["<all_urls>"],
          });
          if (granted) {
            hasHostPerm = true;
            if (activeTabId !== null && isSupportedPage) {
              await browser.tabs.reload(activeTabId);
              window.close();
              return;
            }
            await checkTabStatus();
            render();
          }
        } catch {
          feedbackEl.textContent =
            "Grant access in about:addons → ForcePaste → Permissions.";
        }
      }
    );
    return;
  }

  if (isSupportedPage && !tabScriptActive) {
    setPill("Reload Tab", "warn");
    if (isFilePage) {
      setBanner(
        "Reload this local file tab to activate. If it still doesn't activate, open test.html over http://localhost or allow file access in about:addons.",
        "Reload Tab",
        async () => {
          if (activeTabId !== null) {
            await browser.tabs.reload(activeTabId);
            window.close();
          }
        }
      );
    } else {
      setBanner(
        "Reload this tab so ForcePaste can attach before page scripts run.",
        "Reload Tab",
        async () => {
          if (activeTabId !== null) {
            await browser.tabs.reload(activeTabId);
            window.close();
          }
        }
      );
    }
    return;
  }

  setBanner(null);

  if (!isSupportedPage) {
    setPill("Unavailable", "off");
  } else if (effectiveOn) {
    setPill("Active", "on");
  } else {
    setPill("Paused", "off");
  }
}

async function checkTabStatus() {
  tabScriptActive = false;
  if (activeTabId === null) return;
  try {
    const res = await browser.tabs.sendMessage(activeTabId, { type: "PING" });
    tabScriptActive = Boolean(res && res.ok);
  } catch {
    tabScriptActive = false;
  }
}

async function init() {
  const [stored, tabs, perm, commands] = await Promise.all([
    browser.storage.local.get({ globalEnabled: true, disabledHosts: [] }),
    browser.tabs.query({ active: true, currentWindow: true }),
    browser.permissions
      .contains({ origins: ["<all_urls>"] })
      .catch(() => true),
    browser.commands
      ? browser.commands.getAll().catch(() => [])
      : Promise.resolve([]),
  ]);

  const cmd = Array.isArray(commands)
    ? commands.find((c) => c.name === "force-paste")
    : null;
  if (shortcutLabelEl && cmd && cmd.shortcut) {
    shortcutLabelEl.textContent = cmd.shortcut;
  }

  hasHostPerm = Boolean(perm);
  state.globalEnabled = Boolean(stored.globalEnabled);
  state.disabledHosts = Array.isArray(stored.disabledHosts)
    ? stored.disabledHosts.map((h) => String(h).toLowerCase())
    : [];

  const activeTab = tabs && tabs[0];
  if (activeTab) {
    activeTabId = activeTab.id;
    if (activeTab.url) {
      try {
        const url = new URL(activeTab.url);
        currentProtocol = url.protocol;
        if (url.protocol === "http:" || url.protocol === "https:") {
          currentHost = url.hostname.toLowerCase();
        }
      } catch {
        currentProtocol = "";
        currentHost = "";
      }
    }
  }

  await checkTabStatus();
  render();
}

bannerBtnEl.addEventListener("click", () => {
  if (typeof bannerAction === "function") {
    bannerAction();
  }
});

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
