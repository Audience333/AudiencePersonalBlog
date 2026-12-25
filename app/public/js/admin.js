(function () {
  "use strict";

  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfMeta ? csrfMeta.getAttribute("content") : "";
  var toastStack = document.getElementById("toast-stack");

  function toast(message, kind) {
    if (!toastStack) return;
    var el = document.createElement("div");
    el.className = "toast" + (kind ? " is-" + kind : "");
    el.textContent = message;
    toastStack.appendChild(el);
    window.setTimeout(function () { el.remove(); }, kind === "error" ? 7000 : 3200);
  }

  /* ---------- flash ---------- */
  document.querySelectorAll("[data-flash]").forEach(function (el) {
    var kind = el.getAttribute("data-flash");
    toast(el.textContent, kind === "err" ? "error" : "ok");
    if (kind === "ok") window.setTimeout(function () { el.hidden = true; }, 4200);
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete("ok");
      url.searchParams.delete("err");
      window.history.replaceState({}, "", url.pathname + (url.searchParams.toString() ? "?" + url.searchParams : "") + url.hash);
    } catch (e) { /* ignore */ }
  });

  /* ---------- 移动导航 ---------- */
  var menuButton = document.getElementById("admin-menu");
  var sidebar = document.getElementById("admin-sidebar");
  var backdrop = document.getElementById("admin-backdrop");

  function setMenu(open) {
    if (!sidebar || !menuButton || !backdrop) return;
    sidebar.classList.toggle("is-open", open);
    backdrop.hidden = !open;
    menuButton.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      var first = sidebar.querySelector("a");
      if (first) first.focus();
    } else {
      menuButton.focus();
    }
  }
  if (menuButton) {
    menuButton.addEventListener("click", function () {
      setMenu(!sidebar.classList.contains("is-open"));
    });
  }
  if (backdrop) backdrop.addEventListener("click", function () { setMenu(false); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && sidebar && sidebar.classList.contains("is-open")) setMenu(false);
  });

  document.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target.tagName === "IMG" && target.classList.contains("admin-link-avatar")) {
      target.replaceWith(document.createTextNode("—"));
    }
  }, true);

  /* ---------- 确认对话框 ---------- */
  var confirmDialog = document.createElement("dialog");
  confirmDialog.className = "dialog";
  confirmDialog.innerHTML =
    '<div class="dialog-head"><h2>请确认</h2></div>' +
    '<div class="dialog-body"><p class="confirm-message"></p></div>' +
    '<div class="dialog-actions"><button type="button" class="button" data-cancel>取消</button>' +
    '<button type="button" class="button-primary" data-ok>继续</button></div>';
  document.body.appendChild(confirmDialog);
  var pendingAction = null;
  var confirmMessage = confirmDialog.querySelector(".confirm-message");

  function askConfirm(message, action) {
    pendingAction = action || null;
    confirmMessage.textContent = message || "确认执行这个操作？";
    if (typeof confirmDialog.showModal === "function") confirmDialog.showModal();
    else if (window.confirm(confirmMessage.textContent)) {
      var run = pendingAction;
      pendingAction = null;
      if (run) run();
    }
  }
  confirmDialog.querySelector("[data-cancel]").addEventListener("click", function () {
    pendingAction = null;
    confirmDialog.close();
  });
  confirmDialog.querySelector("[data-ok]").addEventListener("click", function () {
    var action = pendingAction;
    pendingAction = null;
    confirmDialog.close();
    if (action) action();
  });
  confirmDialog.addEventListener("close", function () { pendingAction = null; });

  document.querySelectorAll("form[data-confirm]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      if (form.dataset.confirmed === "1") return;
      event.preventDefault();
      askConfirm(form.getAttribute("data-confirm"), function () {
        form.dataset.confirmed = "1";
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.submit();
      });
    });
  });

  /* ---------- 一次性防止重复提交 ---------- */
  document.querySelectorAll("form").forEach(function (form) {
    form.addEventListener("submit", function () {
      var submitter = form.querySelector('button[type="submit"]:not([disabled])');
      if (submitter && !form.dataset.confirmed) {
        submitter.dataset.originalText = submitter.textContent;
        window.setTimeout(function () {
          submitter.disabled = true;
          submitter.textContent = "处理中…";
        }, 0);
      }
    });
  });

  /* ---------- 对话框 ---------- */
  function setupDialog(dialog) {
    if (!dialog) return;
    dialog.querySelectorAll("[data-close-dialog]").forEach(function (button) {
      button.addEventListener("click", function () { dialog.close(); });
    });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
  }
  document.querySelectorAll("dialog.dialog").forEach(setupDialog);
  var importDialog = document.getElementById("import-dialog");
  if (importDialog && importDialog.hasAttribute("data-auto-open")) {
    if (typeof importDialog.showModal === "function") importDialog.showModal();
    else importDialog.setAttribute("open", "");
  }

  /* ---------- 编辑器 ---------- */
  var form = document.getElementById("editor-form");
  if (form) {
    var body = document.getElementById("f-body");
    var preview = document.getElementById("preview");
    var state = document.getElementById("save-state");
    var titleInput = document.getElementById("f-title");
    var summaryInput = document.getElementById("f-summary");
    var categoryInput = document.getElementById("f-category");
    var tagsInput = document.getElementById("f-tags");
    var slugInput = document.getElementById("f-slug");
    var statusSelect = document.getElementById("f-status");
    var publishedInput = document.getElementById("f-published");
    var coverInput = document.getElementById("f-cover");
    var featuredInput = form.querySelector('input[name="featured"]');
    var allowCommentsInput = form.querySelector('input[name="allow_comments"]');
    var extraInputs = {
      stack: document.getElementById("f-extra-stack"),
      status: document.getElementById("f-extra-status"),
      demo: document.getElementById("f-extra-demo"),
      repo: document.getElementById("f-extra-repo"),
      coverAlt: document.getElementById("f-extra-cover-alt"),
      raw: document.getElementById("f-extra-raw")
    };
    var saveDraftButton = form.querySelector('button[name="intent"][value="draft"]');
    var saveLocalButton = document.getElementById("save-local");
    var publishButton = form.querySelector('button[name="intent"][value="publish"]');
    var postId = form.getAttribute("data-post-id") || "";
    var isPublished = statusSelect && statusSelect.value === "published";
    var draftKey = postId ? "audience:draft:" + postId : "";
    var dirty = false;
    var saveTimer = null;
    var previewTimer = null;
    var previewAbort = null;
    var lastSavedAt = null;

    function setState(text, kind) {
      if (!state) return;
      state.textContent = text;
      state.classList.remove("is-dirty", "is-ok", "is-error");
      if (kind) state.classList.add("is-" + kind);
    }

    function applyExtraToInputs(extra) {
      var source = extra || {};
      var known = ["stack", "demo", "repo", "status", "cover_alt"];
      var unknown = {};
      Object.keys(source).forEach(function (key) { if (known.indexOf(key) === -1) unknown[key] = source[key]; });
      if (extraInputs.stack) extraInputs.stack.value = Array.isArray(source.stack) ? source.stack.join(", ") : (source.stack || "");
      if (extraInputs.status) extraInputs.status.value = source.status || "";
      if (extraInputs.demo) extraInputs.demo.value = source.demo || "";
      if (extraInputs.repo) extraInputs.repo.value = source.repo || "";
      if (extraInputs.coverAlt) extraInputs.coverAlt.value = source.cover_alt || "";
      if (extraInputs.raw) extraInputs.raw.value = Object.keys(unknown).length ? JSON.stringify(unknown, null, 2) : "";
    }

    function payload() {
      return {
        title: titleInput ? titleInput.value : "",
        summary: summaryInput ? summaryInput.value : "",
        body: body ? body.value : "",
        category: categoryInput ? categoryInput.value : "",
        tags: tagsInput ? tagsInput.value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean) : [],
        slug: slugInput ? slugInput.value.trim() : undefined,
        cover: coverInput ? coverInput.value.trim() : "",
        published_at: publishedInput ? publishedInput.value : "",
        featured: featuredInput ? featuredInput.checked : false,
        allow_comments: allowCommentsInput ? allowCommentsInput.checked : true,
        extra_stack: extraInputs.stack ? extraInputs.stack.value : "",
        extra_status: extraInputs.status ? extraInputs.status.value : "",
        extra_demo: extraInputs.demo ? extraInputs.demo.value : "",
        extra_repo: extraInputs.repo ? extraInputs.repo.value : "",
        extra_cover_alt: extraInputs.coverAlt ? extraInputs.coverAlt.value : "",
        extra_raw: extraInputs.raw ? extraInputs.raw.value : ""
      };
    }

    function markDirty() {
      dirty = true;
      form.setAttribute("data-dirty", "true");
      setState(isPublished ? "有未发布的修订" : "有未保存的更改", "dirty");
      snapshot();
      window.clearTimeout(saveTimer);
      if (postId && !isPublished) {
        saveTimer = window.setTimeout(autosave, 1400);
      }
    }

    function saveLocalCopy() {
      snapshot();
      lastSavedAt = new Date();
      setState("已保存到本机 · " + lastSavedAt.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }) + "（尚未更新线上）", "ok");
      toast("已保存到本机，点击“更新线上”后才会生效", "ok");
    }

    function snapshot() {
      if (!draftKey) return;
      try {
        localStorage.setItem(draftKey, JSON.stringify({ savedAt: Date.now(), values: payload() }));
      } catch (e) { /* ignore quota */ }
    }

    function restoreLocal() {
      if (!draftKey) return null;
      try {
        var raw = localStorage.getItem(draftKey);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        return parsed && parsed.values ? parsed : null;
      } catch (e) { return null; }
    }

    function renderPreview() {
      if (!preview || !body) return;
      if (previewAbort) previewAbort.abort();
      previewAbort = new AbortController();
      fetch("/admin/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ markdown: body.value }),
        signal: previewAbort.signal,
      })
        .then(function (res) {
          if (!res.ok) throw new Error("预览失败");
          return res.json();
        })
        .then(function (data) {
          preview.innerHTML = data.html || '<p class="muted">还没有内容。</p>';
          var label = document.querySelector('[data-editor-tab="preview"]');
          if (label) label.textContent = "预览 · " + data.words + " 字";
        })
        .catch(function (err) {
          if (err.name !== "AbortError") preview.innerHTML = '<p class="form-error">预览暂时不可用。</p>';
        });
    }

    function autosave() {
      if (!postId || isPublished) return;
      setState("正在保存…");
      fetch("/admin/posts/" + postId + "/autosave", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify(payload()),
      })
        .then(function (res) {
          if (!res.ok) throw new Error("自动保存失败");
          return res.json();
        })
        .then(function (data) {
          dirty = false;
          form.setAttribute("data-dirty", "false");
          lastSavedAt = new Date(data.savedAt || Date.now());
          setState("草稿已自动保存 · " + lastSavedAt.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }), "ok");
          if (draftKey) localStorage.removeItem(draftKey);
        })
        .catch(function () {
          setState("自动保存失败，内容已保留在本机，可重试", "error");
        });
    }

    [titleInput, summaryInput, categoryInput, tagsInput, slugInput, statusSelect, publishedInput,
      featuredInput, allowCommentsInput, extraInputs.stack, extraInputs.status, extraInputs.demo,
      extraInputs.repo, extraInputs.coverAlt, extraInputs.raw].forEach(function (input) {
      if (!input) return;
      input.addEventListener("input", markDirty);
      input.addEventListener("change", markDirty);
    });

    function updatePublishButtonLabel() {
      if (!publishButton || !statusSelect) return;
      if (statusSelect.value === "draft" && isPublished) publishButton.textContent = "设为不公开";
      else if (statusSelect.value === "scheduled") publishButton.textContent = "保存定时";
      else publishButton.textContent = isPublished ? "更新线上" : "发布";
    }
    if (statusSelect) {
      statusSelect.addEventListener("change", updatePublishButtonLabel);
      updatePublishButtonLabel();
    }

    if (saveLocalButton) saveLocalButton.addEventListener("click", saveLocalCopy);

    if (publishButton) {
      publishButton.addEventListener("click", function (event) {
        if (!isPublished || !statusSelect || statusSelect.value !== "draft" || form.dataset.unpublishConfirmed === "1") return;
        event.preventDefault();
        askConfirm("设为不公开后，读者将无法访问这篇文章。确认下线？", function () {
          form.dataset.unpublishConfirmed = "1";
          if (typeof form.requestSubmit === "function") form.requestSubmit(publishButton);
          else form.submit();
        });
      });
    }

    if (body) {
      body.addEventListener("input", function () {
        window.clearTimeout(previewTimer);
        previewTimer = window.setTimeout(renderPreview, 500);
      });
    }

    document.querySelectorAll("[data-editor-tab]").forEach(function (tab) {
      tab.addEventListener("click", function () {
        var mode = tab.getAttribute("data-editor-tab");
        document.querySelectorAll("[data-editor-tab]").forEach(function (t) {
          t.setAttribute("aria-selected", t === tab ? "true" : "false");
        });
        if (mode === "preview") {
          if (preview) preview.hidden = false;
          if (body) body.hidden = true;
          renderPreview();
        } else {
          if (preview) preview.hidden = true;
          if (body) body.hidden = false;
          if (body) body.focus();
        }
      });
    });

    if (preview && body) renderPreview();

    form.addEventListener("submit", function () {
      window.clearTimeout(saveTimer);
      dirty = false;
      form.setAttribute("data-dirty", "false");
      if (draftKey) localStorage.removeItem(draftKey);
    });

    document.addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (isPublished && saveLocalButton) saveLocalCopy();
        else if (saveDraftButton) saveDraftButton.click();
      }
    });

    window.addEventListener("beforeunload", function (event) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
      return "";
    });

    var local = restoreLocal();
    if (local && (isPublished || (local.values.body || "").length)) {
      var banner = document.createElement("div");
      banner.className = "flash flash-err";
      banner.style.display = "flex";
      banner.style.alignItems = "center";
      banner.style.justifyContent = "space-between";
      banner.style.gap = "12px";
      var text = document.createElement("span");
      text.textContent = "检测到本机保存的未发布内容（" + new Date(local.savedAt).toLocaleString("zh-CN") + "）。";
      var restore = document.createElement("button");
      restore.type = "button";
      restore.className = "button button-small";
      restore.textContent = "恢复本地内容";
      restore.addEventListener("click", function () {
        var v = local.values || {};
        if (titleInput) titleInput.value = v.title || titleInput.value;
        if (summaryInput) summaryInput.value = v.summary || "";
        if (body) body.value = v.body || "";
        if (categoryInput) categoryInput.value = v.category || "";
        if (tagsInput) tagsInput.value = (v.tags || []).join(", ");
        if (slugInput && v.slug !== undefined) slugInput.value = v.slug || "";
        if (coverInput && v.cover !== undefined) { coverInput.value = v.cover || ""; updateCoverPreview(); }
        if (publishedInput && v.published_at) publishedInput.value = v.published_at;
        if (featuredInput && v.featured !== undefined) featuredInput.checked = !!v.featured;
        if (allowCommentsInput && v.allow_comments !== undefined) allowCommentsInput.checked = !!v.allow_comments;
        if (extraInputs.stack && v.extra_stack !== undefined) extraInputs.stack.value = v.extra_stack || "";
        if (extraInputs.status && v.extra_status !== undefined) extraInputs.status.value = v.extra_status || "";
        if (extraInputs.demo && v.extra_demo !== undefined) extraInputs.demo.value = v.extra_demo || "";
        if (extraInputs.repo && v.extra_repo !== undefined) extraInputs.repo.value = v.extra_repo || "";
        if (extraInputs.coverAlt && v.extra_cover_alt !== undefined) extraInputs.coverAlt.value = v.extra_cover_alt || "";
        if (extraInputs.raw && v.extra_raw !== undefined) extraInputs.raw.value = v.extra_raw || "";
        banner.remove();
        markDirty();
        renderPreview();
      });
      banner.appendChild(text);
      banner.appendChild(restore);
      var head = document.querySelector(".editor-head");
      if (head && head.parentNode) head.parentNode.insertBefore(banner, head.nextSibling);
    }

    /* 导入 Markdown */
    var openImport = document.getElementById("open-import");
    var importFile = document.getElementById("import-file");
    var importParse = document.getElementById("import-parse");
    var importError = document.getElementById("import-error");
    var importResult = document.getElementById("import-result");

    if (openImport && importDialog) {
      openImport.addEventListener("click", function () {
        if (typeof importDialog.showModal === "function") importDialog.showModal();
        else importDialog.setAttribute("open", "");
        if (importFile) importFile.focus();
      });
    }

    if (importParse && importFile) {
      importParse.addEventListener("click", function () {
        if (importError) { importError.hidden = true; importError.textContent = ""; }
        var file = importFile.files && importFile.files[0];
        if (!file) {
          if (importError) { importError.hidden = false; importError.textContent = "请先选择一个 Markdown 文件。"; }
          return;
        }
        if (file.size > 2 * 1024 * 1024) {
          if (importError) { importError.hidden = false; importError.textContent = "文件超过 2 MiB 限制。"; }
          return;
        }
        var data = new FormData();
        data.append("file", file);
        importParse.disabled = true;
        importParse.textContent = "解析中…";
        fetch("/admin/api/import/parse", {
          method: "POST",
          headers: { "X-CSRF-Token": csrf },
          body: data,
        })
          .then(function (res) { return res.json().then(function (body) { return { ok: res.ok, body: body }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.body.error || "解析失败");
            var parsed = result.body;
            if (titleInput) titleInput.value = parsed.title || "";
            if (summaryInput) summaryInput.value = parsed.summary || "";
            if (body) body.value = parsed.body || "";
            if (categoryInput) categoryInput.value = (parsed.categories && parsed.categories[0]) || "";
            if (tagsInput) tagsInput.value = (parsed.tags || []).join(", ");
            if (slugInput && parsed.slug) slugInput.value = parsed.slug;
            setCover(parsed.cover || "");
            if (publishedInput && parsed.dateInput) publishedInput.value = parsed.dateInput + "T09:00";
            applyExtraToInputs(parsed.extra || {});
            if (featuredInput) featuredInput.checked = !!parsed.featured;

            if (importResult) {
              importResult.hidden = false;
              var warnings = (parsed.warnings || []).map(function (w) { return "<li>" + w.replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }) + "</li>"; }).join("");
              importResult.innerHTML = "<b>已填入编辑器：</b>" + parsed.title + "（" + parsed.body.length + " 字符）" +
                (warnings ? "<ul>" + warnings + "</ul>" : "");
            }
            markDirty();
            renderPreview();
            toast("Markdown 已导入编辑器，尚未保存", "ok");
          })
          .catch(function (err) {
            if (importError) { importError.hidden = false; importError.textContent = err.message; }
          })
          .then(function () {
            importParse.disabled = false;
            importParse.textContent = "解析并填入编辑器";
          });
      });
    }

    /* 图片插入与封面 */
    var mediaDialog = document.getElementById("media-dialog");
    var mediaPicker = document.getElementById("media-picker");
    var mediaStatus = document.getElementById("media-status");
    var mediaFileInput = document.getElementById("media-upload-file");
    var mediaAltInput = document.getElementById("media-upload-alt");
    var mediaUploadBtn = document.getElementById("media-upload-btn");
    var coverPreview = document.getElementById("cover-preview");
    var mediaMode = "insert";

    function updateCoverPreview() {
      if (!coverPreview) return;
      var url = coverInput ? coverInput.value.trim() : "";
      coverPreview.textContent = "";
      if (!url) { coverPreview.hidden = true; return; }
      var img = document.createElement("img");
      img.src = url;
      img.alt = "封面预览";
      img.loading = "lazy";
      img.addEventListener("error", function () { coverPreview.hidden = true; });
      coverPreview.appendChild(img);
      coverPreview.hidden = false;
    }

    function setCover(url) {
      if (!coverInput) return;
      coverInput.value = url || "";
      updateCoverPreview();
      markDirty();
    }

    if (coverInput) {
      coverInput.addEventListener("input", function () {
        updateCoverPreview();
        markDirty();
      });
      updateCoverPreview();
    }

    function imageMarkdown(url, alt) {
      var a = String(alt || "").replace(/[\[\]]/g, "").replace(/\s+/g, " ").trim();
      if (!a) return "![](" + url + ")";
      var title = a.replace(/"/g, "");
      return "![" + a + "](" + url + ' "' + title + '")';
    }

    function insertAtCursor(text) {
      if (!body) return;
      var start = typeof body.selectionStart === "number" ? body.selectionStart : body.value.length;
      var end = typeof body.selectionEnd === "number" ? body.selectionEnd : start;
      var before = body.value.slice(0, start);
      var after = body.value.slice(end);
      var prefix = before && !/\n$/.test(before) ? "\n" : "";
      var suffix = after && !/^\n/.test(after) ? "\n" : "";
      var inserted = prefix + text + suffix;
      body.value = before + inserted + after;
      var pos = (before + inserted).length;
      body.focus();
      body.setSelectionRange(pos, pos);
      body.dispatchEvent(new Event("input", { bubbles: true }));
      renderPreview();
    }

    function renderMediaPicker(items) {
      if (!mediaPicker) return;
      mediaPicker.textContent = "";
      if (!items.length) {
        var empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "媒体库还没有图片，可以在上方上传。";
        mediaPicker.appendChild(empty);
        return;
      }
      items.forEach(function (item) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "media-pick";
        button.title = item.alt || item.original_name;
        var img = document.createElement("img");
        img.src = item.thumb || item.url;
        img.alt = item.alt || "";
        img.loading = "lazy";
        var name = document.createElement("span");
        name.textContent = item.original_name;
        var cats = document.createElement("span");
        cats.className = "media-pick-cats";
        if (item.articles && item.articles.length) {
          cats.textContent = "文章：" + item.articles.map(function (a) {
            return [a.archive_id, a.title].filter(Boolean).join(" ");
          }).join(" / ");
        } else {
          cats.textContent = (item.usages && item.usages.pages && item.usages.pages.length) ? "页面" : "未使用";
        }
        button.appendChild(img);
        button.appendChild(name);
        button.appendChild(cats);
        button.addEventListener("click", function () {
          if (mediaMode === "cover") {
            setCover(item.url);
            if (mediaDialog) mediaDialog.close();
            toast("封面已更新", "ok");
            return;
          }
          insertAtCursor(imageMarkdown(item.url, item.alt || item.original_name));
          if (mediaDialog) mediaDialog.close();
          toast("图片已插入正文", "ok");
        });
        mediaPicker.appendChild(button);
      });
    }

    function loadMediaPicker() {
      if (!mediaPicker) return;
      if (mediaStatus) mediaStatus.textContent = "正在载入媒体库…";
      fetch("/admin/api/media")
        .then(function (res) {
          if (!res.ok) throw new Error("媒体库载入失败");
          return res.json();
        })
        .then(function (data) {
          renderMediaPicker(data.media || []);
          if (mediaStatus) {
            mediaStatus.textContent = (data.media || []).length
              ? "点击图片插入正文；带说明的图片会生成图注。"
              : "还没有图片，可以在上方上传。";
          }
        })
        .catch(function () {
          if (mediaStatus) mediaStatus.textContent = "媒体库载入失败，请稍后重试。";
        });
    }

    function openMedia(mode) {
      if (!mediaDialog) return;
      mediaMode = mode;
      var heading = document.getElementById("media-dialog-title");
      if (heading) heading.textContent = mode === "cover" ? "选择封面" : "插入图片";
      if (mediaAltInput) mediaAltInput.value = "";
      if (mediaFileInput) mediaFileInput.value = "";
      loadMediaPicker();
      if (typeof mediaDialog.showModal === "function") mediaDialog.showModal();
      else mediaDialog.setAttribute("open", "");
    }

    function uploadImage(file, alt, mode) {
      if (!file || !/^image\//.test(file.type)) {
        toast("请选择图片文件", "error");
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast("图片不能超过 10 MiB", "error");
        return;
      }
      var data = new FormData();
      data.append("file", file);
      data.append("alt", alt || "");
      if (mediaStatus) mediaStatus.textContent = "正在上传…";
      if (mediaUploadBtn) mediaUploadBtn.disabled = true;
      fetch("/admin/api/media", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
        body: data,
      })
        .then(function (res) {
          return res.json().then(function (body) { return { ok: res.ok, body: body }; });
        })
        .then(function (result) {
          if (!result.ok) throw new Error(result.body.error || "上传失败");
          var item = result.body.media;
          if (mode === "cover") {
            setCover(item.url);
            toast("封面已更新", "ok");
          } else {
            insertAtCursor(imageMarkdown(item.url, alt || item.alt || item.original_name));
            toast("图片已插入正文", "ok");
          }
          if (mediaDialog) mediaDialog.close();
        })
        .catch(function (err) {
          if (mediaStatus) mediaStatus.textContent = err.message;
          toast(err.message, "error");
        })
        .then(function () {
          if (mediaUploadBtn) mediaUploadBtn.disabled = false;
        });
    }

    var openMediaButton = document.getElementById("open-media");
    var chooseCoverButton = document.getElementById("choose-cover");
    if (openMediaButton) openMediaButton.addEventListener("click", function () { openMedia("insert"); });
    if (chooseCoverButton) chooseCoverButton.addEventListener("click", function () { openMedia("cover"); });

    if (mediaUploadBtn && mediaFileInput) {
      mediaUploadBtn.addEventListener("click", function () {
        var file = mediaFileInput.files && mediaFileInput.files[0];
        if (!file) {
          if (mediaStatus) mediaStatus.textContent = "请先选择一张图片。";
          return;
        }
        uploadImage(file, mediaAltInput ? mediaAltInput.value : "", mediaMode);
      });
    }

    if (body) {
      body.addEventListener("dragover", function (event) {
        if (!event.dataTransfer || !Array.prototype.some.call(event.dataTransfer.types || [], function (t) { return t === "Files"; })) return;
        event.preventDefault();
        body.classList.add("is-dragover");
      });
      body.addEventListener("dragleave", function () { body.classList.remove("is-dragover"); });
      body.addEventListener("drop", function (event) {
        var files = Array.prototype.slice.call(event.dataTransfer ? event.dataTransfer.files : [])
          .filter(function (f) { return /^image\//.test(f.type); });
        if (!files.length) return;
        event.preventDefault();
        body.classList.remove("is-dragover");
        uploadImage(files[0], "", "insert");
      });
    }

    function clipboardImageFiles(data) {
      var files = [];
      var seen = {};
      function add(file) {
        if (!file || !/^image\//i.test(file.type || "")) return;
        var key = [file.name || "", file.size || 0, file.type || "", file.lastModified || 0].join(":");
        if (seen[key]) return;
        seen[key] = true;
        files.push(file);
      }
      if (!data) return files;
      if (data.items && data.items.length) {
        Array.prototype.forEach.call(data.items, function (item) {
          if (!item || item.kind !== "file" || !/^image\//i.test(item.type || "")) return;
          var file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
          if (file) add(file);
        });
      }
      if (data.files && data.files.length) Array.prototype.forEach.call(data.files, add);
      return files;
    }

    document.addEventListener("paste", function (event) {
      var target = event.target;
      var inEditorForm = !!(target && target.closest && target.closest("#editor-form"));
      var editingField = !!(target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      var allowed = target === body || target === document.body || target === document.documentElement ||
        (inEditorForm && !editingField);
      if (!allowed) return;
      var files = clipboardImageFiles(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      uploadImage(files[0], "", "insert");
    });

    function readClipboardImage() {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
        return Promise.reject(new Error("unsupported"));
      }
      return navigator.clipboard.read().then(function (items) {
        var found = null;
        for (var i = 0; i < items.length && !found; i++) {
          var types = items[i].types || [];
          for (var j = 0; j < types.length; j++) {
            if (/^image\//i.test(types[j])) { found = { item: items[i], type: types[j] }; break; }
          }
        }
        if (!found) throw new Error("no image");
        return found.item.getType(found.type).then(function (blob) {
          var ext = (found.type.split("/")[1] || "png").replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
          if (ext === "jpeg") ext = "jpg";
          var name = "clipboard-" + Date.now() + "." + ext;
          try {
            return new File([blob], name, { type: found.type });
          } catch (e) {
            try { blob.name = name; } catch (ignore) { /* ignore */ }
            return blob;
          }
        });
      });
    }

    function pasteFromClipboard(mode) {
      readClipboardImage()
        .then(function (file) {
          if (mediaStatus) mediaStatus.textContent = "正在上传剪贴板图片…";
          uploadImage(file, "", mode);
        })
        .catch(function (err) {
          var message = "无法读取剪贴板，请在正文中按 Ctrl / ⌘ + V 粘贴截图";
          if (err && err.name === "NotAllowedError") message = "未获得剪贴板权限，请在正文中按 Ctrl / ⌘ + V 粘贴截图";
          else if (err && err.message === "no image") message = "剪贴板里没有图片，请先复制图片或截图";
          toast(message, "error");
        });
    }

    var pasteImageButton = document.getElementById("paste-image");
    if (pasteImageButton) pasteImageButton.addEventListener("click", function () { pasteFromClipboard("insert"); });
    var mediaPasteButton = document.getElementById("media-paste-clipboard");
    if (mediaPasteButton) mediaPasteButton.addEventListener("click", function () { pasteFromClipboard(mediaMode); });
  }

  /* ---------- 页面预览 ---------- */
  var pageForm = document.getElementById("page-form");
  if (pageForm) {
    var pageBody = document.getElementById("page-body");
    var pagePreview = document.getElementById("page-preview-body");
    var pageCsrf = pageForm.getAttribute("data-preview-csrf") || csrf;
    var pageTimer = null;
    var pageAbort = null;
    function renderPagePreview() {
      if (!pageBody || !pagePreview) return;
      if (pageAbort) pageAbort.abort();
      pageAbort = new AbortController();
      fetch("/admin/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": pageCsrf },
        body: JSON.stringify({ markdown: pageBody.value }),
        signal: pageAbort.signal,
      })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          pagePreview.innerHTML = data.html || '<p class="muted">' + (pagePreview.getAttribute("data-empty") || "") + "</p>";
        })
        .catch(function () { /* keep old preview */ });
    }
    if (pageBody) {
      pageBody.addEventListener("input", function () {
        window.clearTimeout(pageTimer);
        pageTimer = window.setTimeout(renderPagePreview, 500);
      });
      renderPagePreview();
    }
  }

  /* ---------- 复制 ---------- */
  function copy(text, okMessage) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast(okMessage || "已复制", "ok"); })
        .catch(function () { legacyCopy(text, okMessage); });
    } else {
      legacyCopy(text, okMessage);
    }
  }
  function legacyCopy(text, okMessage) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); toast(okMessage || "已复制", "ok"); }
    catch (e) { toast("复制失败，请手动选择", "error"); }
    area.remove();
  }
  document.querySelectorAll("[data-copy-text]").forEach(function (button) {
    button.addEventListener("click", function () {
      copy(button.getAttribute("data-copy-text"), "URL 已复制");
    });
  });
  document.querySelectorAll("[data-copy-markdown]").forEach(function (button) {
    button.addEventListener("click", function () {
      var url = button.getAttribute("data-copy-markdown");
      var alt = button.getAttribute("data-copy-alt") || "";
      copy("![" + alt + "](" + url + ")", "Markdown 已复制");
    });
  });
  document.addEventListener("click", function (event) {
    var button = event.target.closest ? event.target.closest("[data-copy-code]") : null;
    if (!button) return;
    var block = button.closest(".code-block");
    var code = block ? block.querySelector("pre code") : null;
    if (code) copy(code.textContent || "", "代码已复制");
  });

  /* ---------- 站点设置：可重复行（导航 / 歌单 / 页脚链接） ---------- */
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var addButton = target.closest("[data-add-row]");
    if (addButton) {
      var container = document.querySelector(addButton.getAttribute("data-add-row"));
      var template = document.querySelector(addButton.getAttribute("data-template"));
      if (container && template) {
        container.appendChild(template.content.cloneNode(true));
        var rows = container.querySelectorAll(".repeater-row");
        var last = rows[rows.length - 1];
        var firstInput = last ? last.querySelector("input, select") : null;
        if (firstInput) firstInput.focus();
      }
      return;
    }
    var removeButton = target.closest("[data-remove-row]");
    if (removeButton) {
      var removable = removeButton.closest(".repeater-row");
      if (removable) removable.remove();
      return;
    }
    var upButton = target.closest("[data-move-up]");
    if (upButton) {
      var upRow = upButton.closest(".repeater-row");
      if (upRow && upRow.previousElementSibling) upRow.parentNode.insertBefore(upRow, upRow.previousElementSibling);
      return;
    }
    var downButton = target.closest("[data-move-down]");
    if (downButton) {
      var downRow = downButton.closest(".repeater-row");
      if (downRow && downRow.nextElementSibling) downRow.parentNode.insertBefore(downRow.nextElementSibling, downRow);
      return;
    }
    var previewButton = target.closest("[data-preview-music]");
    if (previewButton) {
      var row = previewButton.closest(".repeater-row");
      if (!row) return;
      var urlInput = row.querySelector('input[name="music_url"]');
      var player = row.querySelector(".music-preview");
      if (!urlInput || !player) return;
      var url = urlInput.value.trim();
      if (!url) {
        toast("请先填写音频地址", "error");
        return;
      }
      if (!player.hidden && player.getAttribute("data-src") === url) {
        player.pause();
        return;
      }
      document.querySelectorAll(".music-preview").forEach(function (other) {
        if (other !== player) other.pause();
      });
      player.hidden = false;
      if (player.getAttribute("data-src") !== url) {
        player.setAttribute("data-src", url);
        player.src = url;
      }
      var playPromise = player.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(function () { toast("无法播放，请检查音频地址", "error"); });
      }
    }
  });

  /* ---------- 站点设置：媒体库图片选择 ---------- */
  var settingsPicker = null;
  function ensureSettingsPicker() {
    if (settingsPicker) return settingsPicker;
    var dialog = document.createElement("dialog");
    dialog.className = "dialog media-dialog";
    dialog.innerHTML =
      '<div class="dialog-head"><h2>选择图片</h2><button type="button" class="dialog-close" aria-label="关闭">×</button></div>' +
      '<div class="dialog-body"><p class="muted">点击图片填入路径；上传新图请前往媒体库。</p><div class="media-picker"></div></div>' +
      '<div class="dialog-actions"><button type="button" class="button" data-close-picker>关闭</button></div>';
    document.body.appendChild(dialog);
    dialog.querySelectorAll(".dialog-close, [data-close-picker]").forEach(function (button) {
      button.addEventListener("click", function () { dialog.close(); });
    });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
    settingsPicker = dialog;
    return dialog;
  }
  function openSettingsPicker(inputId) {
    var input = document.getElementById(inputId);
    if (!input) return;
    var dialog = ensureSettingsPicker();
    var grid = dialog.querySelector(".media-picker");
    grid.textContent = "";
    var loading = document.createElement("p");
    loading.className = "muted";
    loading.textContent = "正在载入媒体库…";
    grid.appendChild(loading);
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    fetch("/admin/api/media")
      .then(function (res) {
        if (!res.ok) throw new Error("媒体库载入失败");
        return res.json();
      })
      .then(function (data) {
        grid.textContent = "";
        var items = data.media || [];
        if (!items.length) {
          var empty = document.createElement("p");
          empty.className = "muted";
          empty.textContent = "媒体库还没有图片，请先到媒体库上传。";
          grid.appendChild(empty);
          return;
        }
        items.forEach(function (item) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "media-pick";
          button.title = item.alt || item.original_name;
          var img = document.createElement("img");
          img.src = item.thumb || item.url;
          img.alt = item.alt || "";
          img.loading = "lazy";
          var name = document.createElement("span");
          name.textContent = item.original_name;
          button.appendChild(img);
          button.appendChild(name);
          button.addEventListener("click", function () {
            input.value = item.url;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
            dialog.close();
            toast("已填入图片路径", "ok");
          });
          grid.appendChild(button);
        });
      })
      .catch(function () {
        grid.textContent = "媒体库载入失败，请稍后重试。";
      });
  }
  document.querySelectorAll("[data-media-pick]").forEach(function (button) {
    button.addEventListener("click", function () {
      openSettingsPicker(button.getAttribute("data-media-pick"));
    });
  });
})();
