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
})();
