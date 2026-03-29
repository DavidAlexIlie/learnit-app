const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

let mainWindow

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    title: 'Learnit',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
    backgroundColor: '#f0f2f5',
    show: false,
  })

  const distPath = path.join(__dirname, 'dist', 'index.html')
  if (!fs.existsSync(distPath)) {
    mainWindow.loadURL('data:text/html,' + encodeURIComponent(`
      <body style="font-family:sans-serif;padding:40px;background:#f0f2f5">
        <h2>Build required</h2>
        <p>Run <code>setup.bat</code> in the learnit folder to finish setup.</p>
        <pre>cd E:\\Tool\\learnit\nsetup.bat</pre>
      </body>
    `))
  } else {
    mainWindow.loadFile(distPath)
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
    mainWindow.focus()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(createWindow)

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
