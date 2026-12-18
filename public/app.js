"use strict";

const settingsForm = document.querySelector("#settings-form");
const serverDirectory = document.querySelector("#server-directory");
const serverAddress = document.querySelector("#server-address");
const serverPort = document.querySelector("#server-port");
const acceptEula = document.querySelector("#accept-eula");
const formMessage = document.querySelector("#form-message");
const serverStatus = document.querySelector("#server-status");
const serverStatusDetail = document.querySelector("#server-status-detail");
const connectionState = document.querySelector("#connection-state");
const connectionDots = document.querySelectorAll(".connection-dot");
const startButton = document.querySelector("#start-button");
const stopButton = document.querySelector("#stop-button");
const shareAddress = document.querySelector("#share-address");
const copyButton = document.querySelector("#copy-button");
const consoleOutput = document.querySelector("#console-output");
const logCount = document.querySelector("#log-count");

let executorAvailable = false;
let serverRunning = false;

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Não foi possível concluir a solicitação.");
  return body;
}

function setMessage(message, isError = false) {
  formMessage.textContent = message;
  formMessage.classList.toggle("error", isError);
}

function currentSettings() {
  return {
    serverDirectory: serverDirectory.value.trim(),
    address: serverAddress.value.trim(),
    port: Number(serverPort.value),
  };
}

function renderAddress(settings) {
  const address = settings.address
    ? `${settings.address}:${settings.port}`
    : "";
  shareAddress.textContent = address || "Configure o endereço acima";
  copyButton.disabled = !address;
}

function renderStatus(status) {
  serverRunning = status.running;
  const settingsReady = Boolean(status.serverDirectory && status.port);
  serverStatus.textContent = status.running ? "Em execução" : status.error ? "Não iniciado" : "Parado";
  serverStatusDetail.textContent = status.running
    ? "Seu servidor está rodando neste computador."
    : status.error || (settingsReady ? "Pronto para iniciar quando você quiser." : "Configure a pasta local do servidor para começar.");
  startButton.hidden = status.running;
  startButton.disabled = !executorAvailable || !settingsReady || !acceptEula.checked;
  stopButton.hidden = !status.running;

  const lines = (status.logs || []).map((line) => {
    const time = new Date(line.time).toLocaleTimeString("pt-BR", { hour12: false });
    return `[${time}] ${line.text}`;
  });
  consoleOutput.textContent = lines.length ? lines.join("\n") : "A saída do servidor aparecerá aqui quando ele iniciar.";
  logCount.textContent = `${lines.length} ${lines.length === 1 ? "linha" : "linhas"}`;
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

async function refresh() {
  try {
    const [settings, status] = await Promise.all([
      request("/api/settings"),
      request("/api/status"),
    ]);
    executorAvailable = true;
    connectionState.textContent = "Conectado";
    connectionDots.forEach((dot) => dot.classList.add("online"));
    connectionDots.forEach((dot) => dot.classList.remove("offline"));

    if (document.activeElement !== serverDirectory) serverDirectory.value = settings.serverDirectory;
    if (document.activeElement !== serverAddress) serverAddress.value = settings.address;
    if (document.activeElement !== serverPort) serverPort.value = settings.port;
    renderAddress(settings);
    renderStatus(status);
  } catch (error) {
    executorAvailable = false;
    serverRunning = false;
    connectionState.textContent = "Desconectado";
    connectionDots.forEach((dot) => dot.classList.add("offline"));
    connectionDots.forEach((dot) => dot.classList.remove("online"));
    serverStatus.textContent = "Executor indisponível";
    serverStatusDetail.textContent = "Inicie o painel local com npm start e atualize a página.";
    startButton.disabled = true;
    stopButton.hidden = true;
    setMessage(error.message, true);
  }
}

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const settings = await request("/api/settings", {
      method: "POST",
      body: JSON.stringify(currentSettings()),
    });
    renderAddress(settings);
    setMessage("Configuração salva.");
    await refresh();
  } catch (error) {
    setMessage(error.message, true);
  }
});

acceptEula.addEventListener("change", () => {
  startButton.disabled = !executorAvailable || !serverDirectory.value.trim() || !acceptEula.checked;
});

startButton.addEventListener("click", async () => {
  try {
    await request("/api/server/start", {
      method: "POST",
      body: JSON.stringify({ acceptEula: acceptEula.checked }),
    });
    setMessage("Inicialização solicitada.");
    window.setTimeout(refresh, 800);
  } catch (error) {
    setMessage(error.message, true);
    await refresh();
  }
});

stopButton.addEventListener("click", async () => {
  try {
    await request("/api/server/stop", { method: "POST", body: "{}" });
    setMessage("Desligamento solicitado.");
    window.setTimeout(refresh, 800);
  } catch (error) {
    setMessage(error.message, true);
    await refresh();
  }
});

document.querySelector("#refresh-button").addEventListener("click", refresh);

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareAddress.textContent);
    setMessage("Endereço copiado.");
  } catch {
    setMessage("Não foi possível copiar o endereço.", true);
  }
});

refresh();
window.setInterval(refresh, 3000);
