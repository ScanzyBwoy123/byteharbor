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
document.getElementById("refresh").addEventListener("click", () => notify("Dashboard is up to date."));
