/**
 * Learnit OTA publish script
 * Usage:
 *   node scripts/publish.js          — patch bump (1.0.0 → 1.0.1)
 *   node scripts/publish.js minor    — minor bump (1.0.0 → 1.1.0)
 *   node scripts/publish.js major    — major bump (1.0.0 → 2.0.0)
 *   node scripts/publish.js 1.2.3    — set exact version
 *
 * Requires:
 *   - GITHUB_TOKEN env var (or .release-token file)
 *   - "updateRepo": "owner/repo"  in package.json
 */

const { execSync } = require("child_process");
const fs   = require("fs");
const path = require("path");
const https = require("https");

const ROOT = path.resolve(__dirname, "..");
const PKG_PATH = path.join(ROOT, "package.json");

// ─── Read config ────────────────────────────────────────────────────────────

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf-8"));

let repo = pkg.updateRepo || "";
// Accept both "owner/repo" and "https://github.com/owner/repo"
if (repo.includes("github.com/")) {
  repo = repo.replace(/.*github\.com\//, "").replace(/\.git$/, "");
}
if (!repo || !repo.includes("/")) {
  console.error('\n✗  Seteaza "updateRepo": "DavidAlexIlie/learnit-app" in package.json\n');
  process.exit(1);
}
const [owner, repoName] = repo.split("/");

// Token: env var > .release-token file
let token = process.env.GITHUB_TOKEN || "";
if (!token) {
  const tokenFile = path.join(ROOT, ".release-token");
  if (fs.existsSync(tokenFile)) token = fs.readFileSync(tokenFile, "utf-8").trim();
}
if (!token) {
  console.error("\n✗  Ai nevoie de GitHub token.\n");
  console.error("   Optiunea 1: set GITHUB_TOKEN=ghp_xxxx  (in terminal)");
  console.error("   Optiunea 2: creeaza fisierul .release-token cu tokenul (e ignorat de git)\n");
  process.exit(1);
}

// ─── Bump version ───────────────────────────────────────────────────────────

const arg = process.argv[2] || "patch";
const [maj, min, pat] = pkg.version.split(".").map(Number);
let newVersion;
if (/^\d+\.\d+\.\d+$/.test(arg)) {
  newVersion = arg;
} else if (arg === "major") { newVersion = `${maj + 1}.0.0`; }
  else if (arg === "minor") { newVersion = `${maj}.${min + 1}.0`; }
  else                      { newVersion = `${maj}.${min}.${pat + 1}`; }

console.log(`\n📦  ${pkg.version} → ${newVersion}\n`);
pkg.version = newVersion;
fs.writeFileSync(PKG_PATH, JSON.stringify(pkg, null, 2) + "\n");

// ─── Build web + APK ────────────────────────────────────────────────────────

const ANDROID_HOME = "C:\\Users\\David\\AppData\\Local\\Android\\Sdk";
const JAVA_HOME    = "C:\\Program Files\\Eclipse Foundation\\jdk-11.0.12.7-hotspot";
const env = { ...process.env, ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME, JAVA_HOME };

function run(cmd, opts = {}) {
  console.log(`  > ${cmd}`);
  execSync(cmd, { stdio: "inherit", env, cwd: ROOT, ...opts });
}

console.log("🔨  Building web assets...");
run("npm run build");

console.log("\n🔄  Syncing Capacitor...");
run("npx cap sync android");

console.log("\n🤖  Building APK...");
run("gradlew.bat assembleDebug", { cwd: path.join(ROOT, "android") });

const APK_SRC  = path.join(ROOT, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
const APK_DEST = path.join(ROOT, "releases", `learnit-${newVersion}.apk`);
fs.mkdirSync(path.join(ROOT, "releases"), { recursive: true });
fs.copyFileSync(APK_SRC, APK_DEST);
console.log(`\n✓  APK: releases/learnit-${newVersion}.apk`);

// ─── GitHub Release ─────────────────────────────────────────────────────────

function ghRequest(method, endpoint, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const isUpload = endpoint.includes("uploads.github.com");
    const host = isUpload ? "uploads.github.com" : "api.github.com";
    const urlPath = isUpload ? endpoint.replace("https://uploads.github.com", "") : endpoint;
    const postData = body ? (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))) : null;

    const options = {
      hostname: host,
      path: urlPath,
      method,
      headers: {
        Authorization: `token ${token}`,
        "User-Agent":  "learnit-publish",
        Accept:        "application/vnd.github.v3+json",
        ...(postData && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}),
        ...(postData ? { "Content-Length": postData.length } : {}),
        ...extraHeaders,
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        if (res.statusCode >= 400) {
          reject(new Error(`GitHub API ${res.statusCode}: ${data}`));
        } else {
          try { resolve(JSON.parse(data)); } catch { resolve(data); }
        }
      });
    });
    req.on("error", reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function publish() {
  const tag = `v${newVersion}`;
  console.log(`\n🚀  Creating GitHub release ${tag}...`);

  // Delete existing release/tag if same version was already released
  try {
    const existing = await ghRequest("GET", `/repos/${owner}/${repoName}/releases/tags/${tag}`);
    if (existing.id) {
      await ghRequest("DELETE", `/repos/${owner}/${repoName}/releases/${existing.id}`);
      console.log("   (deleted old release with same tag)");
    }
  } catch {}
  try {
    await ghRequest("DELETE", `/repos/${owner}/${repoName}/git/refs/tags/${tag}`);
  } catch {}

  // Create release
  const release = await ghRequest("POST", `/repos/${owner}/${repoName}/releases`, {
    tag_name: tag,
    name:     `Learnit ${newVersion}`,
    body:     `OTA update — versiunea ${newVersion}`,
    draft:    false,
    prerelease: false,
  });
  console.log(`   Release creat: ${release.html_url}`);

  // Upload APK
  console.log("   Uploading APK...");
  const apkBuffer = fs.readFileSync(APK_DEST);
  const uploadUrl = release.upload_url.replace("{?name,label}", "");
  await ghRequest(
    "POST",
    `${uploadUrl}?name=learnit-${newVersion}.apk`,
    apkBuffer,
    { "Content-Type": "application/vnd.android.package-archive" }
  );
  console.log(`\n✅  Publicat! Versiunea ${newVersion} e live pe GitHub Releases.`);
  console.log(`   App-ul Android va detecta update-ul la urmatoarea deschidere.\n`);
}

publish().catch((e) => {
  console.error("\n✗  Eroare la publicare:", e.message, "\n");
  process.exit(1);
});
