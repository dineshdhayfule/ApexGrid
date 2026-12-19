(function () {
  "use strict";

  const statusEl = document.getElementById("copy-status");

  function announce(msg) {
    if (statusEl) {
      statusEl.textContent = msg;
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "absolute";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_err) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  document.querySelectorAll(".copy-btn[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-copy-target");
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target) return;
      const text = (target.textContent || "").trim();

      const markCopied = () => {
        const orig = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("copied");
        announce("Command copied to clipboard.");
        window.setTimeout(() => {
          btn.textContent = orig;
          btn.classList.remove("copied");
        }, 1600);
      };

      const markFailed = () => {
        announce("Unable to copy command. Please copy manually.");
      };

      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).then(markCopied).catch(() => {
          if (fallbackCopy(text)) markCopied();
          else markFailed();
        });
      } else if (fallbackCopy(text)) {
        markCopied();
      } else {
        markFailed();
      }
    });
  });
})();
