"use strict";

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4310);
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const DATA_DIR = path.join(__dirname, "..", "data");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const LOG_LIMIT = 100;
const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_SETTINGS = { address: "", port: 25565, serverDirectory: "" };

let serverProcess = null;
let lastError = "";
let logs = [];

function readSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return { ...DEFAULT_SETTINGS };
  const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  return validateSettings(parsed);
}

function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Configurações inválidas.");
  }

  const address = typeof input.address === "string" ? input.address.trim() : "";
  if (address.length > 253 || /[\s/@?#]/.test(address)) {
    throw new Error("Informe um IP ou domínio válido, sem protocolo nem porta.");
  }

  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("A porta deve estar entre 1 e 65535.");
  }

  const serverDirectory =
    typeof input.serverDirectory === "string" ? input.serverDirectory.trim() : "";
  if (serverDirectory && !path.isAbsolute(serverDirectory)) {
    throw new Error("O caminho da pasta do servidor precisa ser absoluto.");
  }

  return { address, port, serverDirectory };
}

function saveSettings(input) {
  const settings = validateSettings(input);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`, {
    mode: 0o600,
  });
  return settings;
}

function updateServerProperties(directory, port) {
  const file = path.join(directory, "server.properties");
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const lines = existing ? existing.split(/\r?\n/) : [];
  const updates = new Map([
    ["server-port", String(port)],
    ["server-ip", ""],
  ]);
  const written = new Set();
  const next = lines.map((line) => {
    const match = line.match(/^\s*([^#=\s]+)\s*=/);
    if (!match || !updates.has(match[1])) return line;
    written.add(match[1]);
    return `${match[1]}=${updates.get(match[1])}`;
  });

  for (const [key, value] of updates) {
    if (!written.has(key)) next.push(`${key}=${value}`);
  }

  fs.writeFileSync(file, `${next.join("\n").replace(/\n+$/, "")}\n`);
}

function verifyServerFiles(directory) {
  if (!directory || !path.isAbsolute(directory)) {
    throw new Error("Defina o caminho absoluto da pasta do servidor nas configurações.");
  }

  const realDirectory = fs.realpathSync(directory);
  if (!fs.statSync(realDirectory).isDirectory()) {
    throw new Error("O caminho informado não é uma pasta.");
  }

  const jar = path.join(realDirectory, "server.jar");
  const realJar = fs.realpathSync(jar);
  if (!realJar.startsWith(`${realDirectory}${path.sep}`) || !fs.statSync(realJar).isFile()) {
    throw new Error("Não encontrei server.jar dentro da pasta escolhida.");
  }

  return realDirectory;
}

function addLog(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  logs.push({ time: new Date().toISOString(), text: trimmed.slice(0, 1000) });
  if (logs.length > LOG_LIMIT) logs = logs.slice(-LOG_LIMIT);
}

function appendProcessOutput(stream) {
  let pending = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || "";
    lines.forEach(addLog);
    if (pending.length > 4000) {
      addLog(pending.slice(0, 4000));
      pending = "";
    }
  });
  stream.on("end", () => addLog(pending));
}

function getStatus(settings) {
  return {
    running: Boolean(serverProcess),
    address: settings.address,
    port: settings.port,
    serverDirectory: settings.serverDirectory,
    logs,
    error: lastError,
  };
}

function jsonResponse(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(new Error("Requisição muito grande."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Corpo JSON inválido."));
      }
    });
    request.on("error", reject);
  });
}

function requestIsLocal(request) {
  const host = request.headers.host || "";
  const hostname = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.split(":")[0];
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname)) return false;

  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function serveStatic(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, `http://${HOST}`).pathname);
  } catch {
    response.writeHead(400).end("Bad request");
    return;
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = path.resolve(PUBLIC_DIR, relativePath);
  if (!file.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  let contents;
  try {
    contents = fs.readFileSync(file);
  } catch {
    response.writeHead(404).end("Not found");
    return;
  }

  const contentTypes = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
  };
  response.writeHead(200, {
    "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  response.end(contents);
}

function createAppServer() {
  return http.createServer(async (request, response) => {
    const route = new URL(request.url, `http://${HOST}`).pathname;
    const isApi = route.startsWith("/api/");

    if (isApi && !requestIsLocal(request)) {
      jsonResponse(response, 403, { error: "Acesso local permitido apenas." });
      return;
    }

    try {
      if (request.method === "GET" && route === "/api/status") {
        jsonResponse(response, 200, getStatus(readSettings()));
        return;
      }

      if (request.method === "GET" && route === "/api/settings") {
        jsonResponse(response, 200, readSettings());
        return;
      }

      if (request.method === "POST" && route === "/api/settings") {
        const settings = saveSettings(await readJson(request));
        jsonResponse(response, 200, settings);
        return;
      }

      if (request.method === "POST" && route === "/api/server/start") {
        if (serverProcess) {
          jsonResponse(response, 409, { error: "O servidor já está em execução." });
          return;
        }

        const body = await readJson(request);
        if (body.acceptEula !== true) {
          jsonResponse(response, 400, { error: "Confirme a aceitação da EULA para continuar." });
          return;
        }

        const settings = readSettings();
        const directory = verifyServerFiles(settings.serverDirectory);
        fs.writeFileSync(path.join(directory, "eula.txt"), "eula=true\n");
        updateServerProperties(directory, settings.port);
        lastError = "";
        logs = [];

        const child = spawn("java", ["-jar", "server.jar", "nogui"], {
          cwd: directory,
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
        });
        serverProcess = child;
        appendProcessOutput(child.stdout);
        appendProcessOutput(child.stderr);
        child.on("error", (error) => {
          lastError = `Não foi possível iniciar o Java: ${error.message}`;
          serverProcess = null;
        });
        child.on("close", (code) => {
          addLog(`Processo encerrado com código ${code ?? "desconhecido"}.`);
          if (serverProcess === child) serverProcess = null;
        });

        jsonResponse(response, 202, { running: true });
        return;
      }

      if (request.method === "POST" && route === "/api/server/stop") {
        if (!serverProcess) {
          jsonResponse(response, 409, { error: "O servidor não está em execução." });
          return;
        }
        serverProcess.stdin.write("stop\n");
        jsonResponse(response, 202, { stopping: true });
        return;
      }

      if (isApi) {
        jsonResponse(response, 404, { error: "Endpoint não encontrado." });
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }

      serveStatic(request, response);
    } catch (error) {
      jsonResponse(response, 400, { error: error.message });
    }
  });
}

function start() {
  const app = createAppServer();
  app.listen(PORT, HOST, () => {
    console.log(`Revo Minecraft Server Hub: http://${HOST}:${PORT}`);
    console.log(`Sistema: ${os.platform()} · Java Edition`);
  });

  const shutdown = () => {
    if (serverProcess) {
      serverProcess.stdin.write("stop\n");
      const timeout = setTimeout(() => serverProcess?.kill(), 10000);
      timeout.unref();
    }
    app.close();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (require.main === module) start();

module.exports = {
  createAppServer,
  updateServerProperties,
  validateSettings,
  verifyServerFiles,
};
