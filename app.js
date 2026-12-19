const API = "https://dangote-host-api.ddangote701.workers.dev";
const toast = document.getElementById("toast");
let toastTimer;
function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

const deploymentsSection = document.getElementById("deployments");
const emptyState = document.querySelector(".empty-state");
const deploymentModal = document.getElementById("deployment-modal");
const deploymentForm = document.getElementById("deployment-form");

function statusLabel(service) {
  if (service.deploymentStatus === "COMPLETED") return "Deployed";
  if (service.deploymentStatus) return service.deploymentStatus.replaceAll("_", " ");
  return service.buildStatus === "SUCCESS" ? "Built · status unavailable" : "Status unavailable";
}
function addServiceCard(project, service) {
  const card = document.createElement("article");
  card.className = "draft-card";
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = service.name;
  const repo = document.createElement("small");
  repo.textContent = project.projectName + " · " + service.serviceType + " · Build: " + (service.buildStatus || "Unknown");
  details.append(name, repo);
  const state = document.createElement("span");
  state.className = "draft-state";
  state.textContent = statusLabel(service);
  card.append(details, state);
  deploymentsSection.appendChild(card);
}
async function loadResources() {
  const refresh = document.getElementById("refresh");
  refresh.disabled = true;
  refresh.textContent = "Refreshing…";
  try {
    const response = await fetch(API + "/api/northflank/resources", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.connected) throw new Error(data.error || "Northflank connection failed.");
    deploymentsSection.querySelectorAll(".live-service-card").forEach(card => card.remove());
    const services = data.projects.flatMap(project => project.services.map(service => ({ project, service })));
    emptyState.hidden = services.length > 0;
    services.forEach(({ project, service }) => {
      const before = deploymentsSection.querySelector(".empty-state");
      const card = document.createElement("article");
      card.className = "draft-card live-service-card";
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = service.name;
      const meta = document.createElement("small");
      meta.textContent = project.projectName + " · " + service.serviceType + " · Build: " + (service.buildStatus || "Unknown");
      details.append(name, meta);
      const state = document.createElement("span");
      state.className = "draft-state";
      state.textContent = statusLabel(service);
      card.append(details, state);
      deploymentsSection.insertBefore(card, before);
    });
    document.getElementById("deployment-count").textContent = String(services.length);
    const runningStat = document.querySelector(".stats-grid .stat-card:nth-child(2) strong");
    runningStat.textContent = String(services.filter(({service}) => service.deploymentStatus === "COMPLETED").length);
    document.querySelector(".stats-grid .stat-card:nth-child(2) .stat-label").textContent = "Deployed";
    const subtitle = document.querySelector(".server-subtitle");
    subtitle.innerHTML = '<span class="status-dot"></span> Northflank connected <span class="runtime-tag">Node.js</span>';
    document.querySelector(".server-identity h3").textContent = "NexaBot";
    document.querySelector(".preview-pill").textContent = "CONNECTED";
    document.querySelector(".demo-pill").textContent = "LIVE DATA";
    document.querySelector(".console-body").innerHTML = '<span class="console-prompt">dangote-host</span><p>Northflank API connected successfully.</p><p class="console-muted">' + services.length + ' services found across ' + data.projects.length + ' project(s). Refresh to check again.</p>';
    notify("Northflank services refreshed.");
  } catch (error) {
    notify("Could not load Northflank: " + error.message);
  } finally {
    refresh.disabled = false;
    refresh.textContent = "Refresh ↻";
  }
}

document.getElementById("refresh").addEventListener("click", loadResources);
document.getElementById("restart-preview").addEventListener("click", () => notify("Restart controls are not enabled yet."));
document.getElementById("stop-preview").addEventListener("click", () => notify("Stop controls are not enabled yet."));
document.getElementById("more-preview").addEventListener("click", () => notify("More service controls are coming next."));
document.getElementById("search-logs").addEventListener("click", () => notify("Live log streaming is not connected yet."));
document.getElementById("clear-logs").addEventListener("click", () => notify("No live logs are loaded."));
document.getElementById("copy-logs").addEventListener("click", () => notify("No live logs are loaded."));

function openDeploymentModal() {
  deploymentModal.hidden = false;
  document.getElementById("project-name").focus();
}
function closeDeploymentModal() { deploymentModal.hidden = true; }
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
    notify("Use github.com/owner/repository.");
    return;
  }
  const card = document.createElement("article");
  card.className = "draft-card";
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = String(data.get("projectName")).trim();
  const repo = document.createElement("small");
  repo.textContent = repoUrl;
  details.append(name, repo);
  const state = document.createElement("span");
  state.className = "draft-state";
  state.textContent = "DRAFT · NOT DEPLOYED";
  card.append(details, state);
  deploymentsSection.insertBefore(card, emptyState);
  emptyState.hidden = true;
  document.getElementById("deployment-count").textContent = String(deploymentsSection.querySelectorAll(".draft-card").length);
  closeDeploymentModal();
  deploymentForm.reset();
  document.getElementById("branch").value = "main";
  document.getElementById("install-command").value = "npm install";
  document.getElementById("start-command").value = "npm start";
  notify("Configuration draft saved in this page only. Nothing was deployed.");
});

loadResources();
