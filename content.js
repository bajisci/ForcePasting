(() => {
  "use strict";

  const DISABLED_ATTR = "data-forcepaste-disabled";
  const INSERTING_ATTR = "data-forcepaste-inserting";

  const TEXT_INPUT_TYPES = new Set([
    "",
    "text",
    "password",
    "email",
    "search",
    "tel",
    "url",
    "number",
  ]);

  let globalEnabled = true;
  let disabledHosts = new Set();
  let lastContextMenuTarget = null;

  function getCurrentHost() {
    if (window.location && window.location.hostname) {
      return window.location.hostname.toLowerCase();
    }
    try {
      if (window.top && window.top.location && window.top.location.hostname) {
        return window.top.location.hostname.toLowerCase();
      }
    } catch {
      // Cross-origin frame
    }
    return "";
  }

  const currentHost = getCurrentHost();

  function isEnabledForCurrentSite() {
    if (!globalEnabled) return false;
    if (currentHost && disabledHosts.has(currentHost)) return false;
    return true;
  }

  function syncStateToMainWorld() {
    const apply = () => {
      const root = document.documentElement;
      if (!root) return false;
      if (isEnabledForCurrentSite()) {
        root.removeAttribute(DISABLED_ATTR);
      } else {
        root.setAttribute(DISABLED_ATTR, "1");
      }
      return true;
    };

    if (!apply()) {
      document.addEventListener("DOMContentLoaded", apply, { once: true });
    }
  }

  function applySettings(data) {
    if (typeof data.globalEnabled === "boolean") {
      globalEnabled = data.globalEnabled;
    }
    if (Array.isArray(data.disabledHosts)) {
      disabledHosts = new Set(
        data.disabledHosts.map((h) => String(h).toLowerCase())
      );
    }
    syncStateToMainWorld();
  }

  if (typeof browser !== "undefined" && browser.storage && browser.storage.local) {
    browser.storage.local
      .get({ globalEnabled: true, disabledHosts: [] })
      .then(applySettings)
      .catch(() => {});

    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      const update = {};
      if (changes.globalEnabled) {
        update.globalEnabled = changes.globalEnabled.newValue;
      }
      if (changes.disabledHosts) {
        update.disabledHosts = changes.disabledHosts.newValue;
      }
      applySettings(update);
    });
  }

  function getDeepActiveElement(root = document) {
    let el = root ? root.activeElement : null;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  function isTextInput(el) {
    if (!el || el.tagName !== "INPUT") return false;
    return TEXT_INPUT_TYPES.has((el.type || "text").toLowerCase());
  }

  function isDisabledOrReadOnly(el) {
    return Boolean(el && (el.disabled || el.readOnly));
  }

  function isEditable(el) {
    if (!el || isDisabledOrReadOnly(el)) return false;
    return isTextInput(el) || el.tagName === "TEXTAREA" || Boolean(el.isContentEditable);
  }

  function getEditableTarget(event) {
    if (event && typeof event.composedPath === "function") {
      const path = event.composedPath();
      for (const node of path) {
        if (!node) continue;
        const candidate =
          node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (
          candidate &&
          candidate.nodeType === Node.ELEMENT_NODE &&
          isEditable(candidate)
        ) {
          return candidate;
        }
      }
    }
    const active = getDeepActiveElement();
    return isEditable(active) ? active : null;
  }

  function normalizeForInput(el, text) {
    if (el && el.tagName === "INPUT") {
      return text.replace(/[\r\n]+/g, "");
    }
    return text;
  }

  function getSelectedText(el) {
    try {
      if (
        typeof el.selectionStart === "number" &&
        typeof el.selectionEnd === "number"
      ) {
        return el.value.slice(el.selectionStart, el.selectionEnd);
      }
    } catch {
      // ignore
    }
    return "";
  }

  function setInsertingFlag(active) {
    const root = document.documentElement;
    if (!root) return;
    if (active) {
      root.setAttribute(INSERTING_ATTR, "1");
    } else {
      root.removeAttribute(INSERTING_ATTR);
    }
  }

  function insertTextIntoElement(el, text) {
    if (!el || typeof text !== "string" || text.length === 0) return false;
    if (isDisabledOrReadOnly(el)) return false;

    try {
      el.focus({ preventScroll: true });
    } catch {
      try {
        el.focus();
      } catch {
        // ignore
      }
    }

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const before = el.value;
      const toInsertRaw = normalizeForInput(el, text);
      const selected = getSelectedText(el);
      let inserted = false;

      setInsertingFlag(true);
      try {
        inserted = document.execCommand("insertText", false, toInsertRaw);
      } catch {
        inserted = false;
      } finally {
        setInsertingFlag(false);
      }

      if (inserted && (el.value !== before || selected === toInsertRaw)) {
        return true;
      }

      let start = null;
      let end = null;
      try {
        start = el.selectionStart;
        end = el.selectionEnd;
      } catch {
        // ignore
      }

      let toInsert = toInsertRaw;
      let nextValue;
      let nextCaret = null;

      if (typeof start === "number" && typeof end === "number") {
        const maxLen = el.maxLength;
        if (typeof maxLen === "number" && maxLen >= 0) {
          const remaining = Math.max(0, maxLen - (before.length - (end - start)));
          toInsert = toInsert.slice(0, remaining);
        }
        nextValue = before.slice(0, start) + toInsert + before.slice(end);
        nextCaret = start + toInsert.length;
      } else {
        const maxLen = el.maxLength;
        if (typeof maxLen === "number" && maxLen >= 0) {
          const remaining = Math.max(0, maxLen - before.length);
          toInsert = toInsert.slice(0, remaining);
        }
        nextValue = before + toInsert;
      }

      const proto =
        el.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      if (descriptor && typeof descriptor.set === "function") {
        descriptor.set.call(el, nextValue);
      } else {
        el.value = nextValue;
      }

      if (nextCaret !== null) {
        try {
          el.setSelectionRange(nextCaret, nextCaret);
        } catch {
          // ignore
        }
      }

      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          composed: true,
          data: toInsert,
          inputType: "insertFromPaste",
        })
      );
      el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      return true;
    }

    if (el.isContentEditable) {
      setInsertingFlag(true);
      try {
        if (document.execCommand("insertText", false, text)) {
          return true;
        }
      } catch {
        // fall through
      } finally {
        setInsertingFlag(false);
      }

      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(text);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            composed: true,
            data: text,
            inputType: "insertFromPaste",
          })
        );
        return true;
      }
    }

    return false;
  }

  // Track right-clicked editable element for the "Force Paste" context menu
  window.addEventListener(
    "contextmenu",
    (e) => {
      lastContextMenuTarget = getEditableTarget(e);
    },
    true
  );

  // Respond to popup PING and explicit FORCE_PASTE commands
  if (typeof browser !== "undefined" && browser.runtime && browser.runtime.onMessage) {
    browser.runtime.onMessage.addListener((message) => {
      if (!message) return;

      if (message.type === "PING") {
        return Promise.resolve({ ok: true });
      }

      if (message.type !== "FORCE_PASTE") return;
      if (typeof message.text !== "string" || message.text.length === 0) return;

      if (message.source === "command" && !document.hasFocus()) {
        return;
      }

      let target = null;
      if (
        message.source === "contextMenu" &&
        lastContextMenuTarget &&
        lastContextMenuTarget.isConnected &&
        isEditable(lastContextMenuTarget)
      ) {
        target = lastContextMenuTarget;
      } else {
        const active = getDeepActiveElement();
        if (isEditable(active)) {
          target = active;
        }
      }

      if (target) {
        const ok = insertTextIntoElement(target, message.text);
        return Promise.resolve({ ok });
      }
    });
  }
})();
