/* ── Sykelife™ AI Shield — Frontend JS ── */

const API_BASE = "";   // empty = same origin; change to your Render URL in production
// e.g. const API_BASE = "https://sykelife-ai-shield.onrender.com";

let selectedType = "auto";
let lastInput = "";
let imageBase64 = "";
let imageMediaType = "image/jpeg";

// ── Tab Navigation ────────────────────────────────────────────────────────────
document.querySelectorAll(".nav-pill").forEach(pill => {
  pill.addEventListener("click", () => {
    const tab = pill.dataset.tab;
    document.querySelectorAll(".nav-pill").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active"));
    pill.classList.add("active");
    document.getElementById(`tab-${tab}`).classList.add("active");
    if (tab === "threats") loadThreats();
  });
});

// ── Type Chips ────────────────────────────────────────────────────────────────
document.querySelectorAll(".type-chip").forEach(chip => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".type-chip").forEach(c => c.classList.remove("active"));
    chip.classList.add("active");
    selectedType = chip.dataset.type;
  });
});

// ── Keyboard Shortcut ────────────────────────────────────────────────────────
document.getElementById("scan-input").addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") runScan();
});

// ── Main Scan ─────────────────────────────────────────────────────────────────
async function runScan() {
  const input = document.getElementById("scan-input").value.trim();
  if (!input) { flashInput(); return; }

  lastInput = input;
  showLoading(true);
  hideResult();

  try {
    const res = await fetch(`${API_BASE}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input, type: selectedType })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    renderResult(data);
  } catch (err) {
    showError(err.message);
  } finally {
    showLoading(false);
  }
}

// ── Image Scan ────────────────────────────────────────────────────────────────
function handleImageUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  imageMediaType = file.type || "image/jpeg";
  const reader = new FileReader();
  reader.onload = e => {
    imageBase64 = e.target.result;
    const preview = document.getElementById("image-preview");
    preview.src = imageBase64;
    document.getElementById("image-preview-wrap").style.display = "block";
    document.getElementById("upload-zone").style.display = "none";
  };
  reader.readAsDataURL(file);
}

// Drag & Drop
const uploadZone = document.getElementById("upload-zone");
uploadZone.addEventListener("dragover", e => { e.preventDefault(); uploadZone.style.borderColor = "var(--green)"; });
uploadZone.addEventListener("dragleave", () => { uploadZone.style.borderColor = ""; });
uploadZone.addEventListener("drop", e => {
  e.preventDefault();
  uploadZone.style.borderColor = "";
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith("image/")) {
    const dt = new DataTransfer();
    dt.items.add(file);
    document.getElementById("file-input").files = dt.files;
    handleImageUpload({ target: { files: [file] } });
  }
});

async function runImageScan() {
  if (!imageBase64) return;
  showImgLoading(true);

  try {
    const res = await fetch(`${API_BASE}/api/analyze-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: imageBase64, media_type: imageMediaType })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    renderImageResult(data);
  } catch (err) {
    document.getElementById("img-result-panel").innerHTML = `<div class="result-summary" style="color:var(--danger)">❌ Error: ${err.message}</div>`;
    document.getElementById("img-result-panel").style.display = "block";
  } finally {
    showImgLoading(false);
  }
}

// ── Render Result ─────────────────────────────────────────────────────────────
function renderResult(data) {
  const panel = document.getElementById("result-panel");
  const { verdict, risk_level, risk_score, emoji, summary, reasons, suspicious_patterns,
          similar_known_scams, recommendations, domain_age_warning, urgency_language_detected,
          fake_branding_detected, is_ai_generated, community_reports } = data;

  // Verdict badge
  const badge = document.getElementById("verdict-badge");
  const verdictMap = { safe: "✅ SAFE", warning: "⚠️ WARNING", danger: "❌ DANGER" };
  badge.textContent = verdictMap[verdict] || emoji;
  badge.className = `verdict-badge verdict-${verdict}`;

  // Risk score bar
  const fill = document.getElementById("risk-fill");
  const num = document.getElementById("risk-num");
  const score = risk_score || 0;
  fill.style.width = `${score}%`;
  fill.className = `risk-score-fill risk-fill-${risk_level || "low"}`;
  num.textContent = `${score}/100`;

  // Summary
  document.getElementById("result-summary").textContent = summary || "Analysis complete.";

  // Lists
  populateList("reasons-list", reasons);
  populateList("patterns-list", suspicious_patterns);
  populateList("scams-list", similar_known_scams);
  populateList("recs-list", recommendations);

  // Flags
  setFlag("flag-domain", domain_age_warning, "🕐 New Domain — Higher Risk", "🕐 Domain Age OK");
  setFlag("flag-urgency", urgency_language_detected, "🚨 Urgent Language Detected", null);
  setFlag("flag-branding", fake_branding_detected, "🎭 Fake Branding Detected", null);
  setFlag("flag-ai", is_ai_generated === true, "🤖 AI-Generated Content", null);

  const commFlag = document.getElementById("flag-community");
  if (community_reports > 0) {
    commFlag.textContent = `🚩 Flagged by ${community_reports} user${community_reports > 1 ? "s" : ""}`;
    commFlag.classList.add("show");
  } else {
    commFlag.classList.remove("show");
  }

  panel.style.display = "block";
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  loadStats();
}

function renderImageResult(data) {
  const panel = document.getElementById("img-result-panel");
  const { verdict, risk_score, risk_level, summary, reasons, suspicious_patterns,
          recommendations, is_ai_generated } = data;

  const verdictClass = { safe: "verdict-safe", warning: "verdict-warning", danger: "verdict-danger" };
  const verdictLabel = { safe: "✅ SAFE", warning: "⚠️ WARNING", danger: "❌ DANGER" };

  let html = `
    <div class="result-header">
      <div class="verdict-badge ${verdictClass[verdict] || "verdict-warning"}">${verdictLabel[verdict] || "⚠️ CHECK"}</div>
      <div class="result-meta">
        <span class="risk-score-label">RISK SCORE</span>
        <div class="risk-score-bar"><div class="risk-score-fill risk-fill-${risk_level}" style="width:${risk_score}%"></div></div>
        <span class="risk-score-num">${risk_score}/100</span>
      </div>
    </div>
    <p class="result-summary">${summary || "Image analysis complete."}</p>
  `;

  if (is_ai_generated === true) {
    html += `<div class="result-flags"><div class="flag-chip flag-true show">🤖 AI-GENERATED / DEEPFAKE DETECTED</div></div>`;
  } else if (is_ai_generated === false) {
    html += `<div class="result-flags"><div class="flag-chip flag-false show">✅ Appears Authentic</div></div>`;
  }

  html += `<div class="result-grid">`;
  if (reasons?.length) html += blockHtml("⚠️ Risk Reasons", reasons);
  if (suspicious_patterns?.length) html += blockHtml("🕵️ Suspicious Patterns", suspicious_patterns);
  if (recommendations?.length) html += blockHtml("✅ Recommendations", recommendations);
  html += `</div>`;

  panel.innerHTML = html;
  panel.style.display = "block";
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function populateList(id, items) {
  const el = document.getElementById(id);
  if (!items || items.length === 0) {
    el.innerHTML = "<li style='color:var(--text-dim)'>None detected</li>";
  } else {
    el.innerHTML = items.map(i => `<li>${i}</li>`).join("");
  }
}

function setFlag(id, condition, trueLabel, falseLabel) {
  const el = document.getElementById(id);
  if (condition) {
    el.textContent = trueLabel;
    el.className = "flag-chip flag-true show";
  } else if (!condition && falseLabel) {
    el.textContent = falseLabel;
    el.className = "flag-chip flag-false show";
  } else {
    el.className = "flag-chip";
  }
}

function blockHtml(title, items) {
  return `<div class="result-block"><h3>${title}</h3><ul>${items.map(i => `<li>${i}</li>`).join("")}</ul></div>`;
}

function showLoading(show) {
  document.getElementById("loading-panel").style.display = show ? "block" : "none";
  document.getElementById("btn-analyze").disabled = show;
  const texts = ["Scanning for threats...", "Analyzing patterns...", "Checking databases...", "Calculating risk score..."];
  if (show) {
    let i = 0;
    window._loadInterval = setInterval(() => {
      document.getElementById("loading-text").textContent = texts[i % texts.length];
      i++;
    }, 1200);
  } else {
    clearInterval(window._loadInterval);
  }
}

function showImgLoading(show) {
  document.getElementById("img-loading").style.display = show ? "block" : "none";
}

function hideResult() {
  document.getElementById("result-panel").style.display = "none";
}

function clearAll() {
  document.getElementById("scan-input").value = "";
  hideResult();
  document.getElementById("loading-panel").style.display = "none";
}

function flashInput() {
  const ta = document.getElementById("scan-input");
  ta.style.borderColor = "var(--danger)";
  ta.style.boxShadow = "0 0 0 2px var(--danger-dim)";
  ta.placeholder = "⚠️ Please enter something to scan first...";
  setTimeout(() => {
    ta.style.borderColor = "";
    ta.style.boxShadow = "";
    ta.placeholder = "Paste anything suspicious here...";
  }, 2000);
}

function showError(msg) {
  const panel = document.getElementById("result-panel");
  panel.innerHTML = `<p class="result-summary" style="color:var(--danger);border-left-color:var(--danger)">❌ Analysis Error: ${msg}<br><br><small style="color:var(--text-dim)">Make sure your ANTHROPIC_API_KEY is set correctly.</small></p>`;
  panel.style.display = "block";
}

// ── Community Report ──────────────────────────────────────────────────────────
async function reportToComm() {
  if (!lastInput) return;
  try {
    await fetch(`${API_BASE}/api/flag`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: lastInput, flag_type: "scam" })
    });
    alert("🚩 Thank you! Your report has been added to the community database.");
    loadStats();
  } catch (e) {
    alert("Could not submit report.");
  }
}

function copyResult() {
  const panel = document.getElementById("result-panel");
  const text = panel.innerText;
  navigator.clipboard.writeText(text).then(() => alert("📋 Report copied to clipboard!"));
}

// ── Threat Feed ───────────────────────────────────────────────────────────────
async function loadThreats() {
  const grid = document.getElementById("threats-grid");
  grid.innerHTML = `<div class="empty-state">Loading...</div>`;
  try {
    const res = await fetch(`${API_BASE}/api/recent-threats`);
    const threats = await res.json();
    if (!threats.length) {
      grid.innerHTML = `<div class="empty-state">No threats recorded yet. Start scanning!</div>`;
      return;
    }
    grid.innerHTML = threats.map((t, i) => `
      <div class="threat-item ${t.risk}" style="animation-delay:${i * 0.05}s">
        <div class="threat-badge badge-${t.risk}">${t.risk}</div>
        <div class="threat-info">
          <div class="threat-type">${t.type || "Unknown"}</div>
          <div class="threat-meta">${formatDate(t.seen)}</div>
        </div>
        <div class="threat-count">×${t.reports}</div>
      </div>
    `).join("");
  } catch (e) {
    grid.innerHTML = `<div class="empty-state">Could not load threats.</div>`;
  }
}

function formatDate(iso) {
  try { return new Date(iso).toLocaleString(); }
  catch { return iso; }
}

// ── Stats ─────────────────────────────────────────────────────────────────────
async function loadStats() {
  try {
    const res = await fetch(`${API_BASE}/api/stats`);
    const s = await res.json();
    document.getElementById("stat-scanned").textContent = `${s.total_scanned.toLocaleString()} scanned`;
    document.getElementById("stat-risks").textContent = `${s.high_risk_found} high risk`;
  } catch {}
}

// ── Init ──────────────────────────────────────────────────────────────────────
document.getElementById("footer-year").textContent = new Date().getFullYear();
loadStats();
