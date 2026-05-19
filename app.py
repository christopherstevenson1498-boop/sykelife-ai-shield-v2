"""
Sykelife™ AI Shield — Backend API
Flat structure for Render deployment
"""

import os, re, json, hashlib, sqlite3, datetime
from flask import Flask, request, jsonify, render_template
from flask_cors import CORS
import anthropic

# ── App (templates + static live in same folder as app.py) ───────────────────
app = Flask(__name__)
CORS(app)

# ── Anthropic ─────────────────────────────────────────────────────────────────
client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY", ""))

# ── Database ──────────────────────────────────────────────────────────────────
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shield.db")

def init_db():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("""CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        input_hash TEXT, input_type TEXT, input_value TEXT,
        risk_level TEXT, verdict TEXT, report_count INTEGER DEFAULT 1,
        first_seen TEXT, last_seen TEXT)""")
    c.execute("""CREATE TABLE IF NOT EXISTS community_flags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        input_hash TEXT, flagged_at TEXT, flag_type TEXT)""")
    conn.commit()
    conn.close()

init_db()

def hash_input(v): return hashlib.sha256(v.strip().lower().encode()).hexdigest()

def get_count(h):
    conn = sqlite3.connect(DB_PATH)
    row = conn.cursor().execute("SELECT report_count FROM reports WHERE input_hash=?", (h,)).fetchone()
    conn.close()
    return row[0] if row else 0

def save_report(h, itype, ival, risk, verdict):
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    now = datetime.datetime.utcnow().isoformat()
    ex = c.execute("SELECT id,report_count FROM reports WHERE input_hash=?", (h,)).fetchone()
    if ex:
        c.execute("UPDATE reports SET report_count=?,last_seen=? WHERE input_hash=?", (ex[1]+1, now, h))
    else:
        c.execute("INSERT INTO reports VALUES (NULL,?,?,?,?,?,1,?,?)", (h, itype, ival[:300], risk, verdict, now, now))
    conn.commit()
    conn.close()

def flag_community(h, ftype):
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    now = datetime.datetime.utcnow().isoformat()
    c.execute("INSERT INTO community_flags VALUES (NULL,?,?,?)", (h, now, ftype))
    ex = c.execute("SELECT id,report_count FROM reports WHERE input_hash=?", (h,)).fetchone()
    if ex:
        c.execute("UPDATE reports SET report_count=? WHERE input_hash=?", (ex[1]+1, h))
    conn.commit()
    conn.close()

# ── AI ────────────────────────────────────────────────────────────────────────
SYSTEM = """You are Sykelife™ AI Shield — expert cybersecurity AI detecting scams, phishing, malware, fake profiles, AI content, crypto fraud.
Respond ONLY with valid JSON, no markdown, no extra text:
{"verdict":"safe"|"warning"|"danger","risk_level":"low"|"medium"|"high","risk_score":0-100,"emoji":"✅"|"⚠️"|"❌","summary":"one sentence","reasons":[],"suspicious_patterns":[],"similar_known_scams":[],"recommendations":[],"input_type_detected":"url|email|phone|username|crypto_wallet|message|domain|image|unknown","domain_age_warning":true|false,"is_ai_generated":true|false|null,"urgency_language_detected":true|false,"fake_branding_detected":true|false}"""

def analyze_text(val, itype):
    msg = client.messages.create(model="claude-sonnet-4-20250514", max_tokens=1000, system=SYSTEM,
        messages=[{"role":"user","content":f"Analyze (type:{itype}):\n\n{val}"}])
    raw = re.sub(r"^```json\s*|^```\s*|\s*```$","",msg.content[0].text.strip(),flags=re.MULTILINE).strip()
    return json.loads(raw)

def analyze_img(b64, mtype):
    msg = client.messages.create(model="claude-sonnet-4-20250514", max_tokens=1000, system=SYSTEM,
        messages=[{"role":"user","content":[
            {"type":"image","source":{"type":"base64","media_type":mtype,"data":b64}},
            {"type":"text","text":"Analyze: AI-generated? Deepfake? Scam content? Phishing? Fake profile?"}]}])
    raw = re.sub(r"^```json\s*|^```\s*|\s*```$","",msg.content[0].text.strip(),flags=re.MULTILINE).strip()
    return json.loads(raw)

# ── Routes ────────────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/analyze", methods=["POST"])
def analyze():
    data = request.get_json(silent=True) or {}
    val = data.get("input","").strip()
    itype = data.get("type","auto")
    if not val: return jsonify({"error":"No input"}), 400
    h = hash_input(val)
    count = get_count(h)
    try:
        result = analyze_text(val, itype)
        result["community_reports"] = count
        result["others_flagged"] = count > 0
        save_report(h, result.get("input_type_detected", itype), val, result.get("risk_level"), result.get("verdict"))
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/analyze-image", methods=["POST"])
def analyze_image():
    data = request.get_json(silent=True) or {}
    b64 = data.get("image","")
    mtype = data.get("media_type","image/jpeg")
    if not b64: return jsonify({"error":"No image"}), 400
    if "," in b64: b64 = b64.split(",",1)[1]
    try:
        result = analyze_img(b64, mtype)
        result["community_reports"] = 0
        result["others_flagged"] = False
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/flag", methods=["POST"])
def flag():
    data = request.get_json(silent=True) or {}
    val = data.get("input","").strip()
    if not val: return jsonify({"error":"No input"}), 400
    flag_community(hash_input(val), data.get("flag_type","scam"))
    return jsonify({"success":True})

@app.route("/api/stats")
def stats():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    total = c.execute("SELECT COUNT(*) FROM reports").fetchone()[0]
    high = c.execute("SELECT COUNT(*) FROM reports WHERE risk_level='high'").fetchone()[0]
    flags = c.execute("SELECT COUNT(*) FROM community_flags").fetchone()[0]
    conn.close()
    return jsonify({"total_scanned":total,"high_risk_found":high,"community_flags":flags})

@app.route("/api/recent-threats")
def recent_threats():
    conn = sqlite3.connect(DB_PATH)
    rows = conn.cursor().execute(
        "SELECT input_type,risk_level,report_count,last_seen FROM reports WHERE risk_level IN ('medium','high') ORDER BY last_seen DESC LIMIT 20"
    ).fetchall()
    conn.close()
    return jsonify([{"type":r[0],"risk":r[1],"reports":r[2],"seen":r[3]} for r in rows])

@app.route("/api/health")
def health():
    return jsonify({"status":"ok","service":"Sykelife™ AI Shield"})

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)
