"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { updateServerProperties, validateSettings, verifyServerFiles } = require("./server");

test("validates and normalizes server settings", () => {
  const settings = validateSettings({
    address: " play.example.net ",
    port: "25570",
    serverDirectory: path.resolve("minecraft-server"),
  });

  assert.deepEqual(settings, {
    address: "play.example.net",
    port: 25570,
    serverDirectory: path.resolve("minecraft-server"),
  });
});

test("rejects unsafe or invalid settings", () => {
  assert.throws(() => validateSettings({ address: "https://example.net", port: 25565 }));
  assert.throws(() => validateSettings({ address: "", port: 65536 }));
  assert.throws(() => validateSettings({ address: "", port: 25565, serverDirectory: "relative/path" }));
});

test("updates only the port and leaves server-ip blank for router forwarding", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "minecraft-hub-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(directory, "server.properties"),
    "# Minecraft config\nmotd=My world\nserver-port=25565\nserver-ip=127.0.0.1\n",
  );

  updateServerProperties(directory, 25570);
  const contents = fs.readFileSync(path.join(directory, "server.properties"), "utf8");
  assert.match(contents, /server-port=25570/);
  assert.match(contents, /server-ip=$/m);
  assert.match(contents, /motd=My world/);
  assert.equal((contents.match(/^server-port=/gm) || []).length, 1);
});

test("requires server.jar inside the configured server folder", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "minecraft-hub-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => verifyServerFiles(directory), /server\.jar/);

  fs.writeFileSync(path.join(directory, "server.jar"), "placeholder");
  assert.equal(verifyServerFiles(directory), fs.realpathSync(directory));
});

test("loads the stylesheet and application script with page-relative URLs", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /href=["']\.\/styles\.css["']/);
  assert.match(html, /src=["']\.\/app\.js["']/);
});
