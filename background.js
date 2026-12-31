"use strict";

const MENU_ID = "force-paste";

async function setupContextMenu() {
  try {
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({
      id: MENU_ID,
      title: "Force Paste",
      contexts: ["editable"],
    });
  } catch {
    // Ignore transient setup errors during reload
  }
}

async function hasAllUrlsPermission() {
  try {
    return await browser.permissions.contains({ origins: ["<all_urls>"] });
  } catch {
    return true;
  }
}

async function updateBadge() {
  try {
    const [hasPerm, stored] = await Promise.all([
      hasAllUrlsPermission(),
      browser.storage.local.get({ globalEnabled: true }),
    ]);

    if (!hasPerm) {
      await browser.action.setBadgeText({ text: "!" });
      await browser.action.setBadgeBackgroundColor({ color: "#d97706" });
    } else if (!stored.globalEnabled) {
      await browser.action.setBadgeText({ text: "OFF" });
      await browser.action.setBadgeBackgroundColor({ color: "#6b7280" });
    } else {
      await browser.action.setBadgeText({ text: "" });
    }
  } catch {
    // Ignore if action API unavailable
  }
}

async function readClipboardText() {
  return navigator.clipboard.readText();
}

async function forcePasteIntoTab(tabId, source, frameId = null) {
  let text = "";
  try {
    text = await readClipboardText();
  } catch {
    return { ok: false, error: "Could not read clipboard." };
  }

  if (!text) {
    return { ok: false, error: "Clipboard has no text." };
  }

  const payload = { type: "FORCE_PASTE", text, source };
  const options = typeof frameId === "number" ? { frameId } : undefined;

  try {
    const res = await browser.tabs.sendMessage(tabId, payload, options);
    if (res && res.ok) {
      return { ok: true };
    }
    return { ok: false, error: "Click inside a text field first." };
  } catch {
    return {
      ok: false,
      error: "Extension not active on this tab yet — reload the page.",
    };
  }
}

browser.runtime.onInstalled.addListener(() => {
  setupContextMenu();
  updateBadge();
});

browser.runtime.onStartup.addListener(() => {
  setupContextMenu();
  updateBadge();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.globalEnabled) {
    updateBadge();
  }
});

if (browser.permissions) {
  if (browser.permissions.onAdded) {
    browser.permissions.onAdded.addListener(() => updateBadge());
  }
  if (browser.permissions.onRemoved) {
    browser.permissions.onRemoved.addListener(() => updateBadge());
  }
}

browser.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab || typeof tab.id !== "number") {
    return;
  }
  forcePasteIntoTab(tab.id, "contextMenu", info.frameId);
});

browser.commands.onCommand.addListener(async (command) => {
  if (command !== "force-paste") return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab && typeof tab.id === "number") {
    forcePasteIntoTab(tab.id, "command");
  }
});

browser.runtime.onMessage.addListener((message) => {
  if (!message) return;

  if (message.type === "READ_CLIPBOARD") {
    return readClipboardText()
      .then((text) => ({ ok: true, text }))
      .catch(() => ({ ok: false, text: "" }));
  }

  if (message.type === "POPUP_FORCE_PASTE") {
    return (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab || typeof tab.id !== "number") {
        return { ok: false, error: "No active tab." };
      }
      return forcePasteIntoTab(tab.id, "popup");
    })();
  }
});
