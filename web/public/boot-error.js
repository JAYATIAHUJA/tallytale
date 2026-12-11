// If this page was loaded before a redeploy, its script file may no longer exist; say so instead of a blank page.
window.addEventListener("error", (e) => {
  if (e.target && e.target.tagName === "SCRIPT" && document.getElementById("root")?.childElementCount === 0) {
    document.getElementById("root").innerHTML =
      '<p style="font-family:system-ui,sans-serif;padding:2rem;max-width:40ch">Tallytale was updated while this tab was open. Please reload the page.</p>';
  }
}, true);
