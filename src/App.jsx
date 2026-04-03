import { useState, useEffect, useCallback, createContext, useContext, useRef } from "react";

// ─── Mobile context ───
const MobileCtx = createContext(false);
function useIsMobile() { return useContext(MobileCtx); }

// ─── OTA Update check ───
const APP_VERSION  = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";
const UPDATE_REPO  = typeof __UPDATE_REPO__  !== "undefined" ? __UPDATE_REPO__  : "";

async function checkForUpdate() {
  if (!UPDATE_REPO) return null;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
      { headers: { Accept: "application/vnd.github.v3+json" } }
    );
    if (!res.ok) return null;
    const release = await res.json();
    const latest = (release.tag_name || "").replace(/^v/, "");
    if (!latest || latest === APP_VERSION) return null;
    const apk = release.assets?.find(a => a.name.endsWith(".apk"));
    return apk ? { version: latest, url: apk.browser_download_url } : null;
  } catch { return null; }
}

// ─── GitHub Gist Sync ───
const SYNC_KEY = "learnit-sync-v1";

const BUILT_IN_TOKEN   = typeof __DEFAULT_TOKEN__   !== "undefined" ? __DEFAULT_TOKEN__   : "";
const BUILT_IN_GIST_ID = typeof __DEFAULT_GIST_ID__ !== "undefined" ? __DEFAULT_GIST_ID__ : "";

function getSyncSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(SYNC_KEY)) || {};
    // Fill in build-time defaults for anything missing
    return {
      token:    stored.token    || BUILT_IN_TOKEN,
      gistId:   stored.gistId   || BUILT_IN_GIST_ID,
      lastSync: stored.lastSync || null,
    };
  } catch {
    return { token: BUILT_IN_TOKEN, gistId: BUILT_IN_GIST_ID, lastSync: null };
  }
}
function saveSyncSettings(s) {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(s)); } catch {}
}

async function pushToGist(data, token, gistId) {
  const content = JSON.stringify({ ...data, _syncedAt: new Date().toISOString() }, null, 2);
  const body = { description: "Learnit sync", files: { "learnit-data.json": { content } } };
  if (gistId) {
    const res = await fetch(`https://api.github.com/gists/${gistId}`, {
      method: "PATCH",
      headers: { Authorization: `token ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    return gistId;
  } else {
    const res = await fetch("https://api.github.com/gists", {
      method: "POST",
      headers: { Authorization: `token ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, public: false }),
    });
    if (!res.ok) throw new Error(`Create gist failed (${res.status})`);
    const json = await res.json();
    return json.id;
  }
}

async function pullFromGist(token, gistId) {
  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: { Authorization: `token ${token}` },
  });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const json = await res.json();
  const content = json.files["learnit-data.json"]?.content;
  if (!content) throw new Error("learnit-data.json not found in gist");
  const parsed = JSON.parse(content);
  if (!Array.isArray(parsed.tasks)) throw new Error("Invalid data format");
  return parsed;
}

// ─── Export / Import ───
function exportData(data) {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `learnit-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function readImportFile(file, onSuccess) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (Array.isArray(parsed.tasks) && Array.isArray(parsed.notes) &&
          Array.isArray(parsed.snippets) && Array.isArray(parsed.links)) {
        onSuccess(parsed);
      } else {
        alert("Fisierul nu pare un backup Learnit valid.");
      }
    } catch {
      alert("Nu s-a putut citi fisierul.");
    }
  };
  reader.readAsText(file);
}

const STORAGE_VERSION = "v1";
const COLUMNS = ["todo", "in_progress", "done"];
const COL_LABELS = { todo: "To Do", in_progress: "In Progress", done: "Done" };
const COL_ICONS  = { todo: "○", in_progress: "◐", done: "●" };

const CATEGORIES = [
  { id: "cnn",     label: "CNN",      color: "#e03e3e" },
  { id: "lstm",    label: "LSTM/RNN", color: "#0ca678" },
  { id: "rl",      label: "RL",       color: "#1c7ed6" },
  { id: "nlp",     label: "NLP",      color: "#37b24d" },
  { id: "tabular", label: "Tabular",  color: "#c88400" },
  { id: "audio",   label: "Audio",    color: "#9c36b5" },
  { id: "vision",  label: "Vision",   color: "#e67700" },
  { id: "general", label: "General",  color: "#718096" },
];

// ─── Python Syntax Highlighting ───

const PYTHON_STRINGS    = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
const PYTHON_COMMENTS   = /(#.*$)/gm;
const PYTHON_NUMBERS    = /\b(\d+\.?\d*)\b/g;
const PYTHON_DECORATORS = /(@\w+)/g;
const PYTHON_KEYWORDS   = /\b(def|class|import|from|return|if|elif|else|for|while|try|except|finally|with|as|yield|lambda|and|or|not|in|is|True|False|None|print|self|raise|pass|break|continue|global|nonlocal|assert|del|async|await)\b/g;
const PYTHON_BUILTINS   = /\b(len|range|enumerate|zip|map|filter|sorted|list|dict|set|tuple|int|float|str|bool|type|isinstance|super|property|staticmethod|classmethod|abs|max|min|sum|any|all|open|input|round|iter|next|reversed|format|repr|hash|id|print)\b/g;
const PYTHON_FUNCTIONS  = /\b(\w+)\s*(?=\()/g;

function highlightPython(code) {
  if (!code) return "";
  let parts = [], lastIdx = 0;
  const text = code;
  text.replace(PYTHON_STRINGS, (match, _, offset) => {
    if (offset > lastIdx) parts.push({ type: "code", text: text.slice(lastIdx, offset) });
    parts.push({ type: "string", text: match });
    lastIdx = offset + match.length;
  });
  if (lastIdx < text.length) parts.push({ type: "code", text: text.slice(lastIdx) });
  return parts.map((p) => {
    if (p.type === "string") return `<span style="color:#22863a">${escHtml(p.text)}</span>`;
    let s = escHtml(p.text);
    s = s.replace(PYTHON_COMMENTS,   '<span style="color:#6a737d">$1</span>');
    s = s.replace(PYTHON_DECORATORS, '<span style="color:#e36209">$1</span>');
    s = s.replace(PYTHON_KEYWORDS,   '<span style="color:#d73a49">$1</span>');
    s = s.replace(PYTHON_BUILTINS,   '<span style="color:#005cc5">$1</span>');
    s = s.replace(PYTHON_FUNCTIONS,  '<span style="color:#6f42c1">$1</span>');
    s = s.replace(PYTHON_NUMBERS,    '<span style="color:#005cc5">$1</span>');
    return s;
  }).join("");
}

function escHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ─── Note content renderer: detects ```code``` blocks and highlights them ───
function noteContentToHtml(content) {
  if (!content) return "";
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const codeBlockRegex = /```(\w*)[^\n]*\n([\s\S]*?)```/g;
  let result = "";
  let lastIdx = 0;
  let match;
  while ((match = codeBlockRegex.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      const text = normalized.slice(lastIdx, match.index);
      result += `<span style="white-space:pre-wrap;color:#24292e">${highlightPython(text)}</span>`;
    }
    const lang = match[1] || "python";
    const code = match[2];
    result += `<div style="margin:6px 0;border-radius:6px;overflow:hidden;border:1px solid #e1e4e8;background:#f6f8fa">` +
      `<div style="padding:3px 10px;border-bottom:1px solid #e1e4e8;font-family:monospace;font-size:10px;color:#6a737d;background:#f0f2f5">${escHtml(lang)}</div>` +
      `<pre style="margin:0;padding:8px 12px;background:#f6f8fa;font-family:'JetBrains Mono','Fira Code',monospace;font-size:12px;line-height:1.5;overflow-x:auto;white-space:pre">${highlightPython(code)}</pre>` +
      `</div>`;
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < normalized.length) {
    result += `<span style="white-space:pre-wrap;color:#24292e">${highlightPython(normalized.slice(lastIdx))}</span>`;
  }
  return result || `<span style="white-space:pre-wrap;color:#24292e">${highlightPython(normalized)}</span>`;
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ─── Bell sound (Web Audio API) ───
function playBell() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const t = ctx.currentTime;
    [[1046.5, 0.22], [1318.5, 0.14]].forEach(([freq, vol], i) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t + i * 0.07);
      gain.gain.linearRampToValueAtTime(vol, t + i * 0.07 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + i * 0.07);
      osc.stop(t + i * 0.07 + 0.6);
    });
  } catch {}
}

// ─── Icons ───
const TrashIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
    <path d="M10 11v6M14 11v6M9 6V4h6v2"/>
  </svg>
);
const PencilIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9"/>
    <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>
  </svg>
);
const KanbanIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="18" rx="1"/>
    <rect x="14" y="3" width="7" height="18" rx="1"/>
  </svg>
);
const ListViewIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="8" y1="6"  x2="21" y2="6"/>
    <line x1="8" y1="12" x2="21" y2="12"/>
    <line x1="8" y1="18" x2="21" y2="18"/>
    <circle cx="3" cy="6"  r="1.2" fill="currentColor" stroke="none"/>
    <circle cx="3" cy="12" r="1.2" fill="currentColor" stroke="none"/>
    <circle cx="3" cy="18" r="1.2" fill="currentColor" stroke="none"/>
  </svg>
);
// Nav icons for bottom bar
const NavBoardIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="18" rx="1"/><rect x="14" y="3" width="7" height="18" rx="1"/>
  </svg>
);
const NavCodeIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
  </svg>
);
const NavNoteIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/>
    <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>
  </svg>
);
const NavLinkIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/>
    <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/>
  </svg>
);
const NAV_ICONS = { kanban: NavBoardIcon, snippets: NavCodeIcon, notes: NavNoteIcon, links: NavLinkIcon };

const SyncIcon = ({ spinning, size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    style={spinning ? { animation: "spin 1s linear infinite", display: "block" } : { display: "block" }}>
    <polyline points="1 4 1 10 7 10"/>
    <polyline points="23 20 23 14 17 14"/>
    <path d="M20.49 9A9 9 0 005.64 5.64L1 10M23 14l-4.64 4.36A9 9 0 013.51 15"/>
  </svg>
);
const ExportIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
  </svg>
);
const ImportIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
    <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
);

// ─── Tag context menu + edit components ───

function TagPill({ cat, active, label, isCustom, onClick, onContextMenu }) {
  const timerRef = useRef(null);

  function startLong(e) {
    if (!isCustom || !onContextMenu) return;
    const touch = e.touches?.[0];
    const x = touch ? touch.clientX : 0;
    const y = touch ? touch.clientY : 0;
    timerRef.current = setTimeout(() => onContextMenu(x, y), 500);
  }
  function stopLong() { clearTimeout(timerRef.current); }

  const activeStyle = cat
    ? { background: cat.color + "18", color: cat.color, borderColor: cat.color + "44" }
    : S.filterBtnActive;

  return (
    <button
      style={{ ...S.filterBtn, ...(active ? activeStyle : {}) }}
      onClick={onClick}
      onContextMenu={isCustom && onContextMenu ? (e => { e.preventDefault(); onContextMenu(e.clientX, e.clientY); }) : undefined}
      onTouchStart={startLong} onTouchEnd={stopLong} onTouchMove={stopLong}
    >
      {label}
    </button>
  );
}

function TagContextMenu({ x, y, onEdit, onDelete, onClose }) {
  useEffect(() => {
    const h = () => onClose();
    window.addEventListener("mousedown", h);
    window.addEventListener("touchstart", h);
    return () => { window.removeEventListener("mousedown", h); window.removeEventListener("touchstart", h); };
  }, [onClose]);

  const left = Math.min(x, (typeof window !== "undefined" ? window.innerWidth  : 400) - 150);
  const top  = Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 600) - 100);

  return (
    <div style={{ position: "fixed", zIndex: 500, left, top, background: "#fff", border: "1px solid #e1e4e8", borderRadius: 8, boxShadow: "0 4px 20px rgba(0,0,0,0.15)", padding: "4px 0", minWidth: 130 }}
      onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
      <button style={S.ctxItem} onClick={onEdit}><PencilIcon /><span>Edit</span></button>
      <button style={{ ...S.ctxItem, color: "#e03e3e" }} onClick={onDelete}><TrashIcon /><span>Delete</span></button>
    </div>
  );
}

function TagEditModal({ cat, onSave, onClose }) {
  const [label, setLabel] = useState(cat.label);
  const [color, setColor] = useState(cat.color);
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={{ ...S.modal, maxWidth: 320 }} onClick={e => e.stopPropagation()}>
        <div style={S.modalHeader}>
          <h3 style={S.modalTitle}>Edit Tag</h3>
          <button style={S.modalClose} onClick={onClose}>&#x2715;</button>
        </div>
        <div style={S.field}>
          <label style={S.label}>Name</label>
          <input style={S.input} value={label} autoFocus
            onChange={e => setLabel(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") onSave({ ...cat, label, color }); if (e.key === "Escape") onClose(); }} />
        </div>
        <div style={S.field}>
          <label style={S.label}>Color</label>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input type="color" value={color} onChange={e => setColor(e.target.value)}
              style={{ width: 44, height: 36, border: "1px solid #e1e4e8", borderRadius: 6, cursor: "pointer", padding: 2 }} />
            <span style={{ ...S.catBadge, background: color + "18", color }}>{label || "Preview"}</span>
          </div>
        </div>
        <button style={S.saveBtn} onClick={() => onSave({ ...cat, label, color })}>Save</button>
      </div>
    </div>
  );
}

// ─── OTA Update banner with native installer ───
function UpdateBanner({ info, onDismiss }) {
  const [dlState, setDlState] = useState("idle"); // "idle" | "downloading" | "done" | "error"
  const [errMsg,  setErrMsg]  = useState("");

  async function handleInstall() {
    setDlState("downloading");
    try {
      // Native Android: download to app cache + launch package installer
      if (window.Capacitor?.isNativePlatform?.()) {
        await window.Capacitor.Plugins.Updater.downloadAndInstall({ url: info.url });
        setDlState("done");
      } else {
        // Electron / browser fallback
        window.open(info.url, "_blank");
        setDlState("idle");
      }
    } catch (e) {
      setErrMsg(e.message || "Download esuat");
      setDlState("error");
    }
  }

  return (
    <div style={S.updateBanner}>
      <span style={{ flex: 1, fontSize: 13 }}>
        <strong>Update disponibil</strong> — v{info.version}
        {dlState === "error" && <span style={{ color: "#ffc0c0", marginLeft: 8, fontSize: 11 }}>{errMsg}</span>}
        {dlState === "done"  && <span style={{ color: "#b8f7d0", marginLeft: 8, fontSize: 11 }}>Instaleaza din notificare</span>}
      </span>
      {dlState === "idle" || dlState === "error" ? (
        <button style={S.updateBtn} onClick={handleInstall}>
          ↓ Update
        </button>
      ) : dlState === "downloading" ? (
        <div style={{ color: "rgba(255,255,255,0.85)", display: "flex", alignItems: "center", gap: 6, fontSize: 12, padding: "5px 10px" }}>
          <SyncIcon spinning size={14} /> Descarca...
        </div>
      ) : null}
      <button style={S.updateDismiss} onClick={onDismiss}>✕</button>
    </div>
  );
}

// ─── Default data (pre-seeded tasks) ───
const defaultData = () => ({
  customCategories: [],
  tasks: [
    { id: "k001", column: "todo", category: "cnn",     title: "Transpose - Channels, Width, Height",          description: "Invata sa folosesti transpose ca sa schimbi ordinea dimensiunilor intre Channels, Width, Height.", notes: "" },
    { id: "k002", column: "todo", category: "general", title: "MEMORAT TOATE PROBLEMELE DE NEURAL NETWORK",    description: "0 of 15 probleme memorate.", notes: "" },
    { id: "k003", column: "todo", category: "lstm",    title: "LSTM + RNN + TimeSeries",                       description: "Invata LSTM, RNN si cum se lucreaza cu serii de timp.", notes: "" },
    { id: "k004", column: "todo", category: "cnn",     title: "Channels la output model - [:-1] sau nu",       description: "Intelege ce pui la channels cand faci output la un model, de ce trebuie [:-1] sau cand nu trebuie.", notes: "" },
    { id: "k005", column: "todo", category: "general", title: "Train/Val Split + Scheduler",                   description: "Train_Val_SPLIT + learning rate scheduler.", notes: "" },
    { id: "p001", column: "todo", category: "general", title: "Sami",                                          description: "", notes: "" },
    { id: "p002", column: "todo", category: "nlp",     title: "HieroglyphHunter (GLOVE)",                      description: "In lectia 19. Foloseste GLOVE embeddings.", notes: "" },
    { id: "p003", column: "todo", category: "nlp",     title: "OmVSAI",                                        description: "De facut cu Embeddings.", notes: "" },
    { id: "p004", column: "todo", category: "vision",  title: "GhostHunting",                                  description: "VGG??", notes: "" },
    { id: "p005", column: "todo", category: "vision",  title: "GlitchHunter",                                  description: "UNET.", notes: "" },
    { id: "p006", column: "todo", category: "nlp",     title: "ToxicOnline",                                   description: "Word2Vec.", notes: "" },
    { id: "p007", column: "todo", category: "audio",   title: "SoundOfNature",                                 description: "Sound classification.", notes: "" },
    { id: "p008", column: "todo", category: "general", title: "Skeletoane",                                    description: "CosineSimilarity, IDEI.", notes: "" },
    { id: "p009", column: "todo", category: "lstm",    title: "SavingChristmas",                               description: "Word2Vec + LSTM.", notes: "" },
    { id: "p010", column: "todo", category: "rl",      title: "Darwin",                                        description: "Reinforcement Learning.", notes: "" },
    { id: "p011", column: "todo", category: "audio",   title: "DigitTags",                                     description: "Sound.", notes: "" },
    { id: "p012", column: "todo", category: "vision",  title: "Notatie Bizantina",                             description: "CV clasic.", notes: "" },
    { id: "p013", column: "todo", category: "tabular", title: "PlayFullSequences",                             description: "ML clasic.", notes: "" },
    { id: "p014", column: "todo", category: "vision",  title: "Broken",                                        description: "Image manipulation.", notes: "" },
    { id: "p015", column: "todo", category: "general", title: "TheLostLaboratory",                             description: "numpy random play.", notes: "" },
  ],
  notes: [],
  snippets: [],
  links: [],
});

// ─── Persistent storage via localStorage ───
function usePersistedState(key, init) {
  const [val, setVal]       = useState(init);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${STORAGE_VERSION}:${key}`);
      if (raw) setVal(JSON.parse(raw));
    } catch {}
    setLoaded(true);
  }, [key]);

  const persist = useCallback((v) => {
    setVal(v);
    try { localStorage.setItem(`${STORAGE_VERSION}:${key}`, JSON.stringify(v)); }
    catch (e) { console.error("Storage error:", e); }
  }, [key]);

  return [val, persist, loaded];
}

// ─── Main App ───
export default function App() {
  const [data, setData, loaded] = usePersistedState("learnit", defaultData());
  const [view, setView]               = useState("kanban");
  const [boardLayout, setBoardLayout] = useState("kanban"); // "kanban" | "list"
  const [modal, setModal]             = useState(null);
  const [expandedTask, setExpandedTask] = useState(null);
  const [dragItem, setDragItem]       = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [saveFlash, setSaveFlash]     = useState(false);
  const [isMobile, setIsMobile]       = useState(() => window.innerWidth < 768);
  const [syncSettings, setSyncSettingsState] = useState(() => getSyncSettings());
  const [updateInfo, setUpdateInfo]   = useState(null); // { version, url }
  const importRef = useRef(null);

  function updateSyncSettings(patch) {
    const next = { ...syncSettings, ...patch };
    setSyncSettingsState(next);
    saveSyncSettings(next);
  }

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handler, { passive: true });
    return () => window.removeEventListener("resize", handler);
  }, []);

  // Check for OTA update once on startup (after 3s delay to not block render)
  useEffect(() => {
    const t = setTimeout(() => {
      checkForUpdate().then(info => { if (info) setUpdateInfo(info); });
    }, 3000);
    return () => clearTimeout(t);
  }, []);

  const updateData = useCallback((fn) => {
    const next = { ...data, customCategories: [...(data.customCategories || [])] };
    fn(next);
    setData(next);
    setSaveFlash(true);
    setTimeout(() => setSaveFlash(false), 1200);
  }, [data, setData]);

  const allCategories = [
    ...CATEGORIES,
    ...(data.customCategories || []).filter(c => !CATEGORIES.find(b => b.id === c.id)),
  ];

  function onAddCategory(newCat) {
    updateData(d => {
      if (!d.customCategories) d.customCategories = [];
      if (!d.customCategories.find(c => c.id === newCat.id) && !CATEGORIES.find(c => c.id === newCat.id)) {
        d.customCategories.push(newCat);
      }
    });
  }

  function onEditCategory(id, updates) {
    updateData(d => {
      if (!d.customCategories) return;
      const idx = d.customCategories.findIndex(c => c.id === id);
      if (idx >= 0) d.customCategories[idx] = { ...d.customCategories[idx], ...updates };
    });
  }

  function onDeleteCategory(id) {
    updateData(d => {
      d.customCategories = (d.customCategories || []).filter(c => c.id !== id);
    });
  }

  // ── Task actions for list view ──
  function completeTask(taskId) {
    playBell();
    updateData(d => {
      const idx = d.tasks.findIndex(t => t.id === taskId);
      if (idx < 0) return;
      const [task] = d.tasks.splice(idx, 1);
      task.column = "done";
      // Insert at top of done section (beginning of array, or before first done)
      const firstDone = d.tasks.findIndex(t => t.column === "done");
      if (firstDone < 0) d.tasks.push(task);
      else d.tasks.splice(firstDone, 0, task);
    });
  }

  function uncompleteTask(taskId) {
    updateData(d => {
      const idx = d.tasks.findIndex(t => t.id === taskId);
      if (idx < 0) return;
      const [task] = d.tasks.splice(idx, 1);
      task.column = "todo";
      d.tasks.push(task); // append to end (bottom of todo list)
    });
  }

  function reorderInSection(draggedId, targetId) {
    updateData(d => {
      const fromIdx = d.tasks.findIndex(t => t.id === draggedId);
      const toIdx   = d.tasks.findIndex(t => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
      const [task] = d.tasks.splice(fromIdx, 1);
      const newTo  = d.tasks.findIndex(t => t.id === targetId);
      d.tasks.splice(newTo, 0, task);
    });
  }

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape")          { setModal(null); return; }
      if (e.ctrlKey && e.key === "n")  { e.preventDefault(); openNewModal(view); return; }
      if (e.ctrlKey && e.key === "1")  { e.preventDefault(); setView("kanban");   }
      if (e.ctrlKey && e.key === "2")  { e.preventDefault(); setView("snippets"); }
      if (e.ctrlKey && e.key === "3")  { e.preventDefault(); setView("notes");    }
      if (e.ctrlKey && e.key === "4")  { e.preventDefault(); setView("links");    }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [view]);

  function openNewModal(v) {
    if (v === "kanban")
      setModal({ type: "task",    task:    { id: uid(), title: "", description: "", column: "todo", category: "general", notes: "" }, isNew: true });
    else if (v === "snippets")
      setModal({ type: "snippet", snippet: { id: uid(), title: "", code: "", category: "general", description: "" }, isNew: true });
    else if (v === "notes")
      setModal({ type: "note",    note:    { id: uid(), title: "", content: "", category: "general" }, isNew: true });
    else if (v === "links")
      setModal({ type: "link",    link:    { id: uid(), title: "", url: "", category: "general", description: "" }, isNew: true });
  }

  if (!loaded)
    return <div style={S.loadingWrap}><div style={S.loadingText}>Loading...</div></div>;

  const filteredTasks = data.tasks.filter(
    t => !searchQuery ||
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.description || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const doneCount  = data.tasks.filter(t => t.column === "done").length;
  const totalCount = data.tasks.length;
  const progress   = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const NAV_ITEMS = [
    { id: "kanban",   label: "Board",  hint: "Ctrl+1" },
    { id: "snippets", label: "Code",   hint: "Ctrl+2" },
    { id: "notes",    label: "Notes",  hint: "Ctrl+3" },
    { id: "links",    label: "Links",  hint: "Ctrl+4" },
  ];

  return (
    <MobileCtx.Provider value={isMobile}>
    <div style={{ ...S.app, ...(isMobile ? { overflowX: "hidden" } : {}) }}>
      {/* Header */}
      <div style={{ ...S.header, ...(isMobile ? { padding: "0 16px", height: 50, justifyContent: "space-between" } : {}) }}>
        <span style={S.logoText}>Learnit</span>
        {/* Desktop nav */}
        {!isMobile && (
          <div style={S.nav}>
            {NAV_ITEMS.map(item => (
              <button key={item.id} onClick={e => { e.currentTarget.blur(); setView(item.id); }} title={item.hint}
                style={{ ...S.navBtn, ...(view === item.id ? S.navBtnActive : {}) }}>
                {item.label}
              </button>
            ))}
          </div>
        )}
        <div style={S.headerRight}>
          {saveFlash && <span style={S.savedBadge}>Saved</span>}
          {/* Sync button */}
          <button title="GitHub Gist Sync" style={{ ...S.headerIconBtn, ...(syncSettings.gistId ? { color: "#22863a", borderColor: "#34d05866" } : {}) }}
            onClick={() => setModal({ type: "sync" })}>
            <SyncIcon />
          </button>
          {/* Export button */}
          <button title="Export backup JSON" style={S.headerIconBtn}
            onClick={() => exportData(data)}>
            <ExportIcon />
          </button>
          {/* Import button */}
          <button title="Import backup JSON" style={S.headerIconBtn}
            onClick={() => importRef.current?.click()}>
            <ImportIcon />
          </button>
          <input ref={importRef} type="file" accept=".json,application/json"
            style={{ display: "none" }}
            onChange={e => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (!window.confirm("Inlocuieste toate datele cu backup-ul? (Actiunea nu poate fi anulata)")) return;
              readImportFile(file, (parsed) => {
                setData(parsed);
                setSaveFlash(true);
                setTimeout(() => setSaveFlash(false), 1200);
              });
              e.target.value = "";
            }} />
          {isMobile && view === "kanban" && (
            <button
              style={{ ...S.layoutToggleBtn, padding: "6px 8px" }}
              onClick={() => setBoardLayout(bl => bl === "kanban" ? "list" : "kanban")}
            >
              {boardLayout === "kanban" ? <ListViewIcon /> : <KanbanIcon />}
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {totalCount > 0 && (
        <div style={S.progressWrap} title={`${doneCount}/${totalCount} tasks done`}>
          <div style={{ ...S.progressBar, width: `${progress}%` }} />
        </div>
      )}

      {/* OTA update banner */}
      {updateInfo && (
        <UpdateBanner info={updateInfo} onDismiss={() => setUpdateInfo(null)} />
      )}

      {/* Toolbar — desktop only for non-kanban, mobile has FAB */}
      {view === "kanban" && !isMobile && (
        <div style={S.toolbar}>
          <input style={S.searchInput} placeholder="Search tasks...  (Ctrl+N for new)"
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          <button style={S.addBtn} onClick={() => openNewModal("kanban")}>+ New Task</button>
          <button
            style={{ ...S.layoutToggleBtn, ...(boardLayout === "list" ? S.layoutToggleBtnActive : {}) }}
            onClick={() => setBoardLayout(bl => bl === "kanban" ? "list" : "kanban")}
            title={boardLayout === "kanban" ? "Switch to List view" : "Switch to Board view"}
          >
            {boardLayout === "kanban" ? <ListViewIcon /> : <KanbanIcon />}
          </button>
        </div>
      )}
      {view === "kanban" && isMobile && (
        <div style={{ ...S.toolbar, padding: "8px 12px" }}>
          <input style={{ ...S.searchInput, fontSize: 14, padding: "10px 12px" }}
            placeholder="Search tasks..."
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
        </div>
      )}
      {view !== "kanban" && !isMobile && (
        <div style={S.toolbar}>
          <span style={S.sectionHeading}>
            {view === "snippets" ? "Code Snippets" : view === "notes" ? "Notes & Cheat Sheets" : "Resources & Links"}
          </span>
          <button style={S.addBtn} onClick={() => openNewModal(view)}>
            + New {view === "snippets" ? "Snippet" : view === "notes" ? "Note" : "Link"}
          </button>
        </div>
      )}

      {/* Content */}
      <div style={{ ...S.content, ...(isMobile ? { padding: "12px 12px 12px", overflowX: "hidden", paddingBottom: 80 } : {}) }}>
        {view === "kanban" && boardLayout === "kanban" && (
          <KanbanBoard
            tasks={filteredTasks}
            onEdit={task  => setModal({ type: "task", task: { ...task }, isNew: false })}
            onMove={(id, col) => updateData(d => { const t = d.tasks.find(x => x.id === id); if (t) t.column = col; })}
            onDelete={id  => { if (window.confirm("Delete this task?")) updateData(d => (d.tasks = d.tasks.filter(x => x.id !== id))); }}
            expandedTask={expandedTask}
            setExpandedTask={setExpandedTask}
            dragItem={dragItem}
            setDragItem={setDragItem}
          />
        )}
        {view === "kanban" && boardLayout === "list" && (
          <ListView
            tasks={filteredTasks}
            onEdit={task  => setModal({ type: "task", task: { ...task }, isNew: false })}
            onDelete={id  => { if (window.confirm("Delete this task?")) updateData(d => (d.tasks = d.tasks.filter(x => x.id !== id))); }}
            onComplete={completeTask}
            onUncomplete={uncompleteTask}
            onReorder={reorderInSection}
          />
        )}
        {view === "snippets" && (
          <SnippetsView
            snippets={data.snippets}
            categories={allCategories}
            onAddCategory={onAddCategory}
            onEditCategory={onEditCategory}
            onDeleteCategory={onDeleteCategory}
            onEdit={s  => setModal({ type: "snippet", snippet: { ...s }, isNew: false })}
            onDelete={id => { if (window.confirm("Delete this snippet?")) updateData(d => (d.snippets = d.snippets.filter(x => x.id !== id))); }}
          />
        )}
        {view === "notes" && (
          <NotesView
            notes={data.notes}
            categories={allCategories}
            onAddCategory={onAddCategory}
            onEditCategory={onEditCategory}
            onDeleteCategory={onDeleteCategory}
            onPreview={n => setModal({ type: "notePreview", note: n })}
            onEdit={n  => setModal({ type: "note", note: { ...n }, isNew: false })}
            onDelete={id => { if (window.confirm("Delete this note?")) updateData(d => (d.notes = d.notes.filter(x => x.id !== id))); }}
          />
        )}
        {view === "links" && (
          <LinksView
            links={data.links}
            categories={allCategories}
            onAddCategory={onAddCategory}
            onEditCategory={onEditCategory}
            onDeleteCategory={onDeleteCategory}
            onEdit={l  => setModal({ type: "link", link: { ...l }, isNew: false })}
            onDelete={id => { if (window.confirm("Delete this link?")) updateData(d => (d.links = d.links.filter(x => x.id !== id))); }}
          />
        )}
      </div>

      {/* Stats bar — desktop only */}
      {!isMobile && (
        <div style={S.statsBar}>
          <span style={S.stat}>{doneCount}/{totalCount} tasks done{totalCount > 0 ? ` (${progress}%)` : ""}</span>
          <span style={S.statDiv} /><span style={S.stat}>{data.snippets.length} snippet{data.snippets.length !== 1 ? "s" : ""}</span>
          <span style={S.statDiv} /><span style={S.stat}>{data.notes.length} note{data.notes.length !== 1 ? "s" : ""}</span>
          <span style={S.statDiv} /><span style={S.stat}>{data.links.length} link{data.links.length !== 1 ? "s" : ""}</span>
          <span style={{ ...S.stat, marginLeft: "auto", color: "#c0c8d0" }}>Ctrl+N  new  |  Ctrl+1-4  views  |  Esc  close</span>
        </div>
      )}

      {/* Mobile bottom navigation */}
      {isMobile && (
        <div style={S.bottomNav}>
          {NAV_ITEMS.map(item => {
            const Icon = NAV_ICONS[item.id];
            const active = view === item.id;
            return (
              <button key={item.id}
                onClick={e => { e.currentTarget.blur(); setView(item.id); }}
                style={{ ...S.bottomNavBtn, ...(active ? S.bottomNavBtnActive : {}) }}>
                <Icon size={22} />
                <span style={{ fontSize: 10, marginTop: 2, fontWeight: active ? 600 : 400 }}>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Mobile FAB */}
      {isMobile && !modal && (
        <button style={S.fab} onClick={() => openNewModal(view)}>+</button>
      )}

      {/* Modals */}
      {modal?.type === "sync" && (
        <SyncModal
          settings={syncSettings}
          data={data}
          onPushDone={(gistId) => updateSyncSettings({ gistId, lastSync: new Date().toISOString() })}
          onPullDone={(pulled) => {
            setData(pulled);
            updateSyncSettings({ lastSync: new Date().toISOString() });
            setSaveFlash(true);
            setTimeout(() => setSaveFlash(false), 1200);
          }}
          onSettingsChange={updateSyncSettings}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === "task" && (
        <TaskModal task={modal.task} isNew={modal.isNew} categories={allCategories} onAddCategory={onAddCategory}
          onSave={task => { updateData(d => { const i = d.tasks.findIndex(x => x.id === task.id); if (i >= 0) d.tasks[i] = task; else d.tasks.push(task); }); setModal(null); }}
          onClose={() => setModal(null)} />
      )}
      {modal?.type === "snippet" && (
        <SnippetModal snippet={modal.snippet} isNew={modal.isNew} categories={allCategories} onAddCategory={onAddCategory}
          onSave={s => { updateData(d => { const i = d.snippets.findIndex(x => x.id === s.id); if (i >= 0) d.snippets[i] = s; else d.snippets.push(s); }); setModal(null); }}
          onClose={() => setModal(null)} />
      )}
      {modal?.type === "note" && (
        <NoteModal note={modal.note} isNew={modal.isNew} categories={allCategories} onAddCategory={onAddCategory}
          onSave={n => { updateData(d => { const i = d.notes.findIndex(x => x.id === n.id); if (i >= 0) d.notes[i] = n; else d.notes.push(n); }); setModal(null); }}
          onClose={() => setModal(null)} />
      )}
      {modal?.type === "notePreview" && (
        <NotePreviewModal note={modal.note} categories={allCategories}
          onEdit={() => setModal({ type: "note", note: { ...modal.note }, isNew: false })}
          onClose={() => setModal(null)} />
      )}
      {modal?.type === "link" && (
        <LinkModal link={modal.link} isNew={modal.isNew} categories={allCategories} onAddCategory={onAddCategory}
          onSave={l => { updateData(d => { const i = d.links.findIndex(x => x.id === l.id); if (i >= 0) d.links[i] = l; else d.links.push(l); }); setModal(null); }}
          onClose={() => setModal(null)} />
      )}
    </div>
    </MobileCtx.Provider>
  );
}

// ─── Kanban Board ───

function KanbanBoard({ tasks, onEdit, onMove, onDelete, expandedTask, setExpandedTask, dragItem, setDragItem }) {
  const isMobile = useIsMobile();
  const [collapsedCols, setCollapsedCols] = useState({});

  function toggleCol(col) {
    setCollapsedCols(prev => ({ ...prev, [col]: !prev[col] }));
  }

  return (
    <div style={{ ...S.kanban, ...(isMobile ? { flexDirection: "column", gap: 10, minHeight: 0 } : {}) }}>
      {COLUMNS.map(col => {
        const colColor = col === "done" ? "#22863a" : col === "in_progress" ? "#b08800" : "#959da5";
        const colTasks = tasks.filter(t => t.column === col);
        const collapsed = isMobile && collapsedCols[col];
        return (
          <div key={col} style={{ ...S.column, ...(isMobile ? { minHeight: 0, flex: "none" } : {}) }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); if (dragItem) { onMove(dragItem, col); setDragItem(null); } }}>
            <div style={{ ...S.colHeader, ...(isMobile ? { cursor: "pointer", paddingBottom: collapsed ? 0 : 10, borderBottom: collapsed ? "none" : "1px solid #e1e4e8", marginBottom: collapsed ? 0 : 10 } : {}) }}
              onClick={isMobile ? () => toggleCol(col) : undefined}>
              <span style={{ ...S.colIcon, color: colColor }}>{COL_ICONS[col]}</span>
              <span style={S.colTitle}>{COL_LABELS[col]}</span>
              <span style={S.colCount}>{colTasks.length}</span>
              {isMobile && <span style={{ marginLeft: 6, color: "#959da5", fontSize: 12 }}>{collapsed ? "▶" : "▼"}</span>}
            </div>
            {!collapsed && (
              <div style={S.cardList}>
                {colTasks.map(task => (
                  <TaskCard key={task.id} task={task}
                    onEdit={() => onEdit(task)}
                    onDelete={() => onDelete(task.id)}
                    expanded={expandedTask === task.id}
                    onToggle={() => setExpandedTask(expandedTask === task.id ? null : task.id)}
                    onDragStart={() => setDragItem(task.id)} />
                ))}
                {colTasks.length === 0 && (
                  <div style={S.colEmpty}>Drop tasks here</div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TaskCard({ task, onEdit, onDelete, expanded, onToggle, onDragStart }) {
  const [hov, setHov] = useState(false);
  const cat = CATEGORIES.find(c => c.id === task.category) || CATEGORIES[CATEGORIES.length - 1];
  return (
    <div draggable onDragStart={onDragStart}
      style={{ ...S.card, ...(hov ? S.cardHover : {}) }}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
      <div style={S.cardTop}>
        <span style={{ ...S.catBadge, background: cat.color + "18", color: cat.color }}>{cat.label}</span>
        <div style={S.cardActions}>
          <button style={S.cardBtn} onClick={onEdit} title="Edit"><PencilIcon /></button>
          <button style={{ ...S.cardBtn, color: "#e03e3e" }} onClick={onDelete} title="Delete"><TrashIcon /></button>
        </div>
      </div>
      <div style={S.cardTitle} onClick={onToggle}>{task.title || "Untitled"}</div>
      {task.description && !expanded && (
        <div style={S.cardDesc} onClick={onToggle}>
          {task.description.slice(0, 90)}{task.description.length > 90 ? "..." : ""}
        </div>
      )}
      {expanded && task.description && <div style={S.cardDescFull}>{task.description}</div>}
      {expanded && task.notes && (
        <div style={S.cardNotes}>
          <pre style={S.cardCodeBlock} dangerouslySetInnerHTML={{ __html: highlightPython(task.notes) }} />
        </div>
      )}
    </div>
  );
}

// ─── List View ───

function ListView({ tasks, onEdit, onDelete, onComplete, onUncomplete, onReorder }) {
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);

  const todoTasks = tasks.filter(t => t.column !== "done");
  const doneTasks = tasks.filter(t => t.column === "done");

  function makeDragHandlers(task, section) {
    return {
      draggable: true,
      onDragStart: () => setDragId(task.id),
      onDragEnd:   () => { setDragId(null); setOverId(null); },
      onDragOver:  e  => { e.preventDefault(); if (dragId !== task.id) setOverId(task.id); },
      onDragLeave: ()  => { if (overId === task.id) setOverId(null); },
      onDrop: e => {
        e.preventDefault();
        if (dragId && dragId !== task.id) {
          const draggedTask = tasks.find(t => t.id === dragId);
          const draggedSection = draggedTask?.column === "done" ? "done" : "todo";
          if (draggedSection === section) onReorder(dragId, task.id);
        }
        setDragId(null); setOverId(null);
      },
    };
  }

  return (
    <div style={S.listView}>
      {/* To Do section */}
      <div>
        {todoTasks.map(task => (
          <div key={task.id}
            style={{ borderTop: overId === task.id && dragId && tasks.find(t=>t.id===dragId)?.column !== "done" ? "2px solid #0366d6" : "2px solid transparent" }}
            {...makeDragHandlers(task, "todo")}>
            <ListRow
              task={task} done={false}
              onRowClick={() => onComplete(task.id)}
              onEdit={() => onEdit(task)}
              onDelete={() => onDelete(task.id)}
              faded={dragId === task.id}
            />
          </div>
        ))}
        {todoTasks.length === 0 && (
          <div style={S.listEmpty}>All done! Press Ctrl+N to add more tasks.</div>
        )}
      </div>

      {/* Divider */}
      <div style={S.listDivider}>
        <div style={S.listDividerLine} />
        <span style={S.listDividerLabel}>Completed ({doneTasks.length})</span>
        <div style={S.listDividerLine} />
      </div>

      {/* Done section */}
      <div>
        {doneTasks.map(task => (
          <div key={task.id}
            style={{ borderTop: overId === task.id && dragId && tasks.find(t=>t.id===dragId)?.column === "done" ? "2px solid #0366d6" : "2px solid transparent" }}
            {...makeDragHandlers(task, "done")}>
            <ListRow
              task={task} done={true}
              onRowClick={() => onUncomplete(task.id)}
              onEdit={() => onEdit(task)}
              onDelete={() => onDelete(task.id)}
              faded={dragId === task.id}
            />
          </div>
        ))}
        {doneTasks.length === 0 && (
          <div style={{ ...S.listEmpty, padding: "14px 0", fontSize: 13, color: "#c0c8d0" }}>
            No completed tasks yet.
          </div>
        )}
      </div>
    </div>
  );
}

function ListRow({ task, done, onRowClick, onEdit, onDelete, faded }) {
  const [hov, setHov] = useState(false);
  const cat = CATEGORIES.find(c => c.id === task.category) || CATEGORIES[CATEGORIES.length - 1];

  const rowStyle = {
    ...S.listRow,
    ...(done  ? S.listRowDone  : {}),
    ...(hov && !done ? S.listRowHover : {}),
    ...(hov && done  ? S.listRowDoneHover : {}),
    opacity: faded ? 0.35 : 1,
  };

  return (
    <div style={rowStyle} onClick={onRowClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
      {/* Category badge */}
      <span style={{
        ...S.catBadge,
        background: done ? "#f0f0f0" : cat.color + "18",
        color:      done ? "#aaa"    : cat.color,
        flexShrink: 0,
        alignSelf: "center",
      }}>
        {cat.label}
      </span>

      {/* Title + description */}
      <div style={S.listRowContent}>
        <div style={{ ...S.listRowTitle, ...(done ? S.listRowDoneText : {}) }}>
          {task.title || "Untitled"}
        </div>
        {task.description && (
          <div style={{ ...S.listRowDesc, ...(done ? { ...S.listRowDoneText, fontSize: 12 } : {}) }}>
            {task.description}
          </div>
        )}
      </div>

      {/* Action icons — stop propagation so they don't trigger row click */}
      <div style={{ ...S.listRowActions, opacity: done ? 0.45 : (hov ? 1 : 0.3), transition: "opacity 0.15s" }}
        onClick={e => e.stopPropagation()}>
        <button style={S.listIconBtn} onClick={onEdit} title="Edit"><PencilIcon /></button>
        <button style={{ ...S.listIconBtn, color: "#e03e3e" }} onClick={onDelete} title="Delete"><TrashIcon /></button>
      </div>
    </div>
  );
}

// ─── Snippets View ───

function SnippetsView({ snippets, onEdit, onDelete, categories = CATEGORIES, onAddCategory, onEditCategory, onDeleteCategory }) {
  const [filter, setFilter]         = useState("all");
  const [copiedId, setCopiedId]     = useState(null);
  const [addingCat, setAddingCat]   = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatColor, setNewCatColor] = useState("#718096");
  const [ctxMenu, setCtxMenu]       = useState(null); // { cat, x, y }
  const [editingCat, setEditingCat] = useState(null);

  const filtered = filter === "all" ? snippets : snippets.filter(s => s.category === filter);

  function copySnippet(s) {
    navigator.clipboard.writeText(s.code).catch(() => {});
    setCopiedId(s.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  function handleAddCat() {
    if (!newCatLabel.trim()) return;
    const id = newCatLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20);
    onAddCategory?.({ id, label: newCatLabel.trim(), color: newCatColor });
    setAddingCat(false); setNewCatLabel(""); setNewCatColor("#718096");
  }

  function handleEditCat(updated) {
    onEditCategory?.(updated.id, { label: updated.label, color: updated.color });
    setEditingCat(null);
  }

  function handleDeleteCat(id) {
    onDeleteCategory?.(id);
    setCtxMenu(null);
    if (filter === id) setFilter("all");
  }

  return (
    <div style={S.sectionWrap}>
      <div style={S.filterRow}>
        <TagPill cat={null} active={filter === "all"} label={`All (${snippets.length})`} isCustom={false} onClick={() => setFilter("all")} />
        {categories.map(c => {
          const count = snippets.filter(s => s.category === c.id).length;
          if (!count) return null;
          const isCustom = !CATEGORIES.find(x => x.id === c.id);
          return (
            <TagPill key={c.id} cat={c} active={filter === c.id} label={`${c.label} (${count})`}
              isCustom={isCustom} onClick={() => setFilter(c.id)}
              onContextMenu={(x, y) => setCtxMenu({ cat: c, x, y })} />
          );
        })}
        {onAddCategory && !addingCat && (
          <button style={{ ...S.filterBtn, borderStyle: "dashed", color: "#0366d6", borderColor: "#c8e1ff" }}
            onClick={() => setAddingCat(true)}>+ New</button>
        )}
        {addingCat && (
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <input value={newCatLabel} onChange={e => setNewCatLabel(e.target.value)}
              placeholder="Tag name" autoFocus
              style={{ width: 90, padding: "3px 8px", fontSize: 12, border: "1px solid #e1e4e8", borderRadius: 5, outline: "none", fontFamily: "inherit" }}
              onKeyDown={e => { if (e.key === "Enter") handleAddCat(); if (e.key === "Escape") setAddingCat(false); }} />
            <input type="color" value={newCatColor} onChange={e => setNewCatColor(e.target.value)}
              style={{ width: 28, height: 26, border: "1px solid #e1e4e8", borderRadius: 4, cursor: "pointer", padding: 0 }} />
            <button onClick={handleAddCat} style={{ ...S.filterBtn, background: "#0366d6", color: "#fff", borderColor: "#0366d6" }}>Add</button>
            <button onClick={() => setAddingCat(false)} style={S.filterBtn}>✕</button>
          </div>
        )}
      </div>
      <div style={S.snippetGrid}>
        {filtered.map(s => {
          const cat = categories.find(c => c.id === s.category) || categories[categories.length - 1];
          return (
            <div key={s.id} style={S.snippetCard}>
              <div style={S.snippetHeader}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ ...S.catBadge, background: cat.color + "18", color: cat.color }}>{cat.label}</span>
                  <span style={S.snippetTitle}>{s.title || "Untitled"}</span>
                </div>
                <div style={S.cardActions}>
                  <button style={S.cardBtn} onClick={() => onEdit(s)} title="Edit"><PencilIcon /></button>
                  <button style={{ ...S.cardBtn, color: "#e03e3e" }} onClick={() => onDelete(s.id)} title="Delete"><TrashIcon /></button>
                </div>
              </div>
              {s.description && <div style={S.snippetDesc}>{s.description}</div>}
              <div style={S.codeWrap}>
                <div style={S.codeHeader}>
                  <span style={S.codeLang}>python</span>
                  <button style={{ ...S.copyBtn, ...(copiedId === s.id ? S.copyBtnDone : {}) }} onClick={() => copySnippet(s)}>
                    {copiedId === s.id ? "Copied!" : "Copy"}
                  </button>
                </div>
                <pre style={S.codeBlock} dangerouslySetInnerHTML={{ __html: highlightPython(s.code) }} />
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div style={S.emptyState}>{snippets.length === 0 ? "No snippets yet. Press Ctrl+N to add one." : "No snippets match this filter."}</div>
        )}
      </div>
      {ctxMenu && (
        <TagContextMenu x={ctxMenu.x} y={ctxMenu.y}
          onEdit={() => { setEditingCat(ctxMenu.cat); setCtxMenu(null); }}
          onDelete={() => handleDeleteCat(ctxMenu.cat.id)}
          onClose={() => setCtxMenu(null)} />
      )}
      {editingCat && <TagEditModal cat={editingCat} onSave={handleEditCat} onClose={() => setEditingCat(null)} />}
    </div>
  );
}

// ─── Notes View ───

function NotesView({ notes, onEdit, onDelete, onPreview, categories = CATEGORIES, onAddCategory, onEditCategory, onDeleteCategory }) {
  const [filter, setFilter]         = useState("all");
  const [addingCat, setAddingCat]   = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatColor, setNewCatColor] = useState("#718096");
  const [ctxMenu, setCtxMenu]       = useState(null);
  const [editingCat, setEditingCat] = useState(null);

  const filtered = filter === "all" ? notes : notes.filter(n => n.category === filter);

  function handleAddCat() {
    if (!newCatLabel.trim()) return;
    const id = newCatLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20);
    onAddCategory?.({ id, label: newCatLabel.trim(), color: newCatColor });
    setAddingCat(false); setNewCatLabel(""); setNewCatColor("#718096");
  }

  function handleEditCat(updated) {
    onEditCategory?.(updated.id, { label: updated.label, color: updated.color });
    setEditingCat(null);
  }

  function handleDeleteCat(id) {
    onDeleteCategory?.(id);
    setCtxMenu(null);
    if (filter === id) setFilter("all");
  }

  return (
    <div style={S.sectionWrap}>
      <div style={S.filterRow}>
        <TagPill cat={null} active={filter === "all"} label={`All (${notes.length})`} isCustom={false} onClick={() => setFilter("all")} />
        {categories.map(c => {
          const count = notes.filter(n => n.category === c.id).length;
          if (!count) return null;
          const isCustom = !CATEGORIES.find(x => x.id === c.id);
          return (
            <TagPill key={c.id} cat={c} active={filter === c.id} label={`${c.label} (${count})`}
              isCustom={isCustom} onClick={() => setFilter(c.id)}
              onContextMenu={(x, y) => setCtxMenu({ cat: c, x, y })} />
          );
        })}
        {onAddCategory && !addingCat && (
          <button style={{ ...S.filterBtn, borderStyle: "dashed", color: "#0366d6", borderColor: "#c8e1ff" }}
            onClick={() => setAddingCat(true)}>+ New Tag</button>
        )}
        {addingCat && (
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <input value={newCatLabel} onChange={e => setNewCatLabel(e.target.value)}
              placeholder="Tag name" autoFocus
              style={{ width: 90, padding: "3px 8px", fontSize: 12, border: "1px solid #e1e4e8", borderRadius: 5, outline: "none", fontFamily: "inherit" }}
              onKeyDown={e => { if (e.key === "Enter") handleAddCat(); if (e.key === "Escape") setAddingCat(false); }} />
            <input type="color" value={newCatColor} onChange={e => setNewCatColor(e.target.value)}
              style={{ width: 28, height: 26, border: "1px solid #e1e4e8", borderRadius: 4, cursor: "pointer", padding: 0 }} />
            <button onClick={handleAddCat} style={{ ...S.filterBtn, background: "#0366d6", color: "#fff", borderColor: "#0366d6" }}>Add</button>
            <button onClick={() => setAddingCat(false)} style={S.filterBtn}>✕</button>
          </div>
        )}
      </div>
      <div style={S.notesGrid}>
        {filtered.map(n => {
          const cat = categories.find(c => c.id === n.category) || categories[categories.length - 1];
          const hasCode = /```[\s\S]*?```/.test(n.content);
          return (
            <div key={n.id} style={{ ...S.noteCard, cursor: "pointer" }} onClick={() => onPreview?.(n)}>
              <div style={S.noteHeader} onClick={e => e.stopPropagation()}>
                <span style={{ ...S.catBadge, background: cat.color + "18", color: cat.color }}>{cat.label}</span>
                <div style={S.cardActions}>
                  <button style={S.cardBtn} onClick={() => onEdit(n)} title="Edit"><PencilIcon /></button>
                  <button style={{ ...S.cardBtn, color: "#e03e3e" }} onClick={() => onDelete(n.id)} title="Delete"><TrashIcon /></button>
                </div>
              </div>
              <div style={S.noteTitle}>{n.title || "Untitled"}</div>
              <div style={S.noteContent}
                dangerouslySetInnerHTML={{ __html: noteContentToHtml(n.content) }} />
              {hasCode && (
                <div style={{ marginTop: 6, fontSize: 10, color: "#6a737d", display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontFamily: "monospace", background: "#f0f2f5", padding: "1px 5px", borderRadius: 3 }}>{"</>"}</span>
                  contains code
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && <div style={S.emptyState}>{notes.length === 0 ? "No notes yet. Press Ctrl+N to add one." : "No notes match this filter."}</div>}
      </div>
      {ctxMenu && (
        <TagContextMenu x={ctxMenu.x} y={ctxMenu.y}
          onEdit={() => { setEditingCat(ctxMenu.cat); setCtxMenu(null); }}
          onDelete={() => handleDeleteCat(ctxMenu.cat.id)}
          onClose={() => setCtxMenu(null)} />
      )}
      {editingCat && <TagEditModal cat={editingCat} onSave={handleEditCat} onClose={() => setEditingCat(null)} />}
    </div>
  );
}

// ─── Links View ───

function LinksView({ links, onEdit, onDelete, categories = CATEGORIES, onAddCategory, onEditCategory, onDeleteCategory }) {
  const [filter, setFilter]         = useState("all");
  const [addingCat, setAddingCat]   = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatColor, setNewCatColor] = useState("#718096");
  const [ctxMenu, setCtxMenu]       = useState(null);
  const [editingCat, setEditingCat] = useState(null);

  const filtered = filter === "all" ? links : links.filter(l => l.category === filter);

  function handleAddCat() {
    if (!newCatLabel.trim()) return;
    const id = newCatLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20);
    onAddCategory?.({ id, label: newCatLabel.trim(), color: newCatColor });
    setAddingCat(false); setNewCatLabel(""); setNewCatColor("#718096");
  }

  function handleEditCat(updated) {
    onEditCategory?.(updated.id, { label: updated.label, color: updated.color });
    setEditingCat(null);
  }

  function handleDeleteCat(id) {
    onDeleteCategory?.(id);
    setCtxMenu(null);
    if (filter === id) setFilter("all");
  }

  return (
    <div style={S.sectionWrap}>
      <div style={S.filterRow}>
        <TagPill cat={null} active={filter === "all"} label={`All (${links.length})`} isCustom={false} onClick={() => setFilter("all")} />
        {categories.map(c => {
          const count = links.filter(l => l.category === c.id).length;
          if (!count) return null;
          const isCustom = !CATEGORIES.find(x => x.id === c.id);
          return (
            <TagPill key={c.id} cat={c} active={filter === c.id} label={`${c.label} (${count})`}
              isCustom={isCustom} onClick={() => setFilter(c.id)}
              onContextMenu={(x, y) => setCtxMenu({ cat: c, x, y })} />
          );
        })}
        {onAddCategory && !addingCat && (
          <button style={{ ...S.filterBtn, borderStyle: "dashed", color: "#0366d6", borderColor: "#c8e1ff" }}
            onClick={() => setAddingCat(true)}>+ New Tag</button>
        )}
        {addingCat && (
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <input value={newCatLabel} onChange={e => setNewCatLabel(e.target.value)}
              placeholder="Tag name" autoFocus
              style={{ width: 90, padding: "3px 8px", fontSize: 12, border: "1px solid #e1e4e8", borderRadius: 5, outline: "none", fontFamily: "inherit" }}
              onKeyDown={e => { if (e.key === "Enter") handleAddCat(); if (e.key === "Escape") setAddingCat(false); }} />
            <input type="color" value={newCatColor} onChange={e => setNewCatColor(e.target.value)}
              style={{ width: 28, height: 26, border: "1px solid #e1e4e8", borderRadius: 4, cursor: "pointer", padding: 0 }} />
            <button onClick={handleAddCat} style={{ ...S.filterBtn, background: "#0366d6", color: "#fff", borderColor: "#0366d6" }}>Add</button>
            <button onClick={() => setAddingCat(false)} style={S.filterBtn}>✕</button>
          </div>
        )}
      </div>
      <div style={S.linksGrid}>
        {filtered.map(l => {
          const cat = categories.find(c => c.id === l.category) || categories[categories.length - 1];
          return (
            <div key={l.id} style={S.linkCard}>
              <div style={S.linkTop}>
                <span style={{ ...S.catBadge, background: cat.color + "18", color: cat.color }}>{cat.label}</span>
                <div style={S.cardActions}>
                  <button style={S.cardBtn} onClick={() => onEdit(l)} title="Edit"><PencilIcon /></button>
                  <button style={{ ...S.cardBtn, color: "#e03e3e" }} onClick={() => onDelete(l.id)} title="Delete"><TrashIcon /></button>
                </div>
              </div>
              <div style={S.linkTitle}>{l.title || "Untitled"}</div>
              {l.description && <div style={S.linkDesc}>{l.description}</div>}
              <a href={l.url} target="_blank" rel="noopener noreferrer" style={S.linkUrl}>{l.url}</a>
            </div>
          );
        })}
        {filtered.length === 0 && <div style={S.emptyState}>{links.length === 0 ? "No links yet. Press Ctrl+N to add one." : "No links match this filter."}</div>}
      </div>
      {ctxMenu && (
        <TagContextMenu x={ctxMenu.x} y={ctxMenu.y}
          onEdit={() => { setEditingCat(ctxMenu.cat); setCtxMenu(null); }}
          onDelete={() => handleDeleteCat(ctxMenu.cat.id)}
          onClose={() => setCtxMenu(null)} />
      )}
      {editingCat && <TagEditModal cat={editingCat} onSave={handleEditCat} onClose={() => setEditingCat(null)} />}
    </div>
  );
}

// ─── Modals ───

function ModalShell({ title, onClose, children }) {
  const isMobile = useIsMobile();
  const mobileModalStyle = {
    width: "100%", maxWidth: "100%", maxHeight: "100vh", height: "100vh",
    borderRadius: 0, margin: 0, padding: "16px 16px 100px", overflowY: "auto",
  };
  return (
    <div style={{ ...S.overlay, ...(isMobile ? { alignItems: "flex-start", padding: 0 } : {}) }} onClick={onClose}>
      <div style={{ ...S.modal, ...(isMobile ? mobileModalStyle : {}) }} onClick={e => e.stopPropagation()}>
        <div style={S.modalHeader}>
          <h3 style={S.modalTitle}>{title}</h3>
          <button style={{ ...S.modalClose, padding: "4px 8px", fontSize: 20 }} onClick={onClose} title="Close (Esc)">&#x2715;</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CategorySelect({ value, onChange, categories = CATEGORIES, onAddCategory }) {
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newColor, setNewColor] = useState("#718096");

  function handleAdd() {
    if (!newLabel.trim()) return;
    const id = newLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20);
    const newCat = { id, label: newLabel.trim(), color: newColor };
    onAddCategory?.(newCat);
    onChange(id);
    setAdding(false);
    setNewLabel("");
    setNewColor("#718096");
  }

  return (
    <div style={{ ...S.catSelect, alignItems: "center" }}>
      {categories.map(c => (
        <button key={c.id} onClick={() => onChange(c.id)}
          style={{ ...S.catOption, background: value === c.id ? c.color + "18" : "transparent", color: value === c.id ? c.color : "#586069", borderColor: value === c.id ? c.color + "66" : "#e1e4e8" }}>
          {c.label}
        </button>
      ))}
      {onAddCategory && !adding && (
        <button onClick={() => setAdding(true)}
          style={{ ...S.catOption, borderStyle: "dashed", color: "#0366d6", borderColor: "#c8e1ff" }}>
          + New
        </button>
      )}
      {adding && (
        <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
          <input value={newLabel} onChange={e => setNewLabel(e.target.value)}
            placeholder="Tag name" autoFocus
            style={{ width: 90, padding: "3px 8px", fontSize: 12, border: "1px solid #e1e4e8", borderRadius: 5, outline: "none", fontFamily: "inherit" }}
            onKeyDown={e => { if (e.key === "Enter") handleAdd(); if (e.key === "Escape") setAdding(false); }} />
          <input type="color" value={newColor} onChange={e => setNewColor(e.target.value)}
            style={{ width: 28, height: 26, border: "1px solid #e1e4e8", borderRadius: 4, cursor: "pointer", padding: 0 }} />
          <button onClick={handleAdd} style={{ ...S.catOption, background: "#0366d6", color: "#fff", borderColor: "#0366d6" }}>Add</button>
          <button onClick={() => setAdding(false)} style={S.catOption}>✕</button>
        </div>
      )}
    </div>
  );
}

function TaskModal({ task, isNew, onSave, onClose, categories, onAddCategory }) {
  const [t, setT] = useState(task);
  return (
    <ModalShell title={isNew ? "New Task" : "Edit Task"} onClose={onClose}>
      <div style={S.field}><label style={S.label}>Title</label>
        <input style={S.input} value={t.title} autoFocus placeholder="What needs to be done?"
          onChange={e => setT({ ...t, title: e.target.value })}
          onKeyDown={e => { if (e.key === "Enter") onSave(t); }} />
      </div>
      <div style={S.field}><label style={S.label}>Category</label>
        <CategorySelect value={t.category} onChange={v => setT({ ...t, category: v })} categories={categories} onAddCategory={onAddCategory} />
      </div>
      <div style={S.field}><label style={S.label}>Description</label>
        <textarea style={S.textarea} rows={3} value={t.description || ""} placeholder="Optional details..."
          onChange={e => setT({ ...t, description: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>Code Notes</label>
        <textarea style={{ ...S.textarea, fontFamily: "'JetBrains Mono','Fira Code',monospace", fontSize: 13 }}
          rows={6} value={t.notes || ""} placeholder="# paste code snippets here"
          onChange={e => setT({ ...t, notes: e.target.value })} />
      </div>
      {!isNew && (
        <div style={S.field}><label style={S.label}>Status</label>
          <div style={{ display: "flex", gap: 8 }}>
            {COLUMNS.map(col => {
              const active = t.column === col;
              const bg  = col === "done" ? "#dcffe4" : col === "in_progress" ? "#fff8c5" : "#f6f8fa";
              const clr = col === "done" ? "#22863a" : col === "in_progress" ? "#b08800" : "#24292e";
              const bdr = col === "done" ? "#34d05866" : col === "in_progress" ? "#f0b04466" : "#d0d7de";
              return (
                <button key={col} onClick={() => setT({ ...t, column: col })}
                  style={{ ...S.statusBtn, background: active ? bg : "transparent", color: active ? clr : "#586069", borderColor: active ? bdr : "#e1e4e8" }}>
                  {COL_ICONS[col]} {COL_LABELS[col]}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <button style={S.saveBtn} onClick={() => onSave(t)}>{isNew ? "Create Task" : "Save Changes"}</button>
    </ModalShell>
  );
}

function SnippetModal({ snippet, isNew, onSave, onClose, categories, onAddCategory }) {
  const [s, setS] = useState(snippet);
  return (
    <ModalShell title={isNew ? "New Snippet" : "Edit Snippet"} onClose={onClose}>
      <div style={S.field}><label style={S.label}>Title</label>
        <input style={S.input} value={s.title} autoFocus placeholder="Snippet name..." onChange={e => setS({ ...s, title: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>Category</label>
        <CategorySelect value={s.category} onChange={v => setS({ ...s, category: v })} categories={categories} onAddCategory={onAddCategory} />
      </div>
      <div style={S.field}><label style={S.label}>Description</label>
        <input style={S.input} value={s.description || ""} placeholder="What does this do?" onChange={e => setS({ ...s, description: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>Code</label>
        <textarea style={{ ...S.textarea, fontFamily: "'JetBrains Mono','Fira Code',monospace", fontSize: 13 }}
          rows={14} value={s.code} placeholder="# paste your Python code here" onChange={e => setS({ ...s, code: e.target.value })} />
      </div>
      <button style={S.saveBtn} onClick={() => onSave(s)}>{isNew ? "Create Snippet" : "Save Changes"}</button>
    </ModalShell>
  );
}

function NoteModal({ note, isNew, onSave, onClose, categories, onAddCategory }) {
  const [n, setN] = useState(note);
  return (
    <ModalShell title={isNew ? "New Note" : "Edit Note"} onClose={onClose}>
      <div style={S.field}><label style={S.label}>Title</label>
        <input style={S.input} value={n.title} autoFocus placeholder="Note title..." onChange={e => setN({ ...n, title: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>Category</label>
        <CategorySelect value={n.category} onChange={v => setN({ ...n, category: v })} categories={categories} onAddCategory={onAddCategory} />
      </div>
      <div style={S.field}><label style={S.label}>Content</label>
        <textarea style={S.textarea} rows={14} value={n.content} placeholder="Write your notes, cheat sheets, key concepts..."
          onChange={e => setN({ ...n, content: e.target.value })} />
      </div>
      <button style={S.saveBtn} onClick={() => onSave(n)}>{isNew ? "Create Note" : "Save Changes"}</button>
    </ModalShell>
  );
}

function SyncModal({ settings, data, onPushDone, onPullDone, onSettingsChange, onClose }) {
  const isMobile = useIsMobile();
  const [pushing,    setPushing]    = useState(false);
  const [pulling,    setPulling]    = useState(false);
  const [msg,        setMsg]        = useState("");
  const [msgStatus,  setMsgStatus]  = useState(""); // "ok" | "error"

  async function handlePush() {
    if (!settings.token) { setMsg("Token lipsa."); setMsgStatus("error"); return; }
    setPushing(true); setMsg(""); setMsgStatus("");
    try {
      const id = await pushToGist(data, settings.token, settings.gistId || null);
      onSettingsChange({ gistId: id });
      onPushDone(id);
      setMsg("Pushed!"); setMsgStatus("ok");
      setTimeout(onClose, 800);
    } catch (e) {
      setMsg(e.message); setMsgStatus("error");
    } finally {
      setPushing(false);
    }
  }

  async function handlePull() {
    if (!settings.token || !settings.gistId) { setMsg("Token sau Gist ID lipsa."); setMsgStatus("error"); return; }
    setPulling(true); setMsg(""); setMsgStatus("");
    try {
      const pulled = await pullFromGist(settings.token, settings.gistId);
      onPullDone(pulled);
      setMsg("Aplicat!"); setMsgStatus("ok");
      setTimeout(onClose, 800);
    } catch (e) {
      setMsg(e.message); setMsgStatus("error");
    } finally {
      setPulling(false);
    }
  }

  const mobileStyle = isMobile ? { width: "100%", maxWidth: "100%", height: "auto", maxHeight: "80vh", borderRadius: "12px 12px 0 0", margin: 0, marginTop: "auto", padding: "20px 16px 40px" } : {};
  const lastSync = settings.lastSync ? new Date(settings.lastSync).toLocaleString() : null;

  return (
    <div style={{ ...S.overlay, ...(isMobile ? { alignItems: "flex-end" } : {}) }} onClick={onClose}>
      <div style={{ ...S.modal, maxWidth: 360, ...mobileStyle }} onClick={e => e.stopPropagation()}>
        <div style={S.modalHeader}>
          <h3 style={S.modalTitle}>Sync</h3>
          <button style={S.modalClose} onClick={onClose}>&#x2715;</button>
        </div>

        {lastSync && (
          <div style={{ fontSize: 11, color: "#959da5", marginBottom: 16 }}>Ultima sincronizare: {lastSync}</div>
        )}

        {msg && (
          <div style={{ marginBottom: 14, padding: "8px 12px", borderRadius: 7, fontSize: 13,
            background: msgStatus === "ok" ? "#dcffe4" : "#ffebe9",
            color:      msgStatus === "ok" ? "#22863a" : "#b31d28",
            border:     `1px solid ${msgStatus === "ok" ? "#34d05866" : "#f8514966"}` }}>
            {msg}
          </div>
        )}

        <div style={{ display: "flex", gap: 10 }}>
          <button style={{ ...S.saveBtn, flex: 1, background: "#22863a", marginTop: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}
            onClick={handlePush} disabled={pushing || pulling}>
            {pushing ? <SyncIcon spinning size={16} /> : "↑ Push"}
          </button>
          <button style={{ ...S.saveBtn, flex: 1, background: settings.gistId ? "#0366d6" : "#959da5", marginTop: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}
            onClick={handlePull} disabled={pushing || pulling || !settings.gistId}>
            {pulling ? <SyncIcon spinning size={16} /> : "↓ Pull"}
          </button>
        </div>
      </div>
    </div>
  );
}

function NotePreviewModal({ note, onEdit, onClose, categories = CATEGORIES }) {
  const cat = categories.find(c => c.id === note.category) || categories[categories.length - 1];
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={{ ...S.modal, maxWidth: 660 }} onClick={e => e.stopPropagation()}>
        <div style={S.modalHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ ...S.catBadge, background: cat.color + "18", color: cat.color }}>{cat.label}</span>
            <h3 style={{ ...S.modalTitle, margin: 0 }}>{note.title || "Untitled"}</h3>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={{ ...S.cardBtn, fontSize: 12, padding: "4px 12px" }} onClick={onEdit} title="Edit this note">
              <PencilIcon /> <span style={{ marginLeft: 4 }}>Edit</span>
            </button>
            <button style={S.modalClose} onClick={onClose} title="Close (Esc)">&#x2715;</button>
          </div>
        </div>
        <div style={{ fontSize: 13, color: "#586069", lineHeight: 1.75, overflowY: "auto" }}
          dangerouslySetInnerHTML={{ __html: noteContentToHtml(note.content) }} />
      </div>
    </div>
  );
}

function LinkModal({ link, isNew, onSave, onClose, categories, onAddCategory }) {
  const [l, setL] = useState(link);
  return (
    <ModalShell title={isNew ? "New Link" : "Edit Link"} onClose={onClose}>
      <div style={S.field}><label style={S.label}>Title</label>
        <input style={S.input} value={l.title} autoFocus placeholder="Resource name..." onChange={e => setL({ ...l, title: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>URL</label>
        <input style={S.input} value={l.url} placeholder="https://..." onChange={e => setL({ ...l, url: e.target.value })} />
      </div>
      <div style={S.field}><label style={S.label}>Category</label>
        <CategorySelect value={l.category} onChange={v => setL({ ...l, category: v })} categories={categories} onAddCategory={onAddCategory} />
      </div>
      <div style={S.field}><label style={S.label}>Description</label>
        <input style={S.input} value={l.description || ""} placeholder="What is this resource about?" onChange={e => setL({ ...l, description: e.target.value })} />
      </div>
      <button style={S.saveBtn} onClick={() => onSave(l)}>{isNew ? "Add Link" : "Save Changes"}</button>
    </ModalShell>
  );
}

// ─── Styles ───

const S = {
  app: {
    height: "100%",
    background: "#f0f2f5",
    color: "#24292e",
    fontFamily: "'IBM Plex Sans','Segoe UI',-apple-system,sans-serif",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  loadingWrap: { display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#f0f2f5" },
  loadingText: { color: "#586069", fontSize: 15 },

  // Header
  header: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "0 20px", height: 52, borderBottom: "1px solid #e1e4e8",
    background: "#fff", flexShrink: 0,
  },
  headerRight: { display: "flex", alignItems: "center", gap: 6, minWidth: 80, justifyContent: "flex-end" },
  headerIconBtn: {
    background: "transparent", border: "1px solid #e1e4e8", color: "#586069",
    padding: "5px 7px", borderRadius: 6, cursor: "pointer", display: "flex",
    alignItems: "center", justifyContent: "center", outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  logoText: { fontSize: 17, fontWeight: 700, color: "#0366d6", letterSpacing: "-0.03em" },
  nav:       { display: "flex", gap: 2 },
  navBtn: {
    background: "transparent", border: "1px solid transparent", color: "#586069",
    padding: "6px 14px", borderRadius: 6, cursor: "pointer", fontSize: 13, fontWeight: 500,
    fontFamily: "inherit", outline: "none",
  },
  navBtnActive: { background: "#f1f8ff", borderColor: "#c8e1ff", color: "#0366d6" },
  savedBadge: { fontSize: 11, color: "#22863a", background: "#dcffe4", padding: "2px 8px", borderRadius: 10, fontWeight: 500 },

  // Progress bar
  progressWrap: { height: 3, background: "#e1e4e8", flexShrink: 0 },
  progressBar:  { height: 3, background: "#0366d6", transition: "width 0.4s ease" },

  // Toolbar
  toolbar: {
    display: "flex", gap: 10, padding: "10px 20px", alignItems: "center",
    background: "#fff", borderBottom: "1px solid #e1e4e8", flexShrink: 0,
  },
  sectionHeading: { fontSize: 15, fontWeight: 600, color: "#24292e", flex: 1 },
  searchInput: {
    flex: 1, background: "#f6f8fa", border: "1px solid #e1e4e8", borderRadius: 7,
    padding: "8px 12px", color: "#24292e", fontSize: 13, outline: "none", fontFamily: "inherit",
  },
  addBtn: {
    background: "#0366d6", border: "none", color: "#fff",
    padding: "8px 16px", borderRadius: 7, cursor: "pointer", fontSize: 13, fontWeight: 500,
    whiteSpace: "nowrap", fontFamily: "inherit", flexShrink: 0, outline: "none",
  },
  layoutToggleBtn: {
    background: "transparent", border: "1px solid #e1e4e8", color: "#586069",
    padding: "7px 10px", borderRadius: 7, cursor: "pointer", display: "flex",
    alignItems: "center", justifyContent: "center", flexShrink: 0, outline: "none",
  },
  layoutToggleBtnActive: { background: "#f1f8ff", borderColor: "#c8e1ff", color: "#0366d6" },

  // Content
  content: { flex: 1, padding: "16px 20px 20px", overflow: "auto", overflowX: "hidden" },

  // Kanban
  kanban: { display: "flex", gap: 14, minHeight: 400 },
  column: {
    flex: 1, minWidth: 0, background: "#f6f8fa", borderRadius: 10,
    padding: 10, display: "flex", flexDirection: "column", border: "1px solid #e1e4e8",
  },
  colHeader: { display: "flex", alignItems: "center", gap: 7, paddingBottom: 10, borderBottom: "1px solid #e1e4e8", marginBottom: 10 },
  colIcon:   { fontSize: 13 },
  colTitle:  { fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "#586069" },
  colCount:  { fontSize: 11, color: "#6a737d", background: "#e1e4e8", padding: "1px 7px", borderRadius: 10, marginLeft: "auto" },
  cardList:  { display: "flex", flexDirection: "column", gap: 7, flex: 1, overflowY: "auto" },
  colEmpty:  { color: "#b0b8c1", fontSize: 12, textAlign: "center", padding: "20px 0" },

  card: {
    background: "#fff", border: "1px solid #e1e4e8", borderRadius: 8, padding: 11,
    cursor: "grab", boxShadow: "0 1px 2px rgba(0,0,0,0.04)", outline: "none",
  },
  cardHover:    { borderColor: "#0366d6", boxShadow: "0 2px 8px rgba(3,102,214,0.12)" },
  cardTop:      { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 },
  cardActions:  { display: "flex", gap: 4 },
  cardBtn: {
    background: "transparent", border: "1px solid #e1e4e8", color: "#586069",
    cursor: "pointer", padding: "3px 7px", borderRadius: 4, display: "flex",
    alignItems: "center", justifyContent: "center", outline: "none",
  },
  cardTitle:    { fontSize: 13, fontWeight: 500, color: "#24292e", cursor: "pointer", lineHeight: 1.4 },
  cardDesc:     { fontSize: 12, color: "#6a737d", marginTop: 5, lineHeight: 1.5, cursor: "pointer" },
  cardDescFull: { fontSize: 12, color: "#586069", marginTop: 5, lineHeight: 1.6, whiteSpace: "pre-wrap" },
  cardNotes:    { marginTop: 8, borderTop: "1px solid #e1e4e8", paddingTop: 8 },
  cardCodeBlock: {
    background: "#f6f8fa", borderRadius: 5, padding: 9, fontSize: 12, lineHeight: 1.5,
    overflow: "auto", margin: 0, fontFamily: "'JetBrains Mono','Fira Code',monospace", border: "1px solid #e1e4e8",
  },

  // Category badge (shared)
  catBadge: { fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 5, letterSpacing: "0.01em", userSelect: "none" },

  // List view
  listView: { display: "flex", flexDirection: "column" },
  listRow: {
    display: "flex", alignItems: "center", gap: 12,
    padding: "12px 14px", background: "#fff", borderBottom: "1px solid #f0f2f5",
    cursor: "pointer", userSelect: "none", minHeight: 52,
    WebkitTapHighlightColor: "transparent",
  },
  listRowHover:     { background: "#f1f8ff" },
  listRowDone:      { background: "#fafafa", filter: "grayscale(0.55) opacity(0.72)" },
  listRowDoneHover: { background: "#f6f8fa", filter: "grayscale(0.4) opacity(0.85)" },
  listRowContent: { flex: 1, minWidth: 0 },
  listRowTitle: { fontSize: 13, fontWeight: 500, color: "#24292e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  listRowDesc:  { fontSize: 12, color: "#6a737d", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 1 },
  listRowDoneText: { textDecoration: "line-through", color: "#aaa" },
  listRowActions: { display: "flex", gap: 4, flexShrink: 0 },
  listIconBtn: {
    background: "transparent", border: "none", color: "#586069",
    cursor: "pointer", padding: "4px 5px", borderRadius: 4, display: "flex",
    alignItems: "center", justifyContent: "center", outline: "none",
  },
  listDivider: { display: "flex", alignItems: "center", gap: 10, padding: "14px 14px 10px" },
  listDividerLine:  { flex: 1, height: 1, background: "#e1e4e8" },
  listDividerLabel: { fontSize: 11, fontWeight: 600, color: "#959da5", letterSpacing: "0.05em", textTransform: "uppercase", whiteSpace: "nowrap" },
  listEmpty: { color: "#b0b8c1", textAlign: "center", padding: "32px 0", fontSize: 13 },

  // Sections
  sectionWrap: {},
  filterRow:   { display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" },
  filterBtn: {
    background: "transparent", border: "1px solid #e1e4e8", color: "#586069",
    padding: "4px 12px", borderRadius: 6, cursor: "pointer", fontSize: 12,
    fontWeight: 500, fontFamily: "inherit", outline: "none",
  },
  filterBtnActive: { background: "#f6f8fa", color: "#24292e", borderColor: "#d0d7de" },

  // Snippets
  snippetGrid:   { display: "flex", flexDirection: "column", gap: 14 },
  snippetCard:   { background: "#fff", border: "1px solid #e1e4e8", borderRadius: 10, padding: 16 },
  snippetHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  snippetTitle:  { fontSize: 14, fontWeight: 500, color: "#24292e" },
  snippetDesc:   { fontSize: 12, color: "#6a737d", marginBottom: 10, lineHeight: 1.5 },
  codeWrap:      { borderRadius: 8, overflow: "hidden", border: "1px solid #e1e4e8" },
  codeHeader: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "7px 12px", background: "#f6f8fa", borderBottom: "1px solid #e1e4e8",
  },
  codeLang: { fontSize: 11, color: "#6a737d", fontFamily: "monospace" },
  copyBtn:     { background: "transparent", border: "1px solid #d0d7de", color: "#586069", padding: "2px 10px", borderRadius: 4, cursor: "pointer", fontSize: 11, fontFamily: "inherit", outline: "none" },
  copyBtnDone: { background: "#dcffe4", borderColor: "#34d05866", color: "#22863a" },
  codeBlock: {
    background: "#f6f8fa", padding: "12px 14px", fontSize: 13, lineHeight: 1.6,
    overflow: "auto", margin: 0, fontFamily: "'JetBrains Mono','Fira Code',monospace",
  },

  // Notes
  notesGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(280px,100%),1fr))", gap: 12 },
  noteCard:  { background: "#fff", border: "1px solid #e1e4e8", borderRadius: 10, padding: 14 },
  noteHeader:  { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  noteTitle:   { fontSize: 14, fontWeight: 600, color: "#24292e", marginBottom: 7 },
  noteContent: { fontSize: 13, lineHeight: 1.7, maxHeight: 200, overflow: "auto" },

  // Links
  linksGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(280px,100%),1fr))", gap: 12 },
  linkCard:  { background: "#fff", border: "1px solid #e1e4e8", borderRadius: 10, padding: 14 },
  linkTop:   { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 },
  linkTitle: { fontSize: 14, fontWeight: 500, color: "#24292e", marginBottom: 4 },
  linkDesc:  { fontSize: 12, color: "#6a737d", marginBottom: 7 },
  linkUrl:   { fontSize: 12, color: "#0366d6", wordBreak: "break-all", textDecoration: "none" },

  // Stats bar
  statsBar: {
    display: "flex", alignItems: "center", gap: 12, padding: "7px 20px",
    borderTop: "1px solid #e1e4e8", background: "#fff", flexShrink: 0,
  },
  stat:    { fontSize: 12, color: "#586069" },
  statDiv: { width: 1, height: 12, background: "#e1e4e8", flexShrink: 0 },

  // Modal
  overlay: {
    position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)",
    display: "flex", alignItems: "center", justifyContent: "center",
    zIndex: 100, backdropFilter: "blur(3px)",
  },
  modal: {
    background: "#fff", border: "1px solid #e1e4e8", borderRadius: 12,
    padding: 24, width: "90%", maxWidth: 530, maxHeight: "88vh", overflowY: "auto",
    boxShadow: "0 8px 30px rgba(0,0,0,0.12)",
  },
  modalHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  modalTitle:  { fontSize: 16, fontWeight: 600, margin: 0, color: "#24292e" },
  modalClose: {
    background: "transparent", border: "none", color: "#6a737d",
    fontSize: 17, cursor: "pointer", padding: "0 4px", fontFamily: "inherit", outline: "none",
  },
  field:    { marginBottom: 16 },
  label:    { display: "block", fontSize: 11, fontWeight: 600, color: "#586069", marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" },
  input: {
    width: "100%", background: "#f6f8fa", border: "1px solid #e1e4e8", borderRadius: 7,
    padding: "9px 11px", color: "#24292e", fontSize: 14, outline: "none",
    fontFamily: "inherit", boxSizing: "border-box",
  },
  textarea: {
    width: "100%", background: "#f6f8fa", border: "1px solid #e1e4e8", borderRadius: 7,
    padding: "9px 11px", color: "#24292e", fontSize: 14, outline: "none",
    resize: "vertical", fontFamily: "inherit", lineHeight: 1.6, boxSizing: "border-box",
  },
  catSelect: { display: "flex", gap: 6, flexWrap: "wrap" },
  catOption: {
    padding: "4px 12px", borderRadius: 6, border: "1px solid #e1e4e8",
    cursor: "pointer", fontSize: 12, fontWeight: 500, fontFamily: "inherit", outline: "none",
  },
  statusBtn: {
    padding: "6px 14px", borderRadius: 7, border: "1px solid #e1e4e8",
    cursor: "pointer", fontSize: 12, fontWeight: 500, fontFamily: "inherit", outline: "none",
  },
  saveBtn: {
    width: "100%", background: "#0366d6", border: "none", color: "#fff",
    padding: "11px 20px", borderRadius: 7, cursor: "pointer", fontSize: 14,
    fontWeight: 600, marginTop: 8, fontFamily: "inherit", outline: "none",
  },
  emptyState: { color: "#b0b8c1", textAlign: "center", padding: 48, fontSize: 14 },

  // Tag context menu item
  ctxItem: {
    display: "flex", alignItems: "center", gap: 8, width: "100%",
    background: "transparent", border: "none", color: "#24292e",
    padding: "8px 14px", cursor: "pointer", fontSize: 13, fontFamily: "inherit",
    textAlign: "left", outline: "none",
  },

  // OTA update banner
  updateBanner: {
    display: "flex", alignItems: "center", gap: 10, padding: "9px 16px",
    background: "#0366d6", color: "#fff", fontSize: 13, flexShrink: 0,
  },
  updateBtn: {
    background: "#fff", color: "#0366d6", border: "none",
    padding: "5px 14px", borderRadius: 6, cursor: "pointer", fontWeight: 600,
    fontSize: 12, fontFamily: "inherit", outline: "none", whiteSpace: "nowrap",
  },
  updateDismiss: {
    background: "transparent", border: "none", color: "rgba(255,255,255,0.7)",
    cursor: "pointer", fontSize: 16, padding: "0 4px", outline: "none",
  },

  // Mobile bottom navigation
  bottomNav: {
    position: "fixed", bottom: 0, left: 0, right: 0,
    height: 64, display: "flex", alignItems: "stretch",
    background: "#fff", borderTop: "1px solid #e1e4e8",
    zIndex: 90, boxShadow: "0 -2px 10px rgba(0,0,0,0.06)",
  },
  bottomNavBtn: {
    flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
    background: "transparent", border: "none", color: "#959da5",
    cursor: "pointer", fontFamily: "inherit", gap: 2, outline: "none",
    WebkitTapHighlightColor: "transparent", minHeight: 64,
  },
  bottomNavBtnActive: { color: "#0366d6" },

  // Mobile FAB (Floating Action Button)
  fab: {
    position: "fixed", bottom: 80, right: 20,
    width: 54, height: 54, borderRadius: "50%",
    background: "#0366d6", color: "#fff", border: "none",
    fontSize: 28, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center",
    boxShadow: "0 4px 16px rgba(3,102,214,0.35)", cursor: "pointer", zIndex: 91, outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
};
