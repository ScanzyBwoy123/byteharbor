const toast = document.getElementById("toast");
let toastTimer;
function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}
document.getElementById("new-deployment").addEventListener("click", () => notify("Deployment setup is coming next."));
document.getElementById("empty-create").addEventListener("click", () => notify("Deployment setup is coming next."));
document.getElementById("refresh").addEventListener("click", () => notify("No runtime is connected yet."));
document.getElementById("restart-preview").addEventListener("click", () => notify("Connect a runtime before restarting a bot."));
document.getElementById("stop-preview").addEventListener("click", () => notify("No running bot to stop."));
document.getElementById("more-preview").addEventListener("click", () => notify("Project options will be added with deployment setup."));
document.getElementById("search-logs").addEventListener("click", () => notify("Log search will be available after runtime connection."));
document.getElementById("clear-logs").addEventListener("click", () => notify("There are no logs to clear."));
document.getElementById("copy-logs").addEventListener("click", () => notify("There are no logs to copy."));
