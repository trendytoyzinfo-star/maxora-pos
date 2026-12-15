// Maxora POS desktop wrapper: opens the hosted web app in its own window.
const { app, BrowserWindow, shell, Menu } = require("electron");
const fs = require("fs");
const path = require("path");

function readUrl() {
  if (process.env.MAXORA_URL) return process.env.MAXORA_URL;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "app-config.json"), "utf8"));
    return cfg.url || "";
  } catch {
    return "";
  }
}

const APP_URL = readUrl();
const APP_HOST = APP_URL ? new URL(APP_URL).host : "";

function errorPage(message) {
  const html = `<!doctype html><meta charset="utf-8"><body style="font-family:Segoe UI,sans-serif;background:#0f0f11;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center"><div><h2>Maxora POS</h2><p>${message}</p><button onclick="location.href='${APP_URL}'" style="padding:10px 20px;font-size:16px;border:0;border-radius:8px;background:#6D4AFF;color:#fff;cursor:pointer">Retry</button></div></body>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0f0f11",
    title: "Maxora POS",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.maximize();

  if (!APP_URL) {
    win.loadURL(errorPage("App address is not configured."));
    return;
  }

  win.loadURL(APP_URL);

  // Links to other sites open in the normal browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (new URL(url).host === APP_HOST) return { action: "allow" };
    } catch {}
    shell.openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("did-fail-load", (_e, code, _desc, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      win.loadURL(errorPage("Cannot reach the server. Check the internet connection and try again."));
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(createWindow);
  app.on("window-all-closed", () => app.quit());
}
