(function () {
  "use strict";

  var form = document.getElementById("comment-form");
  var parentInput = document.getElementById("comment-parent");
  var replyNote = document.getElementById("comment-reply-note");
  var body = document.getElementById("comment-body");
  var cancel = document.getElementById("comment-reply-cancel");

  function resetReply() {
    if (!parentInput) return;
    parentInput.value = "";
    if (replyNote) replyNote.hidden = true;
    if (cancel) cancel.hidden = true;
  }

  document.addEventListener("click", function (event) {
    var button = event.target.closest ? event.target.closest("[data-reply-to]") : null;
    if (!button) return;
    event.preventDefault();
    if (!parentInput || !form) return;
    parentInput.value = button.getAttribute("data-reply-to");
    if (replyNote) {
      replyNote.hidden = false;
      var nick = button.getAttribute("data-reply-nick") || "";
      replyNote.querySelector("span").textContent = nick ? "正在回复 " + nick : "正在回复该评论";
    }
    if (cancel) cancel.hidden = false;
    if (body) {
      body.focus();
      body.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  });

  if (cancel) cancel.addEventListener("click", resetReply);
  if (form) {
    form.addEventListener("submit", function () {
      var submit = form.querySelector('button[type="submit"]');
      if (submit) {
        submit.disabled = true;
        submit.dataset.label = submit.textContent;
        submit.textContent = "正在提交…";
      }
    });
  }

  // 友链头像加载失败时移除图片，露出底层的首字母占位（error 不冒泡，用捕获阶段）
  document.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target.tagName === "IMG" && target.classList.contains("link-avatar-img")) {
      var parent = target.parentElement;
      target.remove();
      if (parent) parent.classList.remove("has-avatar");
    }
  }, true);

  /* ---------- 复制文本 / 代码 ---------- */
  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    area.remove();
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function flashButton(button, ok, okText, failText) {
    if (!button) return;
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.textContent = ok ? (okText || "已复制") : (failText || "复制失败");
    button.classList.toggle("is-copied", !!ok);
    window.clearTimeout(button._flashTimer);
    button._flashTimer = window.setTimeout(function () {
      button.textContent = button.dataset.label || "复制";
      button.classList.remove("is-copied");
    }, 1600);
  }

  document.addEventListener("click", function (event) {
    var copyBtn = event.target.closest ? event.target.closest("[data-copy-value]") : null;
    if (copyBtn) {
      copyText(copyBtn.getAttribute("data-copy-value") || "").then(function (ok) { flashButton(copyBtn, ok); });
      return;
    }
    var codeBtn = event.target.closest ? event.target.closest("[data-copy-code]") : null;
    if (codeBtn) {
      var block = codeBtn.closest(".code-block");
      var code = block ? block.querySelector("pre code") : null;
      if (!code) return;
      copyText(code.textContent || "").then(function (ok) { flashButton(codeBtn, ok); });
    }
  });

  /* ---------- 图片灯箱 ---------- */
  var articleImages = Array.prototype.slice.call(document.querySelectorAll("#post-body img, .post-cover img"));
  if (articleImages.length && document.body.dataset.lightbox !== "0") {
    var lightbox = document.createElement("dialog");
    lightbox.className = "lightbox";
    lightbox.setAttribute("aria-label", "图片查看器");
    var lbImg = document.createElement("img");
    lbImg.className = "lightbox-img";
    lbImg.alt = "";
    var lbCaption = document.createElement("p");
    lbCaption.className = "lightbox-caption";
    var lbCount = document.createElement("span");
    lbCount.className = "lightbox-count";
    var lbClose = document.createElement("button");
    lbClose.type = "button";
    lbClose.className = "lightbox-close";
    lbClose.setAttribute("aria-label", "关闭大图");
    lbClose.textContent = "关闭 ESC";
    var lbPrev = document.createElement("button");
    lbPrev.type = "button";
    lbPrev.className = "lightbox-nav lightbox-prev";
    lbPrev.setAttribute("aria-label", "上一张");
    lbPrev.textContent = "←";
    var lbNext = document.createElement("button");
    lbNext.type = "button";
    lbNext.className = "lightbox-nav lightbox-next";
    lbNext.setAttribute("aria-label", "下一张");
    lbNext.textContent = "→";
    var lbStage = document.createElement("div");
    lbStage.className = "lightbox-stage";
    lbStage.appendChild(lbImg);
    lightbox.appendChild(lbClose);
    lightbox.appendChild(lbPrev);
    lightbox.appendChild(lbStage);
    lightbox.appendChild(lbNext);
    var lbFoot = document.createElement("div");
    lbFoot.className = "lightbox-foot";
    lbFoot.appendChild(lbCaption);
    lbFoot.appendChild(lbCount);
    lightbox.appendChild(lbFoot);
    document.body.appendChild(lightbox);

    var currentImage = -1;
    var lastImageTrigger = null;

    function imageCaption(img) {
      var fig = img.closest("figure");
      var cap = fig ? fig.querySelector("figcaption") : null;
      return (cap && cap.textContent.trim()) || img.alt || "";
    }

    function showImage(index) {
      var total = articleImages.length;
      currentImage = (index + total) % total;
      var img = articleImages[currentImage];
      lbImg.src = img.getAttribute("data-full") || img.currentSrc || img.src;
      lbImg.alt = img.alt || "";
      lbCaption.textContent = imageCaption(img);
      lbCaption.hidden = !lbCaption.textContent;
      lbCount.textContent = total > 1 ? (currentImage + 1) + " / " + total : "";
      var multiple = total > 1;
      lbPrev.hidden = !multiple;
      lbNext.hidden = !multiple;
    }

    function openLightbox(index, trigger) {
      lastImageTrigger = trigger || null;
      showImage(index);
      if (typeof lightbox.showModal === "function") lightbox.showModal();
      else lightbox.setAttribute("open", "");
      window.setTimeout(function () { lbClose.focus(); }, 20);
    }

    function closeLightbox() {
      if (!lightbox.open) return;
      if (typeof lightbox.close === "function") lightbox.close();
      else { lightbox.removeAttribute("open"); restoreImageFocus(); }
    }

    function restoreImageFocus() {
      if (lastImageTrigger && typeof lastImageTrigger.focus === "function") lastImageTrigger.focus();
      lastImageTrigger = null;
    }

    articleImages.forEach(function (img, index) {
      img.setAttribute("tabindex", "0");
      img.setAttribute("role", "button");
      img.setAttribute("aria-label", (img.alt || "文章图片") + "，查看大图");
      img.classList.add("is-zoomable");
      img.addEventListener("click", function () { openLightbox(index, img); });
      img.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openLightbox(index, img);
        }
      });
    });
    lbClose.addEventListener("click", closeLightbox);
    lbPrev.addEventListener("click", function () { showImage(currentImage - 1); });
    lbNext.addEventListener("click", function () { showImage(currentImage + 1); });
    lightbox.addEventListener("click", function (event) {
      if (event.target === lightbox) closeLightbox();
    });
    lightbox.addEventListener("close", restoreImageFocus);
    lightbox.addEventListener("keydown", function (event) {
      if (event.key === "ArrowLeft") { event.preventDefault(); showImage(currentImage - 1); }
      else if (event.key === "ArrowRight") { event.preventDefault(); showImage(currentImage + 1); }
    });
  }

  /* ---------- 文章阅读进度 / 回到顶部 / 目录高亮 ---------- */
  var postBody = document.getElementById("post-body");
  if (postBody) {
    var pageFlags = document.body.dataset;
    var progress = null;
    var progressBar = null;
    var backTop = null;
    if (pageFlags.progress !== "0") {
      progress = document.createElement("div");
      progress.className = "reading-progress";
      progress.setAttribute("aria-hidden", "true");
      progressBar = document.createElement("span");
      progress.appendChild(progressBar);
      document.body.appendChild(progress);
    }
    if (pageFlags.backTop !== "0") {
      backTop = document.createElement("button");
      backTop.type = "button";
      backTop.className = "back-to-top";
      backTop.setAttribute("aria-label", "回到顶部");
      backTop.title = "回到顶部";
      backTop.textContent = "↑";
      document.body.appendChild(backTop);
      backTop.addEventListener("click", function () {
        var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      });
    }

    var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".post-toc a[href^='#']"));
    var tocTargets = tocLinks.map(function (link) {
      var id = decodeURIComponent(link.getAttribute("href").slice(1));
      var el = document.getElementById(id);
      return el ? { link: link, el: el } : null;
    }).filter(Boolean);

    if (tocLinks.length && pageFlags.floatingToc !== "0") {
      var tocDialog = document.createElement("dialog");
      tocDialog.className = "toc-dialog";
      tocDialog.setAttribute("aria-label", "文章目录");
      var tocHead = document.createElement("div");
      tocHead.className = "toc-dialog-head";
      var tocLabel = document.createElement("span");
      tocLabel.textContent = "文章目录";
      var tocClose = document.createElement("button");
      tocClose.type = "button";
      tocClose.className = "toc-dialog-close";
      tocClose.textContent = "关闭 ESC";
      tocClose.addEventListener("click", function () { tocDialog.close(); });
      tocHead.appendChild(tocLabel);
      tocHead.appendChild(tocClose);
      var tocList = document.createElement("ol");
      tocList.className = "toc-dialog-list";
      tocLinks.forEach(function (link) {
        var item = document.createElement("li");
        var sourceItem = link.parentElement;
        if (sourceItem && sourceItem.className) item.className = sourceItem.className;
        var anchor = document.createElement("a");
        anchor.href = link.getAttribute("href");
        anchor.textContent = link.textContent;
        anchor.addEventListener("click", function () { if (tocDialog.open) tocDialog.close(); });
        item.appendChild(anchor);
        tocList.appendChild(item);
      });
      tocDialog.appendChild(tocHead);
      tocDialog.appendChild(tocList);
      document.body.appendChild(tocDialog);
      tocDialog.addEventListener("click", function (event) {
        if (event.target === tocDialog) tocDialog.close();
      });
      var tocToggle = document.createElement("button");
      tocToggle.type = "button";
      tocToggle.className = "toc-toggle";
      tocToggle.setAttribute("aria-label", "打开文章目录");
      tocToggle.title = "文章目录";
      tocToggle.textContent = "目录";
      tocToggle.addEventListener("click", function () {
        if (typeof tocDialog.showModal === "function") tocDialog.showModal();
        else tocDialog.setAttribute("open", "");
      });
      document.body.appendChild(tocToggle);
    }
    var ticking = false;

    function updateReadingChrome() {
      ticking = false;
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (progressBar) progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
      if (backTop) backTop.classList.toggle("is-visible", window.scrollY > 640);
      if (tocTargets.length) {
        var active = null;
        tocTargets.forEach(function (item) {
          if (item.el.getBoundingClientRect().top <= 120) active = item;
        });
        tocTargets.forEach(function (item) {
          var on = item === active;
          item.link.classList.toggle("is-active", on);
          if (on) item.link.setAttribute("aria-current", "location");
          else item.link.removeAttribute("aria-current");
        });
      }
    }

    function requestScrollUpdate() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateReadingChrome);
    }

    window.addEventListener("scroll", requestScrollUpdate, { passive: true });
    window.addEventListener("resize", requestScrollUpdate);
    updateReadingChrome();
  }

  /* ---------- 资源库：把 Markdown 列表增强为资源卡片 ---------- */
  var resourceProse = document.querySelector(".page-resource .resource-article .prose");
  if (resourceProse) {
    Array.prototype.forEach.call(resourceProse.querySelectorAll("li"), function (item) {
      var link = item.querySelector("a");
      if (!link) return;
      var rest = "";
      var node = link.nextSibling;
      while (node) {
        rest += node.textContent || "";
        node = node.nextSibling;
      }
      rest = rest.replace(/^\s*(?:——|—|–|-|:|：)\s*/, "").trim();
      while (item.firstChild) item.removeChild(item.firstChild);
      item.classList.add("resource-card");
      link.classList.add("resource-link");
      var arrow = document.createElement("span");
      arrow.className = "resource-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↗";
      link.appendChild(arrow);
      item.appendChild(link);
      if (rest) {
        var desc = document.createElement("span");
        desc.className = "resource-desc";
        desc.textContent = rest;
        item.appendChild(desc);
      }
    });
  }
})();
