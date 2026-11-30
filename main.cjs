const { app, BrowserWindow } = require('electron')
const path = require('path')

function createWindow () {
  const win = new BrowserWindow({
    width: 1280,   // 软件启动时的默认宽度
    height: 800,   // 软件启动时的默认高度
    autoHideMenuBar: true, // 隐藏顶部的丑陋菜单栏，更具现代感
    webPreferences: {
      nodeIntegration: true,
    }
  })

  // 让软件外壳去加载我们写好的网页代码
  win.loadFile(path.join(__dirname, 'dist', 'index.html'))
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})