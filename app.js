const API = "https://dangote-host-api.ddangote701.workers.dev";
async function developerFetch(url, options = {}) {
  const token = await window.byteharborGetDeveloperAccessToken?.();
  if (!token) throw new Error("Developer sign-in required. Sign in through the developer access panel.");
  return fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), "Authorization": "Bearer " + token },
    cache: "no-store"
  });
}
const toast = document.getElementById("toast");
let toastTimer;
let currentLogsText = "";
let logPollTimer = null;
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
const consoleBody = document.getElementById("console-body");
const servicePicker = document.getElementById("log-service");
const sourcePicker = document.getElementById("log-source");
const searchInput = document.getElementById("log-search");
const rangePicker = document.getElementById("log-range");

function formatAge(timestamp) {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return days + "d " + hours + "h";
  if (hours) return hours + "h " + minutes + "m";
  return minutes + "m";
}
function statusLabel(service) {
  if (service.deploymentStatus === "COMPLETED") return "Deployed";
  if (service.deploymentStatus) return service.deploymentStatus.replaceAll("_", " ");
  return service.buildStatus === "SUCCESS" ? "Built · status unavailable" : "Status unavailable";
}
function showConsole(message) {
  consoleBody.textContent = message;
}
function selectedService() {
  const parts = servicePicker.value.split("|");
  return parts.length === 2 ? {projectId:parts[0],serviceId:parts[1]} : null;
}
function populateServicePicker(projects) {
  const previous = servicePicker.value;
  const entries = projects.flatMap(project => (project.services||[]).map(service => ({
    value: project.projectId + "|" + service.id,
    label: service.name + " · " + project.projectName
  })));
  servicePicker.replaceChildren();
  entries.forEach(entry => {
    const option = document.createElement("option");
    option.value = entry.value;
    option.textContent = entry.label;
    servicePicker.appendChild(option);
  });
  if (entries.some(entry => entry.value === previous)) servicePicker.value = previous;
  else {
    const nexabot = entries.find(entry => entry.label.toLowerCase().includes("nexabot"));
    if (nexabot) servicePicker.value = nexabot.value;
  }
}
async function loadSelectedServiceDetails() {
  const target = selectedService();
  if (!target) return;
  const uptime = document.getElementById("service-uptime");
  const uptimeNote = document.getElementById("service-uptime-note");
  const statusNode = document.getElementById("service-status");
  uptime.textContent = "…";
  uptimeNote.textContent = "Checking Northflank";
  try {
    const params = new URLSearchParams(target);
    const response = await developerFetch(API + "/api/northflank/service?" + params.toString());
    const data = await response.json();
    if (!response.ok || !data.connected || !data.service) throw new Error(data.error || "Service details unavailable.");
    const service = data.service;
    document.querySelector(".server-identity h3").textContent = service.name;
    const state = service.deploymentStatus || "UNKNOWN";
    const dotClass = state === "COMPLETED" ? "status-dot" : "offline-dot";
    statusNode.innerHTML = '<span class="' + dotClass + '"></span> ' + state.replaceAll("_", " ") + ' <span class="runtime-tag">Node.js</span>';
    const age = formatAge(service.deploymentTransition);
    uptime.textContent = state === "COMPLETED" && age ? age : "—";
    uptimeNote.textContent = state === "COMPLETED" && service.deploymentTransition
      ? "Since " + new Date(service.deploymentTransition).toLocaleString()
      : "No completed deployment timestamp";
  } catch (error) {
    uptime.textContent = "—";
    uptimeNote.textContent = "Service details unavailable";
    statusNode.innerHTML = '<span class="offline-dot"></span> Status unavailable <span class="runtime-tag">Node.js</span>';
  }
}
function latestMetric(metrics,key) {
  const metric=metrics?.[key];
  const groups=metric?.values||[];
  const latest=groups.map(group => {
    const samples=group.data||[];
    return samples.filter(sample => Number.isFinite(Number(sample.value))).sort((a,b) => new Date(b.ts)-new Date(a.ts))[0];
  }).filter(Boolean);
  if (!latest.length) return null;
  return {value:latest.reduce((sum,sample)=>sum+Number(sample.value),0),unit:metric.metricInfo?.metricUnit||""};
}
function displayMetric(result) {
  if (!result) return "No data";
  const value=result.value;
  const unit=result.unit;
  if (unit==="pct") return value.toFixed(1)+"%";
  if (unit==="mb") return value>=1024?(value/1024).toFixed(2)+" GB":value.toFixed(1)+" MB";
  if (unit==="kbps") return value>=1000?(value/1000).toFixed(2)+" Mbps":value.toFixed(1)+" Kbps";
  if (unit==="vCPU") return value.toFixed(3)+" vCPU";
  return value.toFixed(2)+(unit?" "+unit:"");
}
async function loadMetrics(silent=false) {
  const target=selectedService();
  if (!target) return;
  const cards=[...document.querySelectorAll(".resource-grid .resource")];
  const setCard=(index,value,percent=null) => {
    const card=cards[index];
    if (!card) return;
    card.querySelector("strong").textContent=value;
    const meter=card.querySelector(".meter i");
    if (meter) meter.style.width=percent===null?"0%":Math.max(0,Math.min(100,percent))+"%";
  };
  if (!silent) setCard(0,"Loading…");
  try {
    const params=new URLSearchParams(target);
    const response=await developerFetch(API+"/api/northflank/metrics?"+params.toString());
    const data=await response.json();
    if (!response.ok || !data.connected) throw new Error(data.error||"Metrics unavailable.");
    const metrics=data.metrics||{};
    const cpu=latestMetric(metrics,"cpu");
    const memory=latestMetric(metrics,"memory");
    const ingress=latestMetric(metrics,"networkIngress");
    const egress=latestMetric(metrics,"networkEgress");
    const cpuLabel=cpu ? (cpu.unit==="pct" ? cpu.value.toFixed(3)+"%" : displayMetric(cpu)) : "No data";
    setCard(0,cpuLabel,cpu?.unit==="pct"?cpu.value:null);
    setCard(1,displayMetric(memory),memory?.unit==="pct"?memory.value:null);
    setCard(2,"Container required");
    const network=ingress&&egress?{value:ingress.value+egress.value,unit:ingress.unit}:ingress||egress;
    setCard(3,displayMetric(network));
    const stamp=[cpu,memory,ingress,egress].filter(Boolean).length;
    const note=document.querySelector(".preview-note");
    note.textContent=stamp
      ? "Live Northflank metrics · latest samples from the last 20 minutes. Disk usage needs a container selector and is not connected yet."
      : "Northflank returned no recent metric samples for this service.";
  } catch (error) {
    setCard(0,"Unavailable");
    setCard(1,"Unavailable");
    setCard(2,"Unavailable");
    setCard(3,"Unavailable");
    const note=document.querySelector(".preview-note");
    note.textContent=error.message;
    if (!silent) notify("Metrics unavailable: "+error.message);
  }
}

async function loadLogs(silent=false) {
  const target = selectedService();
  if (!target) {
    currentLogsText = "";
    showConsole("No Northflank service is available to load logs.");
    return;
  }
  if (!silent) showConsole("Fetching " + sourcePicker.value + " logs from Northflank…");
  const params = new URLSearchParams({
    projectId:target.projectId,
    serviceId:target.serviceId,
    logSource:sourcePicker.value,
    lineLimit:"150",
    duration:rangePicker.value || "1800"
  });
  const term = searchInput.value.trim();
  if (term) params.set("search",term);
  try {
    const response = await developerFetch(API + "/api/northflank/logs?" + params.toString());
    const data = await response.json();
    if (!response.ok || !data.connected) throw new Error(data.error || "Log request failed.");
    const lines = (data.logs||[]).slice().reverse().map(entry => {
      const stamp = entry.ts ? new Date(entry.ts).toLocaleString() : "time unavailable";
      return "[" + stamp + "] " + String(entry.log ?? "");
    });
    currentLogsText = lines.join("\n");
    showConsole(currentLogsText || "No " + data.logSource + " log lines were returned for the selected time range.");
  } catch (error) {
    currentLogsText = "";
    showConsole("Could not load logs: " + error.message);
    if (!silent) notify("Log request failed: " + error.message);
  }
}
async function copyLogs() {
  if (!currentLogsText.trim()) return notify("There are no loaded log lines to copy yet.");
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(currentLogsText);
    } else {
      const helper = document.createElement("textarea");
      helper.value = currentLogsText;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand("copy");
      helper.remove();
      if (!copied) throw new Error("Copy command was rejected");
    }
    notify("Logs copied. Paste them into this chat.");
  } catch {
    notify("Could not copy automatically. Select the console text and copy it manually.");
  }
}
async function loadResources() {
  const refresh = document.getElementById("refresh");
  refresh.disabled = true;
  refresh.textContent = "Refreshing…";
  try {
    const response = await developerFetch(API + "/api/northflank/resources");
    const data = await response.json();
    if (!response.ok || !data.connected) throw new Error(data.error || "Northflank connection failed.");
    deploymentsSection.querySelectorAll(".live-service-card").forEach(card => card.remove());
    const services = data.projects.flatMap(project => project.services.map(service => ({project,service})));
    emptyState.hidden = services.length > 0;
    services.forEach(({project,service}) => {
      const card = document.createElement("article");
      card.className = "draft-card live-service-card";
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = service.name;
      const meta = document.createElement("small");
      meta.textContent = project.projectName + " · " + service.serviceType + " · Build: " + (service.buildStatus || "Unknown");
      details.append(name,meta);
      const state = document.createElement("span");
      state.className = "draft-state";
      state.textContent = statusLabel(service);
      card.append(details,state);
      deploymentsSection.insertBefore(card,emptyState);
    });
    document.getElementById("deployment-count").textContent = String(services.length);
    document.getElementById("deployed-count").textContent =
      String(services.filter(({service}) => service.deploymentStatus === "COMPLETED").length);
    document.querySelector(".server-subtitle").innerHTML = '<span class="status-dot"></span> Northflank connected <span class="runtime-tag">Node.js</span>';
    document.querySelector(".server-identity h3").textContent = "NexaBot";
    document.querySelector(".preview-pill").textContent = "CONNECTED";
    document.querySelector(".demo-pill").textContent = "LIVE DATA";
    populateServicePicker(data.projects);
    await loadSelectedServiceDetails();
    await loadMetrics();
    showConsole("Northflank API connected. Select a service and log type, then refresh to retrieve logs.");
    await loadLogs(true);
    notify("Northflank services refreshed.");
    if (logPollTimer) clearInterval(logPollTimer);
    if (window.metricPollTimer) clearInterval(window.metricPollTimer);
    window.metricPollTimer = setInterval(() => loadMetrics(true),15000);
    logPollTimer = setInterval(() => {
      if (sourcePicker.value === "runtime") loadLogs(true);
    },15000);
  } catch (error) {
    notify("Could not load Northflank: " + error.message);
  } finally {
    refresh.disabled = false;
    refresh.textContent = "Refresh ↻";
  }
}

document.getElementById("refresh").addEventListener("click",loadResources);
document.getElementById("restart-preview").addEventListener("click",() => notify("Restart controls are not enabled yet."));
document.getElementById("stop-preview").addEventListener("click",() => notify("Stop controls are not enabled yet."));
document.getElementById("more-preview").addEventListener("click",() => notify("More service controls are coming next."));
document.getElementById("search-logs").addEventListener("click",() => loadLogs());
document.getElementById("clear-logs").addEventListener("click",() => {
  currentLogsText = "";
  showConsole("Visible log output cleared. This does not delete logs from Northflank.");
});
document.getElementById("copy-logs").addEventListener("click",copyLogs);
document.getElementById("storage-check").addEventListener("click",runStorageDiagnostic);

async function runStorageDiagnostic() {
  const input = document.getElementById("storage-secret");
  const button = document.getElementById("storage-check");
  const output = document.getElementById("storage-result");
  const secret = input.value.trim();
  if (!secret) {
    notify("Enter the storage diagnostic secret.");
    return;
  }
  button.disabled = true;
  button.textContent = "Checking…";
  output.textContent = "Checking persistent storage…";
  try {
    const response = await fetch(API + "/api/northflank/storage-diagnostic", {
      method: "POST",
      headers: { "Authorization": "Bearer " + secret, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store"
    });
    const data = await response.json();
    if (!response.ok || !data.connected || !data.diagnostic) {
      throw new Error(data.error || "Storage diagnostic failed.");
    }
    const diagnostic = data.diagnostic;
    const lines = [
      "/data exists: " + (diagnostic.dataExists ? "Yes" : "No"),
      "/data writable: " + (diagnostic.dataWritable ? "Yes" : "No")
    ];
    for (const account of diagnostic.accounts || []) {
      lines.push(
        (account.label === "old" ? "Old account" : "New account") +
        " — folder: " + (account.accountDirectoryExists ? "Yes" : "No") +
        "; Baileys folder: " + (account.baileysDirectoryExists ? "Yes" : "No") +
        "; credential file: " + (account.hasCredentialFile ? "Yes" : "No") +
        "; auth files: " + Number(account.authFileCount || 0)
      );
    }
    output.textContent = lines.join("\n");
    notify("Storage diagnostic completed.");
  } catch (error) {
    output.textContent = "Diagnostic unavailable: " + error.message;
    notify("Storage diagnostic failed.");
  } finally {
    input.value = "";
    button.disabled = false;
    button.textContent = "Run check";
  }
}

servicePicker.addEventListener("change",() => { loadSelectedServiceDetails(); loadLogs(); loadMetrics(); });
sourcePicker.addEventListener("change",() => loadLogs());
rangePicker.addEventListener("change",() => loadLogs());
searchInput.addEventListener("keydown",event => {
  if (event.key === "Enter") loadLogs();
});

function openDeploymentModal() {
  deploymentModal.hidden = false;
  document.getElementById("project-name").focus();
}
function closeDeploymentModal() { deploymentModal.hidden = true; }
document.getElementById("new-deployment").addEventListener("click",openDeploymentModal);
document.getElementById("empty-create").addEventListener("click",openDeploymentModal);
document.getElementById("close-modal").addEventListener("click",closeDeploymentModal);
document.getElementById("cancel-modal").addEventListener("click",closeDeploymentModal);
deploymentModal.addEventListener("click",event => {
  if (event.target === deploymentModal) closeDeploymentModal();
});
document.addEventListener("keydown",event => {
  if (event.key === "Escape" && !deploymentModal.hidden) closeDeploymentModal();
});
deploymentForm.addEventListener("submit",event => {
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
  details.append(name,repo);
  const state = document.createElement("span");
  state.className = "draft-state";
  state.textContent = "DRAFT · NOT DEPLOYED";
  card.append(details,state);
  deploymentsSection.insertBefore(card,emptyState);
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


// ByteHarbor safe terminal: fixed commands only; never executes arbitrary shell input.
(function initSafeTerminal() {
  const form = document.getElementById("terminal-form");
  if (!form) return;
  const commandInput = document.getElementById("terminal-command");
  const secretInput = document.getElementById("terminal-secret");
  const output = document.getElementById("terminal-output");
  function print(value) {
    output.textContent += "\n" + value;
    output.scrollTop = output.scrollHeight;
  }
  async function run(commandLine) {
    const parts = commandLine.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const command = parts[0] || "";
    if (!command) return;
    print("bh $ " + commandLine);
    if (command === "help") {
      print("Available commands:\n  help          Show this help\n  health        Check NexaBot service health\n  storage       Read-only /data and account-folder diagnostic (admin secret required)\n  account-check Read-only account registry and token-hash check (admin secret required)\n  logs          Refresh the Northflank runtime logs\n  clear         Clear this terminal\n\nNo arbitrary shell commands, file edits, or account/session resets are allowed.");
      return;
    }
    if (command === "clear") { output.textContent = "ByteHarbor Console v1.0\nTerminal cleared."; return; }
    if (parts.length !== 1) { print("This command does not accept extra arguments. Type help."); return; }
    if (command === "health") {
      try {
        const response = await fetch(API + "/api/nexabot/health", {cache:"no-store"});
        const data = await response.json();
        if (!response.ok) throw new Error("Health request failed (" + response.status + ").");
        print("NexaBot: " + (data.status || "unknown") + " · " + (data.service || "service"));
      } catch (error) { print("Health check failed: " + error.message); }
      return;
    }
    if (command === "storage" || command === "account-check") {
      const secret = secretInput.value.trim();
      if (!secret) { print("Enter the admin secret above before running " + command + "."); return; }
      try {
        const response = await fetch(API + "/api/northflank/storage-diagnostic", {
          method:"POST", headers:{"Authorization":"Bearer " + secret,"Content-Type":"application/json"},
          body:"{}", cache:"no-store"
        });
        const data = await response.json();
        if (!response.ok || !data.connected || !data.diagnostic) throw new Error(data.error || "Diagnostic failed.");
        const d = data.diagnostic;
        if (command === "account-check") {
          const registry = d.accountRegistry || {};
          print("Account registry file: " + (registry.fileExists ? "Present" : "Missing"));
          print("Registry readable: " + (registry.readable ? "Yes" : "No"));
          for (const a of registry.accounts || []) {
            print((a.label === "new" ? "New test account" : "Old account") +
              " — registered: " + (a.registered ? "Yes" : "No") +
              "; status: " + (a.status || "Not recorded") +
              "; token hash: " + (a.tokenHashExists ? "Present" : "Missing"));
          }
          if (!registry.fileExists || !registry.readable) print("Account registry could not be verified. No account data was changed.");
        } else {
          const lines = ["/data exists: " + (d.dataExists ? "Yes" : "No"), "/data writable: " + (d.dataWritable ? "Yes" : "No")];
          for (const a of d.accounts || []) lines.push((a.label === "old" ? "Old account" : "New account") + " — folder: " + (a.accountDirectoryExists ? "Yes" : "No") + "; Baileys: " + (a.baileysDirectoryExists ? "Yes" : "No") + "; credentials file: " + (a.hasCredentialFile ? "Yes" : "No") + "; files: " + Number(a.authFileCount || 0));
          print(lines.join("\n"));
        }
      } catch (error) { print((command === "account-check" ? "Account check" : "Storage diagnostic") + " failed: " + error.message); }
      return;
    }
    if (command === "logs") {
      print("Refreshing Northflank runtime logs…");
      await loadLogs(true);
      print(currentLogsText || "No runtime logs were returned. Check the Server console log panel for details.");
      return;
    }
    print("Unknown command: " + command + ". Type help.");
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const value = commandInput.value;
    commandInput.value = "";
    const button = form.querySelector("button");
    button.disabled = true;
    try { await run(value); }
    finally { button.disabled = false; commandInput.focus(); }
  });
})();



// NexaBot test-account connection controls. The legacy account is never targeted.
(function initNexaBotManager() {
  const root = document.getElementById("nexabot-manager");
  if (!root) return;
  const NEXABOT = "https://p01--nexabot--6tbybh762pv4.code.run";
  const ACCOUNT_ID = "36af0ab3-8015-447d-9025-afd2876292e8";
  const TOKEN_KEY = "byteharbor.nexabot.test-account-token";
  const adminInput = document.getElementById("nexabot-admin-secret");
  const issueButton = document.getElementById("nexabot-issue-token");
  const startButton = document.getElementById("nexabot-start");
  const refreshButton = document.getElementById("nexabot-refresh");
  const clearButton = document.getElementById("nexabot-clear-token");
  const repairButton = document.getElementById("nexabot-repair");
  const qrPanel = document.getElementById("nexabot-qr-panel");
  const qrContainer = document.getElementById("nexabot-qr");
  const statusNode = document.getElementById("nexabot-session-status");
  const resultNode = document.getElementById("nexabot-session-result");

  function token() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
  }
  function setStatus(value) { statusNode.textContent = value; }
  function show(message) { resultNode.textContent = message; }
  function updateControls() {
    startButton.disabled = !token();
    repairButton.disabled = !token();
  }
  function renderPairingQr(value) {
    qrContainer.replaceChildren();
    if (!value) {
      qrPanel.hidden = true;
      return;
    }
    qrPanel.hidden = false;
    if (typeof QRCode !== "function") {
      qrContainer.textContent = "QR renderer unavailable. Refresh this page and try again.";
      return;
    }
    new QRCode(qrContainer, { text: value, width: 240, height: 240, correctLevel: QRCode.CorrectLevel.M });
  }

  async function request(path, options = {}) {
    const response = await fetch(NEXABOT + path, {
      ...options,
      headers: {
        "Accept": "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "NexaBot request failed (" + response.status + ").");
    return data;
  }

  async function checkStatus() {
    const accessToken = token();
    if (!accessToken) {
      setStatus("Access not loaded");
      show("Recover access with the admin secret first.");
      updateControls();
      return;
    }
    refreshButton.disabled = true;
    try {
      const data = await request("/session/status?accountId=" + encodeURIComponent(ACCOUNT_ID), {
        headers: { "Authorization": "Bearer " + accessToken }
      });
      const session = data.session || {};
      setStatus(session.status || "Unknown");
      renderPairingQr(session.pairingQr || "");
      show("Account: " + data.phoneNumber + "\nSession: " + (session.status || "unknown") +
        (session.pairingQr ? "\nA one-time pairing QR is ready. Scan it with WhatsApp on the test phone." : ""));
    } catch (error) {
      setStatus("Check failed");
      show(error.message);
    } finally {
      refreshButton.disabled = false;
      updateControls();
    }
  }

  issueButton.addEventListener("click", async () => {
    const secret = adminInput.value.trim();
    if (!secret) { notify("Enter the admin secret first."); return; }
    if (!window.confirm("Recover access for the NEW test account only? Any previous access token for that test account will stop working. The old account will not be changed.")) return;
    issueButton.disabled = true;
    issueButton.textContent = "Recovering…";
    show("Requesting a new access token for the designated test account…");
    try {
      const data = await request("/admin/accounts/new-test-token", {
        method: "POST",
        headers: { "Authorization": "Bearer " + secret }
      });
      if (!data.success || data.account?.id !== ACCOUNT_ID || !/^[a-f0-9]{64}$/i.test(data.accessToken || "")) {
        throw new Error("The server did not return valid test-account access.");
      }
      sessionStorage.setItem(TOKEN_KEY, data.accessToken);
      adminInput.value = "";
      setStatus("Access ready");
      show("Access recovered for +233 59 765 0556. The token is stored in this browser tab's session storage and is not displayed.");
      updateControls();
      notify("Test account access recovered.");
    } catch (error) {
      show("Access recovery failed: " + error.message);
    } finally {
      issueButton.disabled = false;
      issueButton.textContent = "Recover access";
    }
  });

  startButton.addEventListener("click", async () => {
    const accessToken = token();
    if (!accessToken) return;
    startButton.disabled = true;
    startButton.textContent = "Starting…";
    setStatus("Starting");
    show("Starting the NexaBot session for the new test account. Existing saved credentials will be reused; no reset is requested.");
    try {
      const data = await request("/session/start", {
        method: "POST",
        headers: { "Authorization": "Bearer " + accessToken },
        body: JSON.stringify({ accountId: ACCOUNT_ID })
      });
      setStatus(data.session?.status || "Starting");
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        const statusData = await request("/session/status?accountId=" + encodeURIComponent(ACCOUNT_ID), {
          headers: { "Authorization": "Bearer " + accessToken }
        });
        const session = statusData.session || {};
        setStatus(session.status || "Unknown");
        if (["connected", "authenticated", "auth_failed", "disconnected"].includes(session.status)) break;
      }
      await checkStatus();
    } catch (error) {
      setStatus("Start failed");
      show("Could not start NexaBot: " + error.message);
    } finally {
      startButton.textContent = "Start / reconnect";
      updateControls();
    }
  });

  repairButton.addEventListener("click", async () => {
    const accessToken = token();
    if (!accessToken) return;
    if (!window.confirm("Restore WhatsApp pairing for +233 59 765 0556 only? NexaBot will first make and verify a private backup of this test account's existing credentials, then replace only its active credential folder. The old account will not be touched.")) return;
    repairButton.disabled = true;
    repairButton.textContent = "Preparing…";
    setStatus("Preparing pairing");
    renderPairingQr("");
    show("Backing up the new test account credentials and requesting a fresh one-time QR…");
    try {
      await request("/session/re-pair", {
        method: "POST",
        headers: { "Authorization": "Bearer " + accessToken },
        body: JSON.stringify({ accountId: ACCOUNT_ID })
      });
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        const statusData = await request("/session/status?accountId=" + encodeURIComponent(ACCOUNT_ID), {
          headers: { "Authorization": "Bearer " + accessToken }
        });
        const session = statusData.session || {};
        setStatus(session.status || "Unknown");
        if (session.pairingQr) {
          renderPairingQr(session.pairingQr);
          show("Fresh QR ready for +233 59 765 0556. On that phone, open WhatsApp → Linked devices → Link a device, then scan the QR shown here.");
          return;
        }
        if (session.status === "connected") {
          renderPairingQr("");
          show("The test account connected successfully.");
          return;
        }
      }
      show("Pairing session started, but no QR has arrived yet. Tap Check status in a moment.");
    } catch (error) {
      setStatus("Pairing failed");
      show("Could not restore pairing: " + error.message);
    } finally {
      repairButton.disabled = !token();
      repairButton.textContent = "Restore WhatsApp pairing";
    }
  });

  refreshButton.addEventListener("click", checkStatus);
  clearButton.addEventListener("click", () => {
    if (!window.confirm("Forget the saved access token in this browser? This will not stop NexaBot or delete WhatsApp credentials.")) return;
    try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
    setStatus("Access not loaded");
    renderPairingQr("");
    show("This browser has forgotten the test-account access token. The WhatsApp session and saved credentials were not changed.");
    updateControls();
  });

  updateControls();
  if (token()) checkStatus();
})();


// NexaBot main-account controls. Separate access token and session from the test account.
(function initNexaBotMainManager() {
  const root = document.getElementById("nexabot-main-manager");
  if (!root) return;
  const API = "https://p01--nexabot--6tbybh762pv4.code.run";
  const ACCOUNT = "f7d2c2cb-ea19-42de-a2ed-1de467a65624";
  const KEY = "byteharbor.nexabot.main-account-token";
  const $ = id => document.getElementById(id);
  const admin = $("nexabot-main-admin-secret");
  const issue = $("nexabot-main-issue-token");
  const start = $("nexabot-main-start");
  const refresh = $("nexabot-main-refresh");
  const clear = $("nexabot-main-clear-token");
  const repair = $("nexabot-main-repair");
  const qrPanel = $("nexabot-main-qr-panel");
  const qr = $("nexabot-main-qr");
  const status = $("nexabot-main-session-status");
  const output = $("nexabot-main-session-result");
  const token = () => { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } };
  const show = message => { output.textContent = message; };
  const controls = () => { start.disabled = !token(); repair.disabled = !token(); };
  function renderQr(value) {
    qr.replaceChildren();
    qrPanel.hidden = !value;
    if (!value) return;
    if (typeof QRCode !== "function") { qr.textContent = "QR renderer unavailable. Refresh and retry."; return; }
    new QRCode(qr, {text:value,width:240,height:240,correctLevel:QRCode.CorrectLevel.M});
  }
  async function call(path, options={}) {
    const response = await fetch(API + path, {...options, cache:"no-store", headers:{
      Accept:"application/json",
      ...(options.body ? {"Content-Type":"application/json"} : {}),
      ...(options.headers || {})
    }});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "NexaBot request failed (" + response.status + ").");
    return data;
  }
  async function check() {
    const access = token();
    if (!access) { status.textContent = "Access not loaded"; show("Recover main-account access first."); controls(); return; }
    refresh.disabled = true;
    try {
      const data = await call("/session/main-status?accountId=" + encodeURIComponent(ACCOUNT), {headers:{Authorization:"Bearer " + access}});
      const session = data.session || {};
      status.textContent = session.status || "Unknown";
      renderQr(session.pairingQr || "");
      show("Account: " + data.phoneNumber + "\nSession: " + (session.status || "unknown"));
    } catch (error) { status.textContent = "Check failed"; show(error.message); }
    finally { refresh.disabled = false; controls(); }
  }
  issue.addEventListener("click", async () => {
    const secret = admin.value.trim();
    if (!secret) { show("Enter the admin secret first."); return; }
    if (!window.confirm("Recover access for MAIN number +233 55 427 9349 only? Any previous main-account access token will stop working. The test account will not be changed.")) return;
    issue.disabled = true; issue.textContent = "Recovering…";
    try {
      const data = await call("/admin/accounts/main-token",{method:"POST",headers:{Authorization:"Bearer " + secret}});
      if (!data.success || data.account?.id !== ACCOUNT || !/^[a-f0-9]{64}$/i.test(data.accessToken || "")) throw new Error("The server did not return valid main-account access.");
      sessionStorage.setItem(KEY,data.accessToken); admin.value = "";
      status.textContent = "Access ready";
      show("Access recovered for +233 55 427 9349. The token is stored in this browser tab and is not displayed.");
      controls();
    } catch (error) { show("Main-account access recovery failed: " + error.message); }
    finally { issue.disabled = false; issue.textContent = "Recover main access"; }
  });
  start.addEventListener("click", async () => {
    const access = token(); if (!access) return;
    start.disabled = true; start.textContent = "Starting…"; status.textContent = "Starting";
    show("Starting the main-account session. Existing saved credentials will be reused; no reset is requested.");
    try {
      const data = await call("/session/main-start",{method:"POST",headers:{Authorization:"Bearer " + access},body:JSON.stringify({accountId:ACCOUNT})});
      status.textContent = data.session?.status || "Starting";
      for (let n=0;n<10;n++) {
        await new Promise(resolve => setTimeout(resolve,2000));
        const latest = await call("/session/main-status?accountId=" + encodeURIComponent(ACCOUNT),{headers:{Authorization:"Bearer " + access}});
        status.textContent = latest.session?.status || "Unknown";
        if (["connected","authenticated","auth_failed","disconnected"].includes(latest.session?.status)) break;
      }
      await check();
    } catch (error) { status.textContent = "Start failed"; show("Could not start main session: " + error.message); }
    finally { start.textContent = "Start / reconnect"; controls(); }
  });
  repair.addEventListener("click", async () => {
    const access = token(); if (!access) return;
    if (!window.confirm("Restore WhatsApp pairing for MAIN number +233 55 427 9349 only? This backs up and replaces only the main account's active credentials. The test account will not be touched. Continue only when you are ready to relink the main number.")) return;
    repair.disabled = true; repair.textContent = "Preparing…"; status.textContent = "Preparing pairing"; renderQr("");
    try {
      await call("/session/main-re-pair",{method:"POST",headers:{Authorization:"Bearer " + access},body:JSON.stringify({accountId:ACCOUNT})});
      for (let n=0;n<30;n++) {
        await new Promise(resolve => setTimeout(resolve,2000));
        const latest = await call("/session/main-status?accountId=" + encodeURIComponent(ACCOUNT),{headers:{Authorization:"Bearer " + access}});
        const session = latest.session || {}; status.textContent = session.status || "Unknown";
        if (session.pairingQr) { renderQr(session.pairingQr); show("Fresh QR ready for +233 55 427 9349. Open WhatsApp → Linked devices → Link a device and scan it."); return; }
        if (session.status === "connected") { renderQr(""); show("The main account connected successfully."); return; }
      }
      show("Pairing started, but no QR has arrived yet. Tap Check status shortly.");
    } catch (error) { status.textContent = "Pairing failed"; show("Could not restore main pairing: " + error.message); }
    finally { repair.disabled = !token(); repair.textContent = "Restore WhatsApp pairing"; }
  });
  refresh.addEventListener("click",check);
  clear.addEventListener("click",() => {
    if (!window.confirm("Forget only the main-account access token in this browser? This will not stop NexaBot or delete WhatsApp credentials.")) return;
    try { sessionStorage.removeItem(KEY); } catch {}
    status.textContent = "Access not loaded"; renderQr("");
    show("Main-account token forgotten in this browser. The WhatsApp session and saved credentials were not changed.");
    controls();
  });
  controls();
  if (token()) check();
})();
