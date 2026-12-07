const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, ipcMain, screen } = require("electron");
const path = require("path");
const { spawn } = require("child_process");

// Disable autoplay policy so JARVIS can listen immediately on startup without user gesture
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const http = require("http");
const net = require("net");
const fs = require("fs");

let mainWindow = null;
let tray = null;
let pythonProcess = null;
let nodeProcess = null;
let isQuitting = false;
const NODE_PORT = 3000;
const PYTHON_PORT = 8000;
const isDev = !app.isPackaged;
const ROOT_DIR = isDev ? app.getAppPath() : (process.resourcesPath || path.dirname(app.getPath("exe")));

const DATA_DIR = isDev ? ROOT_DIR : path.join(app.getPath("appData"), "jarvis-virtual-os");
const FLOAT_WIDTH = 220;
const FLOAT_HEIGHT = 220;

// Global crash handlers to prevent Electron from closing
process.on("uncaughtException", (err) => {
  console.error("[JARVIS-DESKTOP UNCAUGHT]", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[JARVIS-DESKTOP UNHANDLED REJECTION]", reason);
});

function log(msg) {
  const timestamp = new Date().toISOString().split("T")[1].split(".")[0];
  console.log(`[${timestamp}][JARVIS] ${msg}`);
}

function findPythonPath() {
  const candidates = [
    path.join(DATA_DIR, "jarvis_env", "Scripts", "python.exe"),
    path.join(ROOT_DIR, "jarvis_env", "Scripts", "python.exe"),
    path.join(ROOT_DIR, "..", "jarvis_env", "Scripts", "python.exe"),
    "python",
    "py",
  ];
  for (const c of candidates) {
    try {
      require("child_process").execFileSync(c, ["--version"], { stdio: "ignore" });
      return c;
    } catch {}
  }
  return null;
}

function getAvailablePort(startPort) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.once("error", () => tryPort(port + 1));
      server.once("listening", () => { server.close(); resolve(port); });
      server.listen(port, "127.0.0.1");
    };
    tryPort(startPort);
  });
}

function waitForPort(port, timeout, resolve) {
  const start = Date.now();
  const check = () => {
    const req = http.get(`http://localhost:${port}/api/health`, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    req.on("error", () => {
      req.destroy();
      if (Date.now() - start > timeout) {
        log(`Timeout waiting for port ${port}`);
        resolve(false);
      } else {
        setTimeout(check, 500);
      }
    });
  };
  check();
}

function spawnWithRestart(fn, name, onUpdate) {
  const MAX_RESTARTS = 5;
  let restartCount = 0;
  let restartTimer = null;

  function start() {
    if (isQuitting) return;
    if (restartCount >= MAX_RESTARTS) {
      log(`[${name}] Max restarts (${MAX_RESTARTS}) reached. Giving up.`);
      return;
    }

    const proc = fn();
    if (!proc) return;

    if (onUpdate) onUpdate(proc);

    proc.on("exit", (code, signal) => {
      if (isQuitting) return;
      if (code !== 0 && signal !== "SIGTERM") {
        restartCount++;
        const delay = Math.min(1000 * restartCount, 10000);
        log(`[${name}] Exited (code=${code}, signal=${signal}). Restarting in ${delay}ms (attempt ${restartCount}/${MAX_RESTARTS})...`);
        clearTimeout(restartTimer);
        restartTimer = setTimeout(start, delay);
      }
    });

    return proc;
  }

  return start();
}

function startPythonBackend() {
  return new Promise(async (resolve) => {
    try {
      const pythonPath = findPythonPath();
      if (!pythonPath) { log("Install Python using resources/Setup-Python.bat."); return resolve(false); }
      const scriptPath = path.join(ROOT_DIR, "jarvis-python", "main.py");
      const port = await getAvailablePort(PYTHON_PORT);

      if (!fs.existsSync(scriptPath)) {
        log("Python backend script not found at " + scriptPath);
        return resolve(false);
      }

      log(`Starting Python backend on port ${port}: ${pythonPath} ${scriptPath}`);

      pythonProcess = spawnWithRestart(() => {
        const proc = spawn(pythonPath, [scriptPath, "--port", String(port)], {
          cwd: path.join(ROOT_DIR, "jarvis-python"),
          env: { ...process.env, JARVIS_DATA_DIR: DATA_DIR, PYTHONPATH: path.join(ROOT_DIR, "jarvis-python") },
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });

        proc.stdout.on("data", (d) => {
          const msg = d.toString().trim();
          if (msg) log(`[Python] ${msg}`);
        });
        proc.stderr.on("data", (d) => {
          const msg = d.toString().trim();
          if (msg && !msg.includes("WARNING") && !msg.includes("Deprecation")) log(`[Python] ${msg}`);
        });

        return proc;
      }, "Python", (proc) => { pythonProcess = proc; });

      waitForPort(port, 90000, (success) => {
        if (success) {
          process.env.PYTHON_BACKEND_URL = `http://localhost:${port}`;
          try { fs.writeFileSync(path.join(DATA_DIR, ".jarvis-port"), String(port), "utf-8"); } catch (e) {}
          log(`Python backend ready on port ${port}`);
        } else {
          log("Python backend failed to start within timeout.");
        }
        resolve(success);
      });
    } catch (err) {
      log(`Python backend error: ${err.message}`);
      resolve(false);
    }
  });
}

function startNodeServer() {
  return new Promise((resolve) => {
    if (isDev) {
      log("Dev mode — assuming Node server is already running.");
      return resolve(true);
    }

    try {
      const serverScript = path.join(app.getAppPath(), "dist", "server.cjs");
      if (!fs.existsSync(serverScript)) {
        log("Production server not found at " + serverScript);
        return resolve(false);
      }

      log(`Starting Node server: node ${serverScript}`);

      nodeProcess = spawnWithRestart(() => {
        const proc = spawn(process.execPath, [serverScript], {
          cwd: DATA_DIR,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production", JARVIS_DIST_DIR: path.join(app.getAppPath(), "dist") },
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });

        proc.stdout.on("data", (d) => {
          const msg = d.toString().trim();
          if (msg) log(`[Node] ${msg}`);
        });
        proc.stderr.on("data", (d) => {
          const msg = d.toString().trim();
          if (msg) log(`[Node] ${msg}`);
        });

        return proc;
      }, "Node", (proc) => { nodeProcess = proc; });

      waitForPort(NODE_PORT, 30000, resolve);
    } catch (err) {
      log(`Node server error: ${err.message}`);
      resolve(false);
    }
  });
}

function createTrayIcon() {
  try {
    const iconPath = path.join(__dirname, "icon.png");
    if (fs.existsSync(iconPath)) {
      const trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
      tray = new Tray(trayIcon);
    } else {
      const img = nativeImage.createEmpty();
      tray = new Tray(img);
    }
  } catch {
    tray = new Tray(nativeImage.createEmpty());
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Show JARVIS OS",
      click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => { isQuitting = true; app.quit(); },
    },
  ]);

  tray.setToolTip("JARVIS Virtual OS");
  tray.setContextMenu(contextMenu);

  tray.on("click", () => {
    if (mainWindow) {
      mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    title: "JARVIS HUD",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
    },
    show: false,
  });

  mainWindow.loadURL(`http://localhost:${NODE_PORT}`);

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// IPC handlers
ipcMain.handle("get-app-info", () => ({
  version: app.getVersion(),
  isDev,
  nodePort: NODE_PORT,
  pythonPort: PYTHON_PORT,
}));

ipcMain.handle("minimize-to-tray", () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.handle("minimize-window", () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle("enter-floating-mode", (event, rx, ry) => {
  if (!mainWindow) return;

  const winBounds = mainWindow.getBounds();
  const floatX = winBounds.x + rx;
  const floatY = winBounds.y + ry;

  mainWindow.setSize(FLOAT_WIDTH, FLOAT_HEIGHT, false);
  mainWindow.setPosition(Math.round(floatX), Math.round(floatY), false);
});

ipcMain.handle("drag-window", (event, dx, dy) => {
  if (!mainWindow) return;
  const [x, y] = mainWindow.getPosition();
  mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy), false);
});

ipcMain.handle("exit-floating-mode", () => {
  if (!mainWindow) return;
  mainWindow.setSize(1200, 800, false);
  mainWindow.center();
});

ipcMain.handle("restore-window", () => {
  if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
});

// Grant permission for media, microphone, and notifications
app.on("session-created", (session) => {
  session.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ["media", "microphone", "notifications"];
    callback(webContents?.getURL().startsWith("http://localhost:3000/") && allowed.includes(permission));
  });
  session.setPermissionCheckHandler((webContents, permission) => {
    const allowed = ["media", "microphone"];
    return Boolean(webContents?.getURL().startsWith("http://localhost:3000/")) && allowed.includes(permission);
  });
});

// App lifecycle
app.whenReady().then(async () => {
  log("Starting JARVIS OS Desktop...");

  fs.mkdirSync(DATA_DIR, { recursive: true });
  createTrayIcon();

  log("Provisioning background neural and server interfaces...");
  const [pyResult, nodeResult] = await Promise.allSettled([
    startPythonBackend(),
    startNodeServer()
  ]);

  const nodeSuccess = nodeResult.status === "fulfilled" && nodeResult.value;
  if (!nodeSuccess && !isDev) {
    dialog.showErrorBox(
      "Ingress Server Failure",
      "Failed to boot the JARVIS Node.js application server. Visual OS interface will be unavailable."
    );
  }

  if (!nodeSuccess) { app.quit(); return; }
  createMainWindow();

  log("JARVIS OS is ready.");
});

app.on("before-quit", () => {
  isQuitting = true;
  if (pythonProcess) { pythonProcess.kill(); pythonProcess = null; }
  if (nodeProcess) { nodeProcess.kill(); nodeProcess = null; }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (mainWindow) mainWindow.show();
});
