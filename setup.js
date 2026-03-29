/**
 * Creates a Learnit shortcut in the Windows Start Menu.
 * Run after: npm install && npm run build
 */
const path = require('path')
const fs   = require('fs')
const os   = require('os')
const { execSync } = require('child_process')

const appDir     = __dirname
const electronExe = path.join(appDir, 'node_modules', 'electron', 'dist', 'electron.exe')
const startMenuDir = path.join(process.env.APPDATA || os.homedir(), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
const shortcutPath = path.join(startMenuDir, 'Learnit.lnk')

if (!fs.existsSync(electronExe)) {
  console.error('\n[!] electron.exe not found at:\n    ' + electronExe)
  console.error('    Make sure npm install completed successfully.\n')
  process.exit(1)
}

// Write a temporary PowerShell script to create the .lnk
const ps = [
  `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${shortcutPath.replace(/\\/g, '\\\\')}')`,
  `$s.TargetPath = '${electronExe.replace(/\\/g, '\\\\')}'`,
  `$s.Arguments = '"${appDir.replace(/\\/g, '\\\\')}"'`,
  `$s.WorkingDirectory = '${appDir.replace(/\\/g, '\\\\')}'`,
  `$s.Description = 'Learnit - ML Study Organizer'`,
  `$s.WindowStyle = 1`,
  `$s.Save()`,
].join('\n')

const tmpFile = path.join(os.tmpdir(), 'learnit-setup-' + Date.now() + '.ps1')
fs.writeFileSync(tmpFile, ps, 'utf8')

try {
  execSync(`powershell -ExecutionPolicy Bypass -File "${tmpFile}"`, { stdio: 'inherit' })
  console.log('\n[OK] Start Menu shortcut created: ' + shortcutPath)
  console.log('     You can now search for "Learnit" in the Start Menu.\n')
} catch (err) {
  console.error('\n[!] Could not create shortcut automatically.')
  console.error('    You can create it manually:')
  console.error('    Target:    ' + electronExe)
  console.error('    Arguments: "' + appDir + '"')
  console.error('    Name:      Learnit\n')
} finally {
  try { fs.unlinkSync(tmpFile) } catch {}
}
