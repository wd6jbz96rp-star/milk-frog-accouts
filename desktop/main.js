'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

app.setName('奶娃记账');

// 便携 / 测试时可以把用户数据目录指到自定义位置
if (process.env.DKA_USER_DATA) {
  app.setPath('userData', process.env.DKA_USER_DATA);
}
if (process.env.DKA_REMOTE_DEBUG) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.DKA_REMOTE_DEBUG);
}

const isMac = process.platform === 'darwin';
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 800,
    minWidth: 380,
    minHeight: 600,
    title: '奶娃记账',
    backgroundColor: '#f4f6f9',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, 'www', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function dataFilePath() {
  return path.join(app.getPath('userData'), 'ledger.json');
}

function registerIpc() {
  ipcMain.handle('dka:load-state', async () => {
    try {
      return await fs.readFile(dataFilePath(), 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  });

  ipcMain.handle('dka:save-state', async (event, data) => {
    if (typeof data !== 'string') return false;
    if (data.length > 200 * 1024 * 1024) return false;
    const filePath = dataFilePath();
    const tmpPath = filePath + '.tmp';
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(tmpPath, data, 'utf8');
    await fs.rename(tmpPath, filePath);
    return true;
  });

  ipcMain.handle('dka:save-text-file', async (event, payload) => {
    const { filename, content, mime } = payload || {};
    if (typeof filename !== 'string' || typeof content !== 'string') {
      return { ok: false, error: '参数错误' };
    }
    if (content.length > 50 * 1024 * 1024) {
      return { ok: false, error: '文件过大' };
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    const ext = path.extname(filename).toLowerCase();
    const filters =
      ext === '.csv'
        ? [{ name: 'CSV 表格', extensions: ['csv'] }]
        : [{ name: 'JSON 备份', extensions: ['json'] }];
    const result = await dialog.showSaveDialog(win, {
      title: '保存文件',
      defaultPath: path.join(app.getPath('downloads'), filename),
      filters,
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      await fs.writeFile(result.filePath, content, 'utf8');
      return { ok: true, path: result.filePath };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : '保存失败' };
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
