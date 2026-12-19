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

const deploymentModal = document.getElementById("deployment-modal");
const deploymentForm = document.getElementById("deployment-form");
const emptyState = document.querySelector(".empty-state");
const deploymentsSection = document.getElementById("deployments");
function openDeploymentModal() {
  deploymentModal.hidden = false;
  document.getElementById("project-name").focus();
}
function closeDeploymentModal() {
  deploymentModal.hidden = true;
}
document.getElementById("new-deployment").addEventListener("click", openDeploymentModal);
document.getElementById("empty-create").addEventListener("click", openDeploymentModal);
document.getElementById("close-modal").addEventListener("click", closeDeploymentModal);
document.getElementById("cancel-modal").addEventListener("click", closeDeploymentModal);
deploymentModal.addEventListener("click", event => {
  if (event.target === deploymentModal) closeDeploymentModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !deploymentModal.hidden) closeDeploymentModal();
});
deploymentForm.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(deploymentForm);
  const repoUrl = String(data.get("repoUrl")).trim();
  let parsedUrl;
  try { parsedUrl = new URL(repoUrl); } catch { notify("Enter a valid GitHub repository URL."); return; }
  if (parsedUrl.hostname.toLowerCase() !== "github.com" || parsedUrl.pathname.split("/").filter(Boolean).length < 2) {
    notify("Use a repository URL in the format github.com/owner/repository.");
    return;
  }
  const projectName = String(data.get("projectName")).trim();
  const card = document.createElement("article");
  card.className = "draft-card";
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = projectName;
  const repo = document.createElement("small");
  repo.textContent = repoUrl;
  details.append(name, repo);
  const state = document.createElement("span");
  state.className = "draft-state";
  state.textContent = "DRAFT · NOT DEPLOYED";
  card.append(details, state);
  emptyState.hidden = true;
  deploymentsSection.appendChild(card);
  document.getElementById("deployment-count").textContent =
    String(document.querySelectorAll(".draft-card").length);
  closeDeploymentModal();
  deploymentForm.reset();
  document.getElementById("branch").value = "main";
  document.getElementById("install-command").value = "npm install";
  document.getElementById("start-command").value = "npm start";
  notify("Configuration preview added. Hosting is not connected yet.");
});
