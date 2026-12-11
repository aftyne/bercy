(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const POPOVER_SUPPORTED = Object.hasOwn(HTMLElement.prototype, "popover");
  const ALLOWED_PAGE_SIZES = new Set([10, 25, 50]);

  function getInitialPage() {
    const raw = Number.parseInt(new URLSearchParams(window.location.search).get("page") || "1", 10);
    return Number.isFinite(raw) && raw >= 1 ? raw : 1;
  }

  const state = {
    activeTab: new URLSearchParams(window.location.search).get("tab") === "ignored" ? "ignored" : "unused",
    viewMode: new URLSearchParams(window.location.search).get("view") === "grouped" ? "grouped" : "flat",
    unusedFiles: [],
    ignoredFiles: [],
    selectedFiles: new Set(),
    collapsedFolders: new Set(),
    searchQuery: "",
    extensionFilter: null, // null | ext string | { type: "other", exts: Set }
    directoryFilter: null, // null | exact dirKey string
    currentPage: getInitialPage(),
    pageSize: 10,
    isScanning: true,
    isMutating: false,
  };

  const dom = {
    navTabUnused: document.getElementById("nav-tab-unused"),
    navTabIgnored: document.getElementById("nav-tab-ignored"),
    navUnusedCount: document.getElementById("nav-unused-count"),
    navIgnoredCount: document.getElementById("nav-ignored-count"),

    panelUnused: document.getElementById("panel-unused"),
    panelIgnored: document.getElementById("panel-ignored"),
    unusedFilesContainer: document.getElementById("unused-files-container"),
    ignoredFilesContainer: document.getElementById("ignored-files-container"),

    unusedEmpty: document.getElementById("unused-empty-state"),
    ignoredEmpty: document.getElementById("ignored-empty-state"),
    filteredEmpty: document.getElementById("filtered-empty-state"),

    rescanBtn: document.getElementById("rescan-btn"),
    heroRescanBtn: document.getElementById("hero-rescan-btn"),
    emptyRescanBtn: document.getElementById("empty-rescan-btn"),
    emptySwitchUnusedBtn: document.getElementById("empty-switch-unused-btn"),
    emptyClearFiltersBtn: document.getElementById("empty-clear-filters-btn"),

    statusPill: document.getElementById("status-pill"),
    statusText: document.getElementById("status-text"),
    targetStatusText: document.getElementById("target-status-text"),

    heroUnusedCount: document.getElementById("hero-unused-count"),
    heroSelectedCount: document.getElementById("hero-selected-count"),
    heroIgnoredCount: document.getElementById("hero-ignored-count"),

    metaSkeleton: document.getElementById("meta-skeleton"),
    metaProjectName: document.getElementById("meta-project-name"),
    metaFrameworkVersion: document.getElementById("meta-framework-version"),

    workspaceHeading: document.getElementById("workspace-heading"),
    rangeSummary: document.getElementById("range-summary"),
    viewFlatBtn: document.getElementById("view-flat-btn"),
    viewGroupedBtn: document.getElementById("view-grouped-btn"),
    fileSearch: document.getElementById("file-search"),
    clearSearchBtn: document.getElementById("clear-search-btn"),

    filterBar: document.getElementById("filter-bar"),
    typePills: document.getElementById("type-pills"),
    dirFilterWrap: document.getElementById("dir-filter-wrap"),
    dirFilterSelect: document.getElementById("dir-filter-select"),

    selectAllCheckbox: document.getElementById("selectAllCheckbox"),
    bulkIgnoreBtn: document.getElementById("bulkIgnoreBtn"),
    bulkRestoreBtn: document.getElementById("bulkRestoreBtn"),
    bulkDeleteBtn: document.getElementById("bulkDeleteBtn"),
    ignoreSelectedCount: document.getElementById("ignore-selected-count"),
    restoreSelectedCount: document.getElementById("restore-selected-count"),
    deleteSelectedCount: document.getElementById("delete-selected-count"),

    selectScopeBanner: document.getElementById("select-scope-banner"),
    selectScopeText: document.getElementById("select-scope-text"),
    selectScopeAction: document.getElementById("select-scope-action"),

    paginationFooter: document.getElementById("pagination-footer"),
    paginationRange: document.getElementById("pagination-range"),
    pageSizeSelect: document.getElementById("page-size-select"),
    paginationNav: document.getElementById("pagination-nav"),

    modal: document.getElementById("action-modal"),
    modalForm: document.getElementById("action-modal-form"),
    modalIcon: document.getElementById("action-modal-icon"),
    modalTitle: document.getElementById("action-modal-title"),
    modalMessage: document.getElementById("action-modal-message"),
    modalCancel: document.getElementById("action-modal-cancel"),
    modalConfirm: document.getElementById("action-modal-confirm"),

    toastRegion: document.getElementById("toast-region"),
    srPolite: document.getElementById("sr-polite-announcer"),
    srAssertive: document.getElementById("sr-assertive-announcer"),
    copyrightYear: document.getElementById("copyright-year"),
  };

  /* ------------------------------------------------------------
   * Path & Filter Helpers
   * ------------------------------------------------------------ */

  function splitFilePath(filePath) {
    const normalized = String(filePath).replace(/\\/g, "/");
    const lastSlash = normalized.lastIndexOf("/");
    const fileName = lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1);
    const dirPrefix = lastSlash === -1 ? "" : normalized.slice(0, lastSlash + 1);
    const dirKey = dirPrefix ? dirPrefix.slice(0, -1) : ".";
    const dirDisplay = dirKey === "." ? "Project root" : dirKey;
    const dotIndex = fileName.lastIndexOf(".");
    const ext = dotIndex > 0 ? fileName.slice(dotIndex + 1).toLowerCase() : "other";

    return {
      fullPath: filePath,
      normalized,
      fileName,
      dirPrefix,
      dirKey,
      dirDisplay,
      ext,
    };
  }

  function getActiveSourceList() {
    return state.activeTab === "unused" ? state.unusedFiles : state.ignoredFiles;
  }

  function getFilteredFiles() {
    const query = state.searchQuery.trim().toLowerCase();
    const filtered = getActiveSourceList().filter((filePath) => {
      const info = splitFilePath(filePath);
      if (state.extensionFilter) {
        if (typeof state.extensionFilter === "string") {
          if (info.ext !== state.extensionFilter) return false;
        } else if (state.extensionFilter.exts && !state.extensionFilter.exts.has(info.ext)) {
          return false;
        }
      }
      if (state.directoryFilter && info.dirKey !== state.directoryFilter) return false;
      if (query && !info.normalized.toLowerCase().includes(query)) return false;
      return true;
    });

    if (state.viewMode === "grouped") {
      return [...filtered].sort((a, b) => {
        const ai = splitFilePath(a);
        const bi = splitFilePath(b);
        return ai.dirKey.localeCompare(bi.dirKey) || ai.fileName.localeCompare(bi.fileName);
      });
    }

    return filtered;
  }

  function getPageSlice(filteredFiles) {
    const total = filteredFiles.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.currentPage > totalPages) state.currentPage = totalPages;
    if (state.currentPage < 1) state.currentPage = 1;

    const startIdx = (state.currentPage - 1) * state.pageSize;
    const endIdx = Math.min(startIdx + state.pageSize, total);
    return {
      total,
      totalPages,
      startIdx,
      endIdx,
      pageFiles: filteredFiles.slice(startIdx, endIdx),
    };
  }

  /* ------------------------------------------------------------
   * Safe SVG Icons
   * ------------------------------------------------------------ */

  function createSvgIcon(type, extraClass = "") {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    if (extraClass) svg.setAttribute("class", extraClass);

    const addPath = (d) => {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    };

    if (type === "ignore") {
      addPath("M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94");
      addPath("M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19");
      addPath("M1 1l22 22");
    } else if (type === "delete") {
      addPath("M3 6h18");
      addPath("M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2");
      addPath("M10 11v6");
      addPath("M14 11v6");
    } else if (type === "restore") {
      addPath("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8");
      addPath("M3 3v5h5");
    } else if (type === "copy") {
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", "9");
      rect.setAttribute("y", "9");
      rect.setAttribute("width", "13");
      rect.setAttribute("height", "13");
      rect.setAttribute("rx", "2");
      rect.setAttribute("ry", "2");
      svg.appendChild(rect);
      addPath("M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1");
    } else if (type === "check") {
      addPath("M20 6L9 17l-5-5");
    } else if (type === "chevron") {
      addPath("M6 9l6 6 6-6");
    } else if (type === "warning") {
      addPath("M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z");
      addPath("M12 9v4");
      addPath("M12 17h.01");
    } else if (type === "close") {
      addPath("M18 6L6 18");
      addPath("M6 6l12 12");
    }

    return svg;
  }

  /* ------------------------------------------------------------
   * Copy Path (copy-button guidance: Invoker Commands + fallback)
   * ------------------------------------------------------------ */

  const copyTimers = new WeakMap();
  let lastCopyMessage = "";

  function legacyCopy(text) {
    const previousFocus = document.activeElement;
    const field = Object.assign(document.createElement("textarea"), { value: text });
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } finally {
      field.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }

  function reportCopy(button, ok) {
    const tip = button.nextElementSibling;
    window.clearTimeout(copyTimers.get(button));
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");

    let message = ok ? "Copied" : "Copy failed";
    if (message === lastCopyMessage) message += "\u00A0";
    lastCopyMessage = message;

    if (tip) tip.textContent = "";
    void button.offsetWidth;
    button.setAttribute(ok ? "data-copied" : "data-failed", "");
    requestAnimationFrame(() => {
      if (tip) tip.textContent = message;
    });

    copyTimers.set(
      button,
      window.setTimeout(() => {
        button.removeAttribute("data-copied");
        button.removeAttribute("data-failed");
        if (tip) tip.textContent = "";
      }, 2000),
    );
  }

  async function copyPath(button, target) {
    if (!button || !target) return;
    // Use textContent so flex-child spans or visually-hidden prefixes preserve full path cleanly
    const text = target.textContent.trim();
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      reportCopy(button, true);
    } catch {
      try {
        if (!legacyCopy(text)) throw new Error("Copy failed");
        reportCopy(button, true);
      } catch {
        reportCopy(button, false);
      }
    }
  }

  function wireCopyCommands() {
    document.addEventListener(
      "command",
      (event) => {
        if (event.command === "--copy") {
          copyPath(event.source, event.target);
        }
      },
      true,
    );

    if (!("CommandEvent" in window)) {
      document.addEventListener("click", (event) => {
        if (event.defaultPrevented) return;
        const button = event.target.closest('button[command="--copy"]');
        if (!button) return;
        const target = document.getElementById(button.getAttribute("commandfor"));
        if (target) copyPath(button, target);
      });
    }
  }

  /* ------------------------------------------------------------
   * Accessibility Announcements & Popover Toasts
   * ------------------------------------------------------------ */

  let pendingModalToasts = [];
  let activeToastReturnFocus = null;

  function announceToScreenReader(message, urgency = "polite") {
    if (typeof document.ariaNotify === "function") {
      document.ariaNotify(message, { priority: urgency === "assertive" ? "high" : "normal" });
      return;
    }
    const target = urgency === "assertive" ? dom.srAssertive : dom.srPolite;
    if (!target) return;
    target.textContent = "";
    window.setTimeout(() => {
      target.textContent = message;
    }, 30);
  }

  let supportsDisplayTransitionCache;
  function canTransitionDisplay() {
    if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransitionCache = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransitionCache;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  }

  async function closeTopLayer(element, mode) {
    if (!element) return;
    if (!supportsTopLayerExit()) {
      element.setAttribute("data-closing", "");
      const animations = element.getAnimations ? element.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 400)),
        ]);
      }
      if (!element.hasAttribute("data-closing")) return;
      element.removeAttribute("data-closing");
    }

    if (mode === "dialog") {
      if (element.open) element.close();
    } else if (mode === "popover") {
      if (POPOVER_SUPPORTED && element.matches(":popover-open")) {
        element.hidePopover();
      } else {
        element.classList.remove("toast-fallback-open");
      }
    }
  }

  function showToast(text, tone = "success") {
    if (dom.modal && dom.modal.open) {
      pendingModalToasts.push({ text, tone });
      return;
    }

    const toast = document.createElement("div");
    toast.className = "toast-item";
    toast.setAttribute("data-tone", tone);
    if (POPOVER_SUPPORTED) {
      toast.setAttribute("popover", "manual");
    }

    const body = document.createElement("div");
    body.className = "toast-body";

    const dot = document.createElement("span");
    dot.className = "toast-dot";
    dot.setAttribute("aria-hidden", "true");

    const msg = document.createElement("span");
    msg.className = "toast-text";
    msg.textContent = text;

    body.append(dot, msg);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast-close";
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.appendChild(createSvgIcon("close"));

    toast.append(body, closeBtn);
    dom.toastRegion.appendChild(toast);

    let dismissTimer = null;
    let isRemoved = false;

    const removeToast = async (fromUserAction) => {
      if (isRemoved) return;
      isRemoved = true;
      if (dismissTimer) window.clearTimeout(dismissTimer);

      const wasFocusedInside = toast.contains(document.activeElement);
      await closeTopLayer(toast, "popover");
      toast.remove();

      if (fromUserAction && wasFocusedInside) {
        const nextBtn = dom.toastRegion.querySelector(".toast-close");
        if (nextBtn) {
          nextBtn.focus();
        } else if (activeToastReturnFocus && document.contains(activeToastReturnFocus)) {
          activeToastReturnFocus.focus();
          activeToastReturnFocus = null;
        }
      }
    };

    const startTimer = () => {
      if (dismissTimer) window.clearTimeout(dismissTimer);
      dismissTimer = window.setTimeout(() => {
        if (toast.matches(":focus-within") || toast.matches(":hover")) {
          startTimer();
          return;
        }
        removeToast(false);
      }, 4500);
    };

    toast.addEventListener("mouseenter", () => {
      if (dismissTimer) window.clearTimeout(dismissTimer);
    });
    toast.addEventListener("mouseleave", startTimer);
    toast.addEventListener("focusin", () => {
      if (
        !activeToastReturnFocus &&
        document.activeElement &&
        !dom.toastRegion.contains(document.activeElement)
      ) {
        activeToastReturnFocus = document.activeElement;
      }
      if (dismissTimer) window.clearTimeout(dismissTimer);
    });
    toast.addEventListener("focusout", () => {
      window.setTimeout(() => {
        if (!toast.matches(":focus-within")) startTimer();
      }, 0);
    });

    closeBtn.addEventListener("click", () => {
      removeToast(true);
    });

    if (POPOVER_SUPPORTED) {
      toast.showPopover();
    } else {
      toast.classList.add("toast-fallback-open");
    }

    announceToScreenReader(text, tone === "error" ? "assertive" : "polite");
    startTimer();
  }

  function flushPendingToasts() {
    if (pendingModalToasts.length === 0) return;
    const queued = [...pendingModalToasts];
    pendingModalToasts = [];
    for (const item of queued) {
      showToast(item.text, item.tone);
    }
  }

  /* ------------------------------------------------------------
   * Native Modal <dialog> Controller
   * ------------------------------------------------------------ */

  let activeModalConfig = null;

  function openConfirmModal({ title, message, confirmLabel, variant, onConfirm }) {
    if (!dom.modal) return;
    activeModalConfig = { onConfirm, confirmLabel };

    dom.modalTitle.textContent = title;
    dom.modalMessage.textContent = message;
    dom.modalIcon.setAttribute("data-variant", variant);
    dom.modalIcon.replaceChildren(createSvgIcon(variant === "delete" ? "warning" : variant));

    dom.modalConfirm.textContent = confirmLabel;
    dom.modalConfirm.disabled = false;
    dom.modalCancel.disabled = false;

    if (variant === "delete") {
      dom.modalConfirm.className = "btn btn-danger";
    } else if (variant === "restore") {
      dom.modalConfirm.className = "btn btn-restore";
    } else {
      dom.modalConfirm.className = "btn btn-warn";
    }

    dom.modal.showModal();
    dom.modalCancel.focus();
  }

  function setupModalLifecycle() {
    if (!dom.modal) return;

    dom.modal.addEventListener("cancel", (event) => {
      if (state.isMutating) {
        event.preventDefault();
        return;
      }
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        closeTopLayer(dom.modal, "dialog");
      }
    });

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dom.modal.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dom.modal.addEventListener("pointerdown", (e) => {
        pressedOutside = isOutside(e);
      });
      dom.modal.addEventListener("pointerup", (e) => {
        if (!state.isMutating && pressedOutside && isOutside(e)) {
          closeTopLayer(dom.modal, "dialog");
        }
      });
    }

    dom.modalForm.addEventListener("submit", async (event) => {
      const submitter = event.submitter;
      const choice = submitter?.value || "cancel";

      if (choice !== "confirm" || !activeModalConfig) {
        event.preventDefault();
        dom.modal.returnValue = "cancel";
        await closeTopLayer(dom.modal, "dialog");
        return;
      }

      event.preventDefault();
      if (state.isMutating) return;

      state.isMutating = true;
      dom.modalConfirm.disabled = true;
      dom.modalCancel.disabled = true;

      const loadingVerb =
        activeModalConfig.confirmLabel === "Delete"
          ? "Deleting…"
          : activeModalConfig.confirmLabel === "Ignore"
            ? "Ignoring…"
            : "Restoring…";
      dom.modalConfirm.textContent = loadingVerb;

      try {
        await activeModalConfig.onConfirm();
      } finally {
        state.isMutating = false;
        dom.modal.returnValue = "";
        await closeTopLayer(dom.modal, "dialog");
        flushPendingToasts();
      }
    });

    dom.modal.addEventListener("close", () => {
      dom.modal.returnValue = "";
      activeModalConfig = null;
      flushPendingToasts();
    });
  }

  /* ------------------------------------------------------------
   * Filter Bar: Extension Pills + Directory Select
   * ------------------------------------------------------------ */

  function renderTypeFilterPills(sourceFiles) {
    dom.typePills.replaceChildren();
    const counts = new Map();
    for (const f of sourceFiles) {
      const { ext } = splitFilePath(f);
      counts.set(ext, (counts.get(ext) ?? 0) + 1);
    }

    if (counts.size <= 1) {
      dom.typePills.hidden = true;
      return false;
    }

    dom.typePills.hidden = false;
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);

    const addPill = (label, isPressed, onClick) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "type-pill";
      btn.setAttribute("aria-pressed", String(isPressed));
      btn.textContent = label;
      btn.addEventListener("click", onClick);
      dom.typePills.appendChild(btn);
    };

    addPill(`All (${sourceFiles.length})`, state.extensionFilter === null, () => {
      state.extensionFilter = null;
      state.currentPage = 1;
      renderWorkbench();
    });

    const topPills = sorted.slice(0, 5);
    for (const [ext, count] of topPills) {
      const label = ext === "other" ? `Other (${count})` : `.${ext} (${count})`;
      const isPressed = state.extensionFilter === ext;
      addPill(label, isPressed, () => {
        state.extensionFilter = state.extensionFilter === ext ? null : ext;
        state.currentPage = 1;
        renderWorkbench();
      });
    }

    if (sorted.length > 5) {
      const restExts = new Set(sorted.slice(5).map(([ext]) => ext));
      const restCount = sorted.slice(5).reduce((acc, [, c]) => acc + c, 0);
      const isOtherActive =
        state.extensionFilter && typeof state.extensionFilter === "object" && state.extensionFilter.type === "other";
      addPill(`Other (${restCount})`, Boolean(isOtherActive), () => {
        state.extensionFilter = isOtherActive ? null : { type: "other", exts: restExts };
        state.currentPage = 1;
        renderWorkbench();
      });
    }

    return true;
  }

  function renderDirectorySelect(sourceFiles) {
    const dirMap = new Map();
    for (const f of sourceFiles) {
      const { dirKey, dirDisplay } = splitFilePath(f);
      const entry = dirMap.get(dirKey);
      if (entry) {
        entry.count += 1;
      } else {
        dirMap.set(dirKey, { dirKey, dirDisplay, count: 1 });
      }
    }

    if (state.directoryFilter && !dirMap.has(state.directoryFilter)) {
      state.directoryFilter = null;
    }

    const showDirSelect = dirMap.size > 1 || Boolean(state.directoryFilter);
    dom.dirFilterWrap.hidden = !showDirSelect;

    dom.dirFilterSelect.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = `All folders (${sourceFiles.length})`;
    dom.dirFilterSelect.appendChild(allOpt);

    const sortedDirs = Array.from(dirMap.values()).sort(
      (a, b) => b.count - a.count || a.dirKey.localeCompare(b.dirKey),
    );
    for (const item of sortedDirs) {
      const opt = document.createElement("option");
      opt.value = item.dirKey;
      opt.textContent = `${item.dirDisplay} (${item.count})`;
      dom.dirFilterSelect.appendChild(opt);
    }

    dom.dirFilterSelect.value = state.directoryFilter || "";
    return showDirSelect;
  }

  function renderFilterBar(sourceFiles) {
    const hasTypes = renderTypeFilterPills(sourceFiles);
    const hasDirs = renderDirectorySelect(sourceFiles);
    dom.filterBar.hidden = !hasTypes && !hasDirs;
  }

  /* ------------------------------------------------------------
   * Pagination
   * ------------------------------------------------------------ */

  function buildPageNumbers(currentPage, totalPages) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = [1];
    const left = Math.max(2, currentPage - 1);
    const right = Math.min(totalPages - 1, currentPage + 1);

    if (left > 2) pages.push("ellipsis-left");
    for (let p = left; p <= right; p++) pages.push(p);
    if (right < totalPages - 1) pages.push("ellipsis-right");
    pages.push(totalPages);
    return pages;
  }

  function syncUrlState() {
    const url = new URL(window.location.href);
    if (state.activeTab === "ignored") url.searchParams.set("tab", "ignored");
    else url.searchParams.delete("tab");

    if (state.viewMode === "grouped") url.searchParams.set("view", "grouped");
    else url.searchParams.delete("view");

    if (state.currentPage > 1) url.searchParams.set("page", String(state.currentPage));
    else url.searchParams.delete("page");

    window.history.replaceState(null, "", url.toString());
  }

  function goToPage(pageNum, totalPages) {
    if (pageNum < 1 || pageNum > totalPages || pageNum === state.currentPage) return;
    state.currentPage = pageNum;
    renderWorkbench();
    dom.workspaceHeading.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderPagination(slice) {
    const { total, totalPages, startIdx, endIdx } = slice;

    if (total === 0) {
      dom.paginationFooter.hidden = true;
      dom.rangeSummary.textContent = "0 files";
      return;
    }

    dom.paginationFooter.hidden = false;
    const rangeLabel = `Showing ${startIdx + 1}–${endIdx} of ${total}`;
    dom.paginationRange.textContent = rangeLabel;
    dom.rangeSummary.textContent = `${startIdx + 1}–${endIdx} of ${total}`;

    dom.paginationNav.replaceChildren();

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "page-btn";
    prevBtn.textContent = "Prev";
    prevBtn.setAttribute("aria-label", "Previous page");
    prevBtn.setAttribute("aria-disabled", String(state.currentPage <= 1));
    prevBtn.addEventListener("click", () => {
      if (state.currentPage > 1) goToPage(state.currentPage - 1, totalPages);
    });
    dom.paginationNav.appendChild(prevBtn);

    const items = buildPageNumbers(state.currentPage, totalPages);
    for (const item of items) {
      if (typeof item !== "number") {
        const span = document.createElement("span");
        span.className = "page-ellipsis";
        span.setAttribute("aria-hidden", "true");
        span.textContent = "…";
        dom.paginationNav.appendChild(span);
        continue;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "page-btn";
      btn.textContent = String(item);
      btn.setAttribute("aria-label", `Page ${item}`);
      if (item === state.currentPage) {
        btn.setAttribute("aria-current", "page");
      } else {
        btn.addEventListener("click", () => goToPage(item, totalPages));
      }
      dom.paginationNav.appendChild(btn);
    }

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "page-btn";
    nextBtn.textContent = "Next";
    nextBtn.setAttribute("aria-label", "Next page");
    nextBtn.setAttribute("aria-disabled", String(state.currentPage >= totalPages));
    nextBtn.addEventListener("click", () => {
      if (state.currentPage < totalPages) goToPage(state.currentPage + 1, totalPages);
    });
    dom.paginationNav.appendChild(nextBtn);
  }

  /* ------------------------------------------------------------
   * Selection, Toolbar & Gmail/GitHub Cross-Page Scope Banner
   * ------------------------------------------------------------ */

  function syncFolderCheckboxes() {
    const checkboxes = document.querySelectorAll(".folder-checkbox");
    for (const cb of checkboxes) {
      const files = cb._groupFiles || [];
      const selectedCount = files.filter((f) => state.selectedFiles.has(f)).length;
      if (files.length === 0 || selectedCount === 0) {
        cb.checked = false;
        cb.indeterminate = false;
      } else if (selectedCount === files.length) {
        cb.checked = true;
        cb.indeterminate = false;
      } else {
        cb.checked = false;
        cb.indeterminate = true;
      }
    }
  }

  function updateSelectionAndToolbar(filteredFiles, pageFiles) {
    const selectedCount = state.selectedFiles.size;
    const isUnused = state.activeTab === "unused";

    dom.ignoreSelectedCount.textContent = String(selectedCount);
    dom.restoreSelectedCount.textContent = String(selectedCount);
    dom.deleteSelectedCount.textContent = String(selectedCount);
    dom.heroSelectedCount.textContent = String(selectedCount);

    dom.bulkIgnoreBtn.hidden = !isUnused;
    dom.bulkDeleteBtn.hidden = !isUnused;
    dom.bulkRestoreBtn.hidden = isUnused;

    const disableActions = selectedCount === 0 || state.isMutating ? "true" : "false";
    dom.bulkIgnoreBtn.setAttribute("aria-disabled", disableActions);
    dom.bulkDeleteBtn.setAttribute("aria-disabled", disableActions);
    dom.bulkRestoreBtn.setAttribute("aria-disabled", disableActions);

    const pageSelectedCount = pageFiles.filter((f) => state.selectedFiles.has(f)).length;
    if (pageFiles.length === 0 || pageSelectedCount === 0) {
      dom.selectAllCheckbox.checked = false;
      dom.selectAllCheckbox.indeterminate = false;
    } else if (pageSelectedCount === pageFiles.length) {
      dom.selectAllCheckbox.checked = true;
      dom.selectAllCheckbox.indeterminate = false;
    } else {
      dom.selectAllCheckbox.checked = false;
      dom.selectAllCheckbox.indeterminate = true;
    }

    syncFolderCheckboxes();

    const allPageSelected = pageFiles.length > 0 && pageSelectedCount === pageFiles.length;
    const hasMorePages = filteredFiles.length > pageFiles.length;

    if (allPageSelected && hasMorePages) {
      const filteredSelectedCount = filteredFiles.filter((f) => state.selectedFiles.has(f)).length;
      const allFilteredSelected = filteredSelectedCount === filteredFiles.length;

      dom.selectScopeBanner.hidden = false;
      if (allFilteredSelected) {
        dom.selectScopeText.textContent = `All ${filteredFiles.length} matching files are selected.`;
        dom.selectScopeAction.textContent = "Clear selection";
        dom.selectScopeAction.dataset.mode = "clear";
      } else {
        dom.selectScopeText.textContent = `All ${pageFiles.length} files on this page are selected.`;
        dom.selectScopeAction.textContent = `Select all ${filteredFiles.length} matching files`;
        dom.selectScopeAction.dataset.mode = "select-all";
      }
    } else {
      dom.selectScopeBanner.hidden = true;
    }
  }

  /* ------------------------------------------------------------
   * Rendering Workbench, Flat Rows & Grouped Folders
   * ------------------------------------------------------------ */

  function setStatus(mode, text) {
    dom.statusPill.setAttribute("data-state", mode);
    dom.statusText.textContent = text;
    dom.targetStatusText.textContent =
      mode === "scanning"
        ? "Scanning workspace…"
        : mode === "error"
          ? "Scan failed — retry rescan"
          : "Ready to review";

    const busy = mode === "scanning" ? "true" : "false";
    dom.rescanBtn.setAttribute("aria-busy", busy);
    dom.heroRescanBtn.setAttribute("aria-busy", busy);
  }

  function updateSummaryKPIs() {
    const unusedLen = state.unusedFiles.length;
    const ignoredLen = state.ignoredFiles.length;

    dom.navUnusedCount.textContent = String(unusedLen);
    dom.navIgnoredCount.textContent = String(ignoredLen);
    dom.heroUnusedCount.textContent = String(unusedLen);
    dom.heroIgnoredCount.textContent = String(ignoredLen);

    const tabTitle = state.activeTab === "unused" ? "Unused Files" : "Ignored Files";
    dom.workspaceHeading.textContent = tabTitle;
    const count = state.activeTab === "unused" ? unusedLen : ignoredLen;
    document.title = `${tabTitle} (${count}) | Bercy`;
  }

  function syncViewToggle() {
    dom.viewFlatBtn.setAttribute("aria-pressed", String(state.viewMode === "flat"));
    dom.viewGroupedBtn.setAttribute("aria-pressed", String(state.viewMode === "grouped"));
  }

  function createFileRow(filePath, mode, globalIndex, { grouped = false } = {}) {
    const info = splitFilePath(filePath);
    const li = document.createElement("li");
    li.className = "file-row";
    if (state.selectedFiles.has(filePath)) {
      li.classList.add("is-selected");
    }

    const checkboxId = `file-cb-${mode}-${globalIndex}`;
    const pathSpanId = `file-path-${mode}-${globalIndex}`;

    const checkWrap = document.createElement("label");
    checkWrap.className = "row-check-wrap";
    checkWrap.setAttribute("for", checkboxId);

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = checkboxId;
    checkbox.className = "file-checkbox-input";
    checkbox.value = filePath;
    checkbox.checked = state.selectedFiles.has(filePath);
    checkbox.setAttribute("aria-label", `Select ${info.fileName}`);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        state.selectedFiles.add(filePath);
        li.classList.add("is-selected");
      } else {
        state.selectedFiles.delete(filePath);
        li.classList.remove("is-selected");
      }
      const filtered = getFilteredFiles();
      const slice = getPageSlice(filtered);
      updateSelectionAndToolbar(filtered, slice.pageFiles);
    });
    checkWrap.appendChild(checkbox);

    const tile = document.createElement("span");
    tile.className = "ext-tile";
    tile.setAttribute("data-ext", info.ext);
    tile.setAttribute("aria-hidden", "true");
    tile.textContent = info.ext === "other" ? "FILE" : info.ext.slice(0, 4);

    // single-line-overflow: keep full path in DOM while hiding dir prefix visually in Grouped view
    const pathLabel = document.createElement("label");
    pathLabel.className = "file-path-label";
    pathLabel.setAttribute("for", checkboxId);
    pathLabel.title = filePath;

    const pathInline = document.createElement("span");
    pathInline.className = "file-path-inline";
    pathInline.id = pathSpanId;
    pathInline.setAttribute("translate", "no");

    const dirSpan = document.createElement("span");
    dirSpan.className = grouped ? "file-dir-prefix visually-hidden" : "file-dir-prefix";
    dirSpan.textContent = info.dirPrefix;

    const nameSpan = document.createElement("span");
    nameSpan.className = "file-name-main";
    nameSpan.textContent = info.fileName;

    pathInline.append(dirSpan, nameSpan);
    pathLabel.appendChild(pathInline);

    const actions = document.createElement("div");
    actions.className = "row-actions";

    const copyWrap = document.createElement("span");
    copyWrap.className = "copy-wrap";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "row-icon-btn copy-button";
    copyBtn.setAttribute("command", "--copy");
    copyBtn.setAttribute("commandfor", pathSpanId);
    copyBtn.setAttribute("aria-label", `Copy path for ${info.fileName}`);
    copyBtn.title = `Copy path for ${info.fileName}`;
    copyBtn.append(createSvgIcon("copy", "icon-copy"), createSvgIcon("check", "icon-check"));

    const copyTip = document.createElement("span");
    copyTip.className = "copy-tip";
    copyTip.setAttribute("role", "status");

    copyWrap.append(copyBtn, copyTip);
    actions.appendChild(copyWrap);

    if (mode === "unused") {
      const ignoreBtn = document.createElement("button");
      ignoreBtn.type = "button";
      ignoreBtn.className = "row-icon-btn";
      ignoreBtn.title = `Ignore ${info.fileName}`;
      ignoreBtn.setAttribute("aria-label", `Ignore ${info.fileName}`);
      ignoreBtn.appendChild(createSvgIcon("ignore"));
      ignoreBtn.addEventListener("click", () => promptIgnoreFile(filePath));

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "row-icon-btn is-danger";
      deleteBtn.title = `Delete ${info.fileName}`;
      deleteBtn.setAttribute("aria-label", `Delete ${info.fileName}`);
      deleteBtn.appendChild(createSvgIcon("delete"));
      deleteBtn.addEventListener("click", () => promptDeleteFile(filePath));

      actions.append(ignoreBtn, deleteBtn);
    } else {
      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "row-icon-btn is-restore";
      restoreBtn.title = `Restore ${info.fileName}`;
      restoreBtn.setAttribute("aria-label", `Restore ${info.fileName}`);
      restoreBtn.appendChild(createSvgIcon("restore"));
      restoreBtn.addEventListener("click", () => promptRestoreFile(filePath));

      actions.appendChild(restoreBtn);
    }

    li.append(checkWrap, tile, pathLabel, actions);
    return li;
  }

  function renderFlatList(container, slice) {
    const ul = document.createElement("ul");
    ul.className = "file-list";
    for (let i = 0; i < slice.pageFiles.length; i++) {
      ul.appendChild(createFileRow(slice.pageFiles[i], state.activeTab, slice.startIdx + i, { grouped: false }));
    }
    container.replaceChildren(ul);
  }

  function renderGroupedList(container, filteredFiles, slice) {
    const folderTotals = new Map();
    for (const f of filteredFiles) {
      const { dirKey } = splitFilePath(f);
      folderTotals.set(dirKey, (folderTotals.get(dirKey) ?? 0) + 1);
    }

    const groups = [];
    const groupMap = new Map();
    for (let i = 0; i < slice.pageFiles.length; i++) {
      const filePath = slice.pageFiles[i];
      const info = splitFilePath(filePath);
      let group = groupMap.get(info.dirKey);
      if (!group) {
        group = { dirKey: info.dirKey, dirDisplay: info.dirDisplay, items: [] };
        groupMap.set(info.dirKey, group);
        groups.push(group);
      }
      group.items.push({ filePath, globalIndex: slice.startIdx + i });
    }

    const fragment = document.createDocumentFragment();
    groups.forEach((group, groupIdx) => {
      const section = document.createElement("div");
      section.className = "folder-group";
      const isCollapsed = state.collapsedFolders.has(group.dirKey);
      section.setAttribute("data-collapsed", String(isCollapsed));

      const header = document.createElement("div");
      header.className = "folder-group-header";

      const groupFilePaths = group.items.map((it) => it.filePath);

      const cbWrap = document.createElement("label");
      cbWrap.className = "row-check-wrap";
      const groupCbId = `folder-cb-${state.activeTab}-${groupIdx}`;
      cbWrap.setAttribute("for", groupCbId);

      const groupCb = document.createElement("input");
      groupCb.type = "checkbox";
      groupCb.id = groupCbId;
      groupCb.className = "file-checkbox-input folder-checkbox";
      groupCb.setAttribute("aria-label", `Select files in ${group.dirDisplay}`);
      groupCb._groupFiles = groupFilePaths;
      groupCb.addEventListener("change", () => {
        if (groupCb.checked) {
          for (const f of groupFilePaths) state.selectedFiles.add(f);
        } else {
          for (const f of groupFilePaths) state.selectedFiles.delete(f);
        }
        renderWorkbench();
      });
      cbWrap.appendChild(groupCb);

      const groupListId = `group-list-${state.activeTab}-${groupIdx}`;
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "folder-toggle-btn";
      toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
      toggleBtn.setAttribute("aria-controls", groupListId);

      const chevron = createSvgIcon("chevron", "folder-chevron");
      const pathText = document.createElement("span");
      pathText.className = "folder-path-text";
      pathText.textContent = group.dirDisplay;
      pathText.title = group.dirDisplay;
      pathText.setAttribute("translate", "no");

      const totalInFolder = folderTotals.get(group.dirKey) ?? group.items.length;
      const badge = document.createElement("span");
      badge.className = "folder-count-badge";
      badge.textContent =
        totalInFolder > group.items.length
          ? `${group.items.length} of ${totalInFolder}`
          : String(group.items.length);

      toggleBtn.append(chevron, pathText, badge);

      const isFiltered = state.directoryFilter === group.dirKey;
      const filterBtn = document.createElement("button");
      filterBtn.type = "button";
      filterBtn.className = "folder-filter-btn";
      filterBtn.setAttribute("aria-pressed", String(isFiltered));
      filterBtn.setAttribute(
        "aria-label",
        isFiltered ? `Clear folder filter for ${group.dirDisplay}` : `Filter by folder ${group.dirDisplay}`,
      );
      filterBtn.textContent = isFiltered ? "Filtered ×" : "Filter";
      filterBtn.addEventListener("click", () => {
        state.directoryFilter = isFiltered ? null : group.dirKey;
        state.currentPage = 1;
        renderWorkbench();
      });

      header.append(cbWrap, toggleBtn, filterBtn);

      const ul = document.createElement("ul");
      ul.className = "file-list";
      ul.id = groupListId;
      ul.hidden = isCollapsed;

      for (const item of group.items) {
        ul.appendChild(createFileRow(item.filePath, state.activeTab, item.globalIndex, { grouped: true }));
      }

      toggleBtn.addEventListener("click", () => {
        const currentlyCollapsed = state.collapsedFolders.has(group.dirKey);
        if (currentlyCollapsed) {
          state.collapsedFolders.delete(group.dirKey);
        } else {
          state.collapsedFolders.add(group.dirKey);
        }
        const nextCollapsed = !currentlyCollapsed;
        section.setAttribute("data-collapsed", String(nextCollapsed));
        toggleBtn.setAttribute("aria-expanded", String(!nextCollapsed));
        ul.hidden = nextCollapsed;
      });

      section.append(header, ul);
      fragment.appendChild(section);
    });

    container.replaceChildren(fragment);
  }

  function renderWorkbench() {
    updateSummaryKPIs();
    syncViewToggle();

    const isUnused = state.activeTab === "unused";
    dom.panelUnused.hidden = !isUnused;
    dom.panelIgnored.hidden = isUnused;

    if (state.isScanning) {
      dom.unusedEmpty.hidden = true;
      dom.ignoredEmpty.hidden = true;
      dom.filteredEmpty.hidden = true;
      dom.filterBar.hidden = true;
      dom.paginationFooter.hidden = true;
      dom.rangeSummary.textContent = "Scanning…";
      updateSelectionAndToolbar([], []);
      return;
    }

    const sourceList = getActiveSourceList();
    renderFilterBar(sourceList);

    const filteredFiles = getFilteredFiles();
    const slice = getPageSlice(filteredFiles);
    syncUrlState();

    const container = isUnused ? dom.unusedFilesContainer : dom.ignoredFilesContainer;
    if (state.viewMode === "grouped") {
      renderGroupedList(container, filteredFiles, slice);
    } else {
      renderFlatList(container, slice);
    }

    const hasActiveFilter =
      state.searchQuery.trim() !== "" ||
      state.extensionFilter !== null ||
      state.directoryFilter !== null;

    dom.unusedEmpty.hidden = !(isUnused && sourceList.length === 0);
    dom.ignoredEmpty.hidden = !(!isUnused && sourceList.length === 0);
    dom.filteredEmpty.hidden = !(sourceList.length > 0 && filteredFiles.length === 0 && hasActiveFilter);
    container.hidden = slice.pageFiles.length === 0;

    renderPagination(slice);
    updateSelectionAndToolbar(filteredFiles, slice.pageFiles);
  }

  /* ------------------------------------------------------------
   * Tab Switching & WAI-ARIA Keyboard Navigation
   * ------------------------------------------------------------ */

  function syncTabGroup(tabs, targetTabId) {
    for (const tab of tabs) {
      const isSelected = tab.dataset.tabTarget === targetTabId;
      tab.setAttribute("aria-selected", String(isSelected));
      tab.setAttribute("tabindex", isSelected ? "0" : "-1");
    }
  }

  function switchTab(tabId) {
    if (tabId !== "unused" && tabId !== "ignored") return;
    if (state.activeTab === tabId) return;

    state.activeTab = tabId;
    state.selectedFiles.clear();
    state.collapsedFolders.clear();
    state.extensionFilter = null;
    state.directoryFilter = null;
    state.currentPage = 1;

    syncTabGroup([dom.navTabUnused, dom.navTabIgnored], tabId);
    renderWorkbench();
  }

  function wireTablist(container) {
    const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
    for (const tab of tabs) {
      tab.addEventListener("click", () => switchTab(tab.dataset.tabTarget));
      tab.addEventListener("keydown", (event) => {
        const index = tabs.indexOf(tab);
        let nextIndex = null;
        if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabs.length - 1;

        if (nextIndex !== null) {
          event.preventDefault();
          const nextTab = tabs[nextIndex];
          switchTab(nextTab.dataset.tabTarget);
          nextTab.focus();
        }
      });
    }
  }

  /* ------------------------------------------------------------
   * API Calls (100% Compatible with bin/cli.js)
   * ------------------------------------------------------------ */

  async function loadProjectMetadata() {
    try {
      const res = await fetch("/api/meta");
      if (!res.ok) return;
      const data = await res.json();

      dom.metaProjectName.textContent = data.projectName || "Current Project";
      dom.metaFrameworkVersion.textContent = `${data.framework || "Node.js"} ${data.version || ""}`.trim();
      dom.metaProjectName.hidden = false;
      dom.metaFrameworkVersion.hidden = false;
    } catch (err) {
      console.error("Failed to load project metadata", err);
    } finally {
      dom.metaSkeleton.hidden = true;
    }
  }

  async function scanWorkspace({ manual = false } = {}) {
    state.isScanning = true;
    setStatus("scanning", "Scanning…");

    try {
      const res = await fetch("/api/knip");
      const data = await res.json();

      if (res.status === 429) {
        showToast(data.error || "Scan already in progress. Please wait.", "warn");
        setStatus("ready", "Ready");
        state.isScanning = false;
        renderWorkbench();
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to scan workspace");
      }

      state.unusedFiles = Array.isArray(data.files) ? data.files : [];
      state.ignoredFiles = Array.isArray(data.ignored) ? data.ignored : [];

      const activeSet = new Set(getActiveSourceList());
      for (const f of Array.from(state.selectedFiles)) {
        if (!activeSet.has(f)) state.selectedFiles.delete(f);
      }

      setStatus("ready", "Ready");
      if (manual) {
        showToast(`Scan complete — ${state.unusedFiles.length} unused files found`);
      }
    } catch (err) {
      console.error(err);
      setStatus("error", "Scan failed");
      showToast("Failed to scan workspace. Check the local server terminal and retry.", "error");
    } finally {
      state.isScanning = false;
      document.querySelectorAll(".loading-skeleton-list").forEach((el) => el.remove());
      renderWorkbench();
    }
  }

  async function deleteFiles(filePaths) {
    const isSingle = filePaths.length === 1;
    const payload = isSingle ? { filePath: filePaths[0] } : { filePaths };

    const res = await fetch("/api/knip", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      showToast("Failed to delete file(s). Check file permissions and retry.", "error");
      return;
    }

    const removed = new Set(filePaths);
    state.unusedFiles = state.unusedFiles.filter((f) => !removed.has(f));
    for (const f of filePaths) state.selectedFiles.delete(f);
    renderWorkbench();

    const label = isSingle
      ? `${splitFilePath(filePaths[0]).fileName} deleted`
      : `${filePaths.length} files deleted`;
    showToast(label, "success");
  }

  async function ignoreFiles(filePaths) {
    const res = await fetch("/api/ignore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePaths }),
    });

    if (!res.ok) {
      showToast("Failed to ignore file(s). Please retry.", "error");
      return;
    }

    const ignoredSet = new Set(filePaths);
    state.unusedFiles = state.unusedFiles.filter((f) => !ignoredSet.has(f));
    for (const f of filePaths) {
      if (!state.ignoredFiles.includes(f)) state.ignoredFiles.push(f);
      state.selectedFiles.delete(f);
    }
    renderWorkbench();

    const label =
      filePaths.length === 1
        ? `${splitFilePath(filePaths[0]).fileName} ignored`
        : `${filePaths.length} files ignored`;
    showToast(label, "success");
  }

  async function restoreFiles(filePaths) {
    const res = await fetch("/api/unignore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filePaths }),
    });

    if (!res.ok) {
      showToast("Failed to restore file(s). Please retry.", "error");
      return;
    }

    const restoredSet = new Set(filePaths);
    state.ignoredFiles = state.ignoredFiles.filter((f) => !restoredSet.has(f));
    for (const f of filePaths) {
      if (!state.unusedFiles.includes(f)) state.unusedFiles.push(f);
      state.selectedFiles.delete(f);
    }
    renderWorkbench();

    const label =
      filePaths.length === 1
        ? `${splitFilePath(filePaths[0]).fileName} restored`
        : `${filePaths.length} files restored`;
    showToast(label, "success");
  }

  /* ------------------------------------------------------------
   * Confirmation Prompts
   * ------------------------------------------------------------ */

  function promptDeleteFile(filePath) {
    const { fileName } = splitFilePath(filePath);
    openConfirmModal({
      title: "Delete File",
      message: `Are you sure you want to permanently delete “${fileName}”? This action cannot be undone.`,
      confirmLabel: "Delete",
      variant: "delete",
      onConfirm: () => deleteFiles([filePath]),
    });
  }

  function promptBulkDelete() {
    if (dom.bulkDeleteBtn.getAttribute("aria-disabled") === "true") return;
    const files = Array.from(state.selectedFiles);
    openConfirmModal({
      title: "Delete Selected Files",
      message: `Are you sure you want to permanently delete ${files.length} file${files.length === 1 ? "" : "s"}? This action cannot be undone.`,
      confirmLabel: "Delete",
      variant: "delete",
      onConfirm: () => deleteFiles(files),
    });
  }

  function promptIgnoreFile(filePath) {
    const { fileName } = splitFilePath(filePath);
    openConfirmModal({
      title: "Ignore File",
      message: `Move “${fileName}” to .bercyignore? It will be hidden from Unused Files.`,
      confirmLabel: "Ignore",
      variant: "ignore",
      onConfirm: () => ignoreFiles([filePath]),
    });
  }

  function promptBulkIgnore() {
    if (dom.bulkIgnoreBtn.getAttribute("aria-disabled") === "true") return;
    const files = Array.from(state.selectedFiles);
    openConfirmModal({
      title: "Ignore Selected Files",
      message: `Move ${files.length} file${files.length === 1 ? "" : "s"} to .bercyignore?`,
      confirmLabel: "Ignore",
      variant: "ignore",
      onConfirm: () => ignoreFiles(files),
    });
  }

  function promptRestoreFile(filePath) {
    const { fileName } = splitFilePath(filePath);
    openConfirmModal({
      title: "Restore File",
      message: `Restore “${fileName}” back to Unused Files and remove it from .bercyignore?`,
      confirmLabel: "Restore",
      variant: "restore",
      onConfirm: () => restoreFiles([filePath]),
    });
  }

  function promptBulkRestore() {
    if (dom.bulkRestoreBtn.getAttribute("aria-disabled") === "true") return;
    const files = Array.from(state.selectedFiles);
    openConfirmModal({
      title: "Restore Selected Files",
      message: `Restore ${files.length} file${files.length === 1 ? "" : "s"} back to Unused Files?`,
      confirmLabel: "Restore",
      variant: "restore",
      onConfirm: () => restoreFiles(files),
    });
  }

  /* ------------------------------------------------------------
   * Event Wiring & Initialization
   * ------------------------------------------------------------ */

  function clearAllFilters() {
    state.searchQuery = "";
    state.extensionFilter = null;
    state.directoryFilter = null;
    state.currentPage = 1;
    dom.fileSearch.value = "";
    dom.clearSearchBtn.hidden = true;
    renderWorkbench();
  }

  function setViewMode(mode) {
    if (mode !== "flat" && mode !== "grouped") return;
    if (state.viewMode === mode) return;
    state.viewMode = mode;
    state.currentPage = 1;
    renderWorkbench();
  }

  function initEvents() {
    wireTablist(document.querySelector(".pill-tablist"));
    wireCopyCommands();

    dom.viewFlatBtn.addEventListener("click", () => setViewMode("flat"));
    dom.viewGroupedBtn.addEventListener("click", () => setViewMode("grouped"));

    dom.dirFilterSelect.addEventListener("change", () => {
      state.directoryFilter = dom.dirFilterSelect.value || null;
      state.currentPage = 1;
      renderWorkbench();
    });

    dom.emptySwitchUnusedBtn.addEventListener("click", () => {
      switchTab("unused");
      dom.navTabUnused.focus();
    });

    const handleRescan = () => {
      if (!state.isScanning) scanWorkspace({ manual: true });
    };
    dom.rescanBtn.addEventListener("click", handleRescan);
    dom.heroRescanBtn.addEventListener("click", handleRescan);
    dom.emptyRescanBtn.addEventListener("click", handleRescan);

    dom.fileSearch.addEventListener("input", () => {
      state.searchQuery = dom.fileSearch.value;
      state.currentPage = 1;
      dom.clearSearchBtn.hidden = state.searchQuery.length === 0;
      renderWorkbench();
    });

    dom.fileSearch.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (dom.fileSearch.value) {
          event.preventDefault();
          state.searchQuery = "";
          state.currentPage = 1;
          dom.fileSearch.value = "";
          dom.clearSearchBtn.hidden = true;
          renderWorkbench();
        } else {
          dom.fileSearch.blur();
        }
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (dom.modal && dom.modal.open) return;
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      dom.fileSearch.focus();
      dom.fileSearch.select();
    });

    dom.clearSearchBtn.addEventListener("click", () => {
      state.searchQuery = "";
      state.currentPage = 1;
      dom.fileSearch.value = "";
      dom.clearSearchBtn.hidden = true;
      dom.fileSearch.focus();
      renderWorkbench();
    });

    dom.emptyClearFiltersBtn.addEventListener("click", clearAllFilters);

    dom.selectAllCheckbox.addEventListener("change", () => {
      const filteredFiles = getFilteredFiles();
      const { pageFiles } = getPageSlice(filteredFiles);
      if (dom.selectAllCheckbox.checked) {
        for (const f of pageFiles) state.selectedFiles.add(f);
      } else {
        for (const f of pageFiles) state.selectedFiles.delete(f);
      }
      renderWorkbench();
    });

    dom.selectScopeAction.addEventListener("click", () => {
      const mode = dom.selectScopeAction.dataset.mode;
      const filteredFiles = getFilteredFiles();
      if (mode === "select-all") {
        for (const f of filteredFiles) state.selectedFiles.add(f);
      } else {
        state.selectedFiles.clear();
      }
      renderWorkbench();
    });

    dom.pageSizeSelect.addEventListener("change", () => {
      const nextSize = Number.parseInt(dom.pageSizeSelect.value, 10);
      state.pageSize = ALLOWED_PAGE_SIZES.has(nextSize) ? nextSize : 10;
      state.currentPage = 1;
      renderWorkbench();
    });

    dom.bulkIgnoreBtn.addEventListener("click", promptBulkIgnore);
    dom.bulkRestoreBtn.addEventListener("click", promptBulkRestore);
    dom.bulkDeleteBtn.addEventListener("click", promptBulkDelete);

    setupModalLifecycle();
  }

  document.addEventListener("DOMContentLoaded", () => {
    dom.copyrightYear.textContent = String(new Date().getFullYear());
    syncTabGroup([dom.navTabUnused, dom.navTabIgnored], state.activeTab);
    syncViewToggle();
    initEvents();
    loadProjectMetadata();
    scanWorkspace();
  });
})();
