(() => {
  "use strict";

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
  let isInsertingText = false;
  let pendingPasteCheck = null;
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

  function applySettings(data) {
    if (typeof data.globalEnabled === "boolean") {
      globalEnabled = data.globalEnabled;
    }
    if (Array.isArray(data.disabledHosts)) {
      disabledHosts = new Set(
        data.disabledHosts.map((h) => String(h).toLowerCase())
      );
    }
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

  function isHiddenProxyTextarea(el) {
    if (!el || el.tagName !== "TEXTAREA") return false;
    try {
      if (
        window.frameElement &&
        window.frameElement.classList &&
        window.frameElement.classList.contains("docs-texteventtarget-iframe")
      ) {
        return true;
      }
    } catch {
      // Cross-origin frame
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return true;
    const style = window.getComputedStyle(el);
    if (
      style.opacity === "0" ||
      style.visibility === "hidden" ||
      style.pointerEvents === "none"
    ) {
      return true;
    }
    if (
      el.closest &&
      el.closest(".monaco-editor, .CodeMirror, .ace_editor, .xterm")
    ) {
      return true;
    }
    return false;
  }

  function isStandardInputOrTextarea(el) {
    if (!el || isDisabledOrReadOnly(el)) return false;
    if (isTextInput(el)) return true;
    if (el.tagName === "TEXTAREA" && !isHiddenProxyTextarea(el)) return true;
    return false;
  }

  function isOtpLikeInput(el) {
    return isTextInput(el) && el.maxLength === 1;
  }

  function isContentEditable(el) {
    return Boolean(el && el.isContentEditable);
  }

  function isEditable(el) {
    return isStandardInputOrTextarea(el) || isContentEditable(el);
  }

  function getContentEditableRoot(el) {
    let cur = el;
    while (cur && cur.parentElement && cur.parentElement.isContentEditable) {
      cur = cur.parentElement;
    }
    return cur;
  }

  function getEditableTarget(event) {
    if (event && typeof event.composedPath === "function") {
      const path = event.composedPath();
      for (const node of path) {
        if (!node) continue;
        const candidate =
          node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (candidate && candidate.nodeType === Node.ELEMENT_NODE && isEditable(candidate)) {
          return candidate;
        }
      }
    }
    const active = getDeepActiveElement();
    return isEditable(active) ? active : null;
  }

  function isPasteShortcut(e) {
    const key = (e.key || "").toLowerCase();
    const isCtrlOrCmdV =
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      !e.shiftKey &&
      (key === "v" || e.code === "KeyV");
    const isShiftInsert =
      e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      (e.key === "Insert" || e.code === "Insert");
    return isCtrlOrCmdV || isShiftInsert;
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
      // selectionStart throws on input types like email/number
    }
    return "";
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
        // ignore focus error
      }
    }

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const before = el.value;
      const toInsertRaw = normalizeForInput(el, text);
      const selected = getSelectedText(el);
      let inserted = false;

      // 1. Native execCommand("insertText") preserves undo history, handles
      //    selection & maxLength, and works on email/number inputs.
      isInsertingText = true;
      try {
        inserted = document.execCommand("insertText", false, toInsertRaw);
      } catch {
        inserted = false;
      } finally {
        isInsertingText = false;
      }

      if (inserted && (el.value !== before || selected === toInsertRaw)) {
        return true;
      }

      // 2. Fallback: native prototype setter + InputEvent (React/Vue/Angular compatible)
      let start = null;
      let end = null;
      try {
        start = el.selectionStart;
        end = el.selectionEnd;
      } catch {
        // ignore for unsupported input types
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

    if (isContentEditable(el)) {
      isInsertingText = true;
      try {
        if (document.execCommand("insertText", false, text)) {
          return true;
        }
      } catch {
        // fall through to Range insertion
      } finally {
        isInsertingText = false;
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
  // and unblock contextmenu on standard inputs when auto-unblock is enabled.
  window.addEventListener(
    "contextmenu",
    (e) => {
      const el = getEditableTarget(e);
      lastContextMenuTarget = el;
      if (!isEnabledForCurrentSite()) return;
      if (isStandardInputOrTextarea(el)) {
        e.stopImmediatePropagation();
      }
    },
    true
  );

  // Unblock Ctrl+V / Cmd+V / Shift+Insert when a site tries to cancel them in keydown/keypress
  function handleKeyEvent(e) {
    if (!isEnabledForCurrentSite()) return;
    if (!isPasteShortcut(e)) return;
    const el = getEditableTarget(e);
    if (!el || isHiddenProxyTextarea(el)) return;
    e.stopImmediatePropagation();
  }

  window.addEventListener("keydown", handleKeyEvent, true);
  window.addEventListener("keypress", handleKeyEvent, true);

  // Unblock beforeinput insertFromPaste (and protect our own synthetic insertText)
  window.addEventListener(
    "beforeinput",
    (e) => {
      if (isInsertingText) {
        e.stopImmediatePropagation();
        return;
      }
      if (!isEnabledForCurrentSite()) return;
      if (
        e.inputType !== "insertFromPaste" &&
        e.inputType !== "insertFromPasteAsQuotation"
      ) {
        return;
      }
      const el = getEditableTarget(e);
      if (isStandardInputOrTextarea(el) && !isOtpLikeInput(el)) {
        e.stopImmediatePropagation();
      } else if (pendingPasteCheck && pendingPasteCheck.target === el) {
        pendingPasteCheck.beforeInputEvent = e;
      }
    },
    true
  );

  // Unblock paste events in capture phase
  window.addEventListener(
    "paste",
    (e) => {
      if (!isEnabledForCurrentSite()) return;
      const el = getEditableTarget(e);
      if (!el || isHiddenProxyTextarea(el)) return;

      const dt = e.clipboardData;
      const plainText = dt ? dt.getData("text/plain") : "";
      const hasFiles = Boolean(dt && dt.files && dt.files.length > 0);

      if (!plainText) return;
      // Preserve image/file pasting in textareas (e.g. GitHub) and rich editors (e.g. Discord)
      if (hasFiles && el.tagName !== "INPUT") return;

      // Standard visible <input> and <textarea> (excluding single-char OTP boxes):
      // Stop page listeners so native paste runs cleanly without page alerts/blocks.
      if (isStandardInputOrTextarea(el) && !isOtpLikeInput(el)) {
        const beforeValue = el.value;
        const selectedText = getSelectedText(el);
        e.stopImmediatePropagation();

        // Safety net in case something still cancelled default paste
        window.setTimeout(() => {
          if (
            e.defaultPrevented &&
            el.value === beforeValue &&
            selectedText !== normalizeForInput(el, plainText)
          ) {
            insertTextIntoElement(el, plainText);
          }
        }, 0);
        return;
      }

      // Single-char OTP inputs and contenteditable editors:
      // Let legitimate custom handlers run; only force-insert if prevented with no effect.
      const check = {
        target: el,
        beforeInputEvent: null,
      };
      pendingPasteCheck = check;

      if (isOtpLikeInput(el)) {
        const beforeValue = el.value;
        const selectedText = getSelectedText(el);
        window.setTimeout(() => {
          if (pendingPasteCheck === check) pendingPasteCheck = null;
          const wasPrevented =
            e.defaultPrevented ||
            Boolean(check.beforeInputEvent && check.beforeInputEvent.defaultPrevented);
          if (
            wasPrevented &&
            el.value === beforeValue &&
            selectedText !== normalizeForInput(el, plainText)
          ) {
            insertTextIntoElement(el, plainText);
          }
        }, 0);
        return;
      }

      if (isContentEditable(el)) {
        const root = getContentEditableRoot(el);
        const beforeText = root ? root.textContent : "";
        const selectedText = window.getSelection ? window.getSelection().toString() : "";
        let mutated = false;
        let observer = null;

        if (root && typeof MutationObserver === "function") {
          observer = new MutationObserver(() => {
            mutated = true;
          });
          observer.observe(root, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        }

        window.setTimeout(() => {
          if (observer) observer.disconnect();
          if (pendingPasteCheck === check) pendingPasteCheck = null;
          const wasPrevented =
            e.defaultPrevented ||
            Boolean(check.beforeInputEvent && check.beforeInputEvent.defaultPrevented);
          if (
            wasPrevented &&
            !mutated &&
            root &&
            root.textContent === beforeText &&
            selectedText !== plainText
          ) {
            insertTextIntoElement(el, plainText);
          }
        }, 0);
      }
    },
    true
  );

  // Handle explicit "Force Paste" from context menu, Alt+Shift+V shortcut, or popup button
  if (typeof browser !== "undefined" && browser.runtime && browser.runtime.onMessage) {
    browser.runtime.onMessage.addListener((message) => {
      if (!message || message.type !== "FORCE_PASTE") return;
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
