import os
import uuid
from datetime import datetime, timedelta
from functools import wraps
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import sqlite3
import hashlib
import hmac
import base64
import json

BASE_DIR      = os.path.dirname(os.path.abspath(__file__))
STATIC_FOLDER = os.path.join(BASE_DIR, "static")
UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
DB_PATH       = os.path.join(BASE_DIR, "slideshows.db")
SECRET_KEY    = os.environ.get("SECRET_KEY", "dev-secret-change-in-prod")
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "webp"}

os.makedirs(UPLOAD_FOLDER, exist_ok=True)

app = Flask(__name__, static_folder=STATIC_FOLDER, static_url_path="")
CORS(app)


# ── Database ───────────────────────────────────────────────────────────────────

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def init_db():
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id       TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            email    TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            created  TEXT NOT NULL
        )
    """)
    conn.execute("""
    CREATE TABLE IF NOT EXISTS images (
        id        TEXT PRIMARY KEY,
        user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        filename  TEXT NOT NULL,
        stored_as TEXT NOT NULL,
        section   TEXT DEFAULT 'All Images',
        uploaded  TEXT NOT NULL
    	)
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS slideshows (
            id               TEXT PRIMARY KEY,
            user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name             TEXT NOT NULL,
            delay            INTEGER NOT NULL DEFAULT 1000,
            selected_images  TEXT NOT NULL DEFAULT '[]',
            created          TEXT NOT NULL,
            updated          TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS slides (
            id           TEXT PRIMARY KEY,
            slideshow_id TEXT NOT NULL REFERENCES slideshows(id) ON DELETE CASCADE,
            position     INTEGER NOT NULL,
            image_path   TEXT NOT NULL,
            filename     TEXT NOT NULL
        )
    """)
    # Multiple layouts per user — each has a name, timestamp, and active flag
    conn.execute("""
        CREATE TABLE IF NOT EXISTS customizations (
            id        TEXT PRIMARY KEY,
            user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name      TEXT NOT NULL DEFAULT 'My Layout',
            layout    TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 0,
            created   TEXT NOT NULL
        )
    """)
    conn.commit()
    conn.close()

def migrate_db():
    """Add missing columns to existing databases without losing data."""
    conn = get_db()
    # Add selected_images to slideshows if it doesn't exist
    cols = [r[1] for r in conn.execute("PRAGMA table_info(slideshows)").fetchall()]
    if "selected_images" not in cols:
        conn.execute("ALTER TABLE slideshows ADD COLUMN selected_images TEXT NOT NULL DEFAULT '[]'")
        conn.commit()
    conn.close()

init_db()
migrate_db()


# ── JWT ────────────────────────────────────────────────────────────────────────

def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

def make_token(user_id: str) -> str:
    header  = b64url(json.dumps({"alg":"HS256","typ":"JWT"}).encode())
    exp     = (datetime.utcnow() + timedelta(days=7)).isoformat()
    payload = b64url(json.dumps({"sub": user_id, "exp": exp}).encode())
    sig     = b64url(hmac.new(SECRET_KEY.encode(), f"{header}.{payload}".encode(), hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"

def verify_token(token: str):
    try:
        header, payload, sig = token.split(".")
        expected = b64url(hmac.new(SECRET_KEY.encode(), f"{header}.{payload}".encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        data = json.loads(base64.urlsafe_b64decode(payload + "=="))
        if datetime.fromisoformat(data["exp"]) < datetime.utcnow():
            return None
        return data["sub"]
    except Exception:
        return None

def hash_password(pw: str) -> str:
    salt = os.urandom(16).hex()
    return f"{salt}:{hashlib.sha256((salt + pw).encode()).hexdigest()}"

def check_password(pw: str, stored: str) -> bool:
    try:
        salt, h = stored.split(":")
        return hmac.compare_digest(hashlib.sha256((salt + pw).encode()).hexdigest(), h)
    except Exception:
        return False

def require_auth(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token   = request.headers.get("Authorization","").replace("Bearer ","").strip()
        user_id = verify_token(token)
        if not user_id:
            return jsonify({"error": "Unauthorized"}), 401
        request.user_id = user_id
        return f(*args, **kwargs)
    return decorated


# ── Helpers ────────────────────────────────────────────────────────────────────

def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS

def image_to_dict(row):
    return {
        "id":        row["id"],
        "filename":  row["filename"],
        "stored_as": row["stored_as"],
        "image_url": f"/uploads/{row['stored_as']}",
        "section":   row["section"],  # 🟢 Fixed: Now the frontend knows the category
        "uploaded":  row["uploaded"],
    }

def slideshow_to_dict(row, slides):
    try:
        selected = json.loads(row["selected_images"] or "[]")
    except Exception:
        selected = []
    # Safely read columns (handles old DB rows missing columns)
    return {
        "id":               row["id"],
        "name":             row["name"],
        "delay":            row["delay"],
        "selected_images":  selected,
        "created":          row["created"],
        "updated":          row["updated"],
        "slides": [
            {
                "id":        s["id"],
                "position":  s["position"],
                "image_url": f"/uploads/{s['image_path']}",
                "filename":  s["filename"],
            }
            for s in sorted(slides, key=lambda x: x["position"])
        ],
    }

def customization_to_dict(row):
    return {
        "id":        row["id"],
        "name":      row["name"],
        "layout":    json.loads(row["layout"]),
        "is_active": bool(row["is_active"]),
        "created":   row["created"],
    }


# ── Serve Frontend ─────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory(STATIC_FOLDER, "index.html")

@app.route("/uploads/<path:filename>")
def uploaded_file(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)


# ── Auth ───────────────────────────────────────────────────────────────────────

@app.route("/api/signup", methods=["POST"])
def signup():
    data     = request.get_json()
    username = (data.get("username") or "").strip()
    email    = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if not username or not email or not password:
        return jsonify({"error": "All fields required"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400
    conn = get_db()
    if conn.execute("SELECT id FROM users WHERE email=? OR username=?", (email, username)).fetchone():
        conn.close()
        return jsonify({"error": "Username or email already exists"}), 409
    uid = uuid.uuid4().hex
    now = datetime.utcnow().isoformat()
    conn.execute("INSERT INTO users (id,username,email,password,created) VALUES (?,?,?,?,?)",
                 (uid, username, email, hash_password(password), now))
    conn.commit()
    conn.close()
    return jsonify({"token": make_token(uid), "user": {"id":uid,"username":username,"email":email}}), 201


@app.route("/api/login", methods=["POST"])
def login():
    data     = request.get_json()
    email    = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    conn     = get_db()
    user     = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    conn.close()
    if not user or not check_password(password, user["password"]):
        return jsonify({"error": "Invalid email or password"}), 401
    return jsonify({"token": make_token(user["id"]), "user": {"id":user["id"],"username":user["username"],"email":user["email"]}}), 200


@app.route("/api/me", methods=["GET"])
@require_auth
def me():
    conn       = get_db()
    user       = conn.execute("SELECT * FROM users WHERE id=?", (request.user_id,)).fetchone()
    img_count  = conn.execute("SELECT COUNT(*) FROM images WHERE user_id=?", (request.user_id,)).fetchone()[0]
    show_count = conn.execute("SELECT COUNT(*) FROM slideshows WHERE user_id=?", (request.user_id,)).fetchone()[0]
    conn.close()
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify({
        "id":user["id"],"username":user["username"],"email":user["email"],
        "created":user["created"],"image_count":img_count,"slideshow_count":show_count
    }), 200


# ── Image Library ──────────────────────────────────────────────────────────────

@app.route("/api/images", methods=["GET"])
@require_auth
def list_images():
    conn = get_db()
    rows = conn.execute("SELECT * FROM images WHERE user_id=? ORDER BY uploaded DESC", (request.user_id,)).fetchall()
    conn.close()
    return jsonify([image_to_dict(r) for r in rows]), 200


@app.route("/api/upload", methods=["POST"])
@require_auth
def upload_images():
    if "images" not in request.files:
        return jsonify({"error": "No images provided"}), 400

    # Get the section name from the form data
    # Default to 'All Images' if for some reason it's missing
    section_name = request.form.get("section", "All Images")
    print(f"DEBUG: Received section name: {section_name}")
    files    = request.files.getlist("images")
    uploaded = []
    conn     = get_db()
    now      = datetime.utcnow().isoformat()

    for file in files:
        if file and allowed_file(file.filename):
            ext    = file.filename.rsplit(".", 1)[1].lower()
            unique = f"{uuid.uuid4().hex}.{ext}"
            file.save(os.path.join(UPLOAD_FOLDER, unique))
            
            img_id = uuid.uuid4().hex
            
            # Added 'section' to the INSERT statement
            conn.execute("""
                INSERT INTO images (id, user_id, filename, stored_as, section, uploaded) 
                VALUES (?,?,?,?,?,?)
            """, (img_id, request.user_id, file.filename, unique, section_name, now))

            uploaded.append({
                "id": img_id,
                "image_url": f"/uploads/{unique}",
                "filename": file.filename,
                "section": section_name, # Return this to the frontend
                "uploaded": now
            })

    conn.commit()
    conn.close()
    return jsonify({"uploaded": uploaded}), 200


@app.route("/api/images/<img_id>", methods=["DELETE"])
@require_auth
def delete_image(img_id):
    conn = get_db()
    row  = conn.execute("SELECT * FROM images WHERE id=? AND user_id=?", (img_id, request.user_id)).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Not found"}), 404
    path = os.path.join(UPLOAD_FOLDER, row["stored_as"])
    if os.path.exists(path):
        os.remove(path)
    conn.execute("DELETE FROM images WHERE id=?", (img_id,))
    conn.commit()
    conn.close()
    return jsonify({"deleted": img_id}), 200

@app.route("/api/images", methods=["GET"])
@require_auth
def get_images():
    conn = get_db()
    # 🟢 CRITICAL: Ensure 'section' is included in the SELECT query
    rows = conn.execute("""
        SELECT id, filename, stored_as, section, uploaded 
        FROM images 
        WHERE user_id = ? 
        ORDER BY uploaded DESC
    """, (request.user_id,)).fetchall()
    conn.close()

    images = []
    for r in rows:
        images.append({
            "id": r[0],
            "image_url": f"/uploads/{r[2]}",
            "filename": r[1],
            "section": r[3], # 🟢 This is what the frontend needs to rebuild tabs
            "uploaded": r[4]
        })
    return jsonify(images)

# ── Slideshows ─────────────────────────────────────────────────────────────────

@app.route("/api/slideshow", methods=["POST"])
@require_auth
def save_slideshow():
    data            = request.get_json()
    name            = (data.get("name") or "Untitled").strip()
    delay           = int(data.get("delay", 1000))
    slides          = data.get("slides", [])
    selected_images = json.dumps(data.get("selected_images", []))
    sid             = data.get("id") or uuid.uuid4().hex
    now             = datetime.utcnow().isoformat()
    conn            = get_db()
    if conn.execute("SELECT id FROM slideshows WHERE id=? AND user_id=?", (sid, request.user_id)).fetchone():
        conn.execute("UPDATE slideshows SET name=?,delay=?,selected_images=?,updated=? WHERE id=?",
                     (name,delay,selected_images,now,sid))
        conn.execute("DELETE FROM slides WHERE slideshow_id=?", (sid,))
    else:
        conn.execute("INSERT INTO slideshows (id,user_id,name,delay,selected_images,created,updated) VALUES (?,?,?,?,?,?,?)",
                     (sid,request.user_id,name,delay,selected_images,now,now))
    for s in slides:
        conn.execute("INSERT INTO slides (id,slideshow_id,position,image_path,filename) VALUES (?,?,?,?,?)",
                     (uuid.uuid4().hex,sid,s["position"],s["stored_as"],s["filename"]))
    conn.commit()
    row   = conn.execute("SELECT * FROM slideshows WHERE id=?", (sid,)).fetchone()
    srows = conn.execute("SELECT * FROM slides WHERE slideshow_id=?", (sid,)).fetchall()
    conn.close()
    return jsonify(slideshow_to_dict(row, srows)), 201


@app.route("/api/slideshow", methods=["GET"])
@require_auth
def list_slideshows():
    conn   = get_db()
    rows   = conn.execute("SELECT * FROM slideshows WHERE user_id=? ORDER BY updated DESC", (request.user_id,)).fetchall()
    result = []
    for row in rows:
        slides = conn.execute("SELECT * FROM slides WHERE slideshow_id=?", (row["id"],)).fetchall()
        result.append(slideshow_to_dict(row, slides))
    conn.close()
    return jsonify(result), 200


@app.route("/api/slideshow/<sid>", methods=["GET"])
@require_auth
def get_slideshow(sid):
    conn = get_db()
    row  = conn.execute("SELECT * FROM slideshows WHERE id=? AND user_id=?", (sid, request.user_id)).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Not found"}), 404
    slides = conn.execute("SELECT * FROM slides WHERE slideshow_id=?", (sid,)).fetchall()
    conn.close()
    return jsonify(slideshow_to_dict(row, slides)), 200


@app.route("/api/slideshow/<sid>", methods=["DELETE"])
@require_auth
def delete_slideshow(sid):
    conn = get_db()
    row  = conn.execute("SELECT id FROM slideshows WHERE id=? AND user_id=?", (sid, request.user_id)).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Not found"}), 404
    slides = conn.execute("SELECT * FROM slides WHERE slideshow_id=?", (sid,)).fetchall()
    for s in slides:
        path = os.path.join(UPLOAD_FOLDER, s["image_path"])
        if os.path.exists(path):
            os.remove(path)
    conn.execute("DELETE FROM slides WHERE slideshow_id=?", (sid,))
    conn.execute("DELETE FROM slideshows WHERE id=?", (sid,))
    conn.commit()
    conn.close()
    return jsonify({"deleted": sid}), 200


# ── Customization ──────────────────────────────────────────────────────────────

@app.route("/api/customization", methods=["GET"])
@require_auth
def list_customizations():
    """Return all saved layouts for this user, newest first."""
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM customizations WHERE user_id=? ORDER BY created DESC",
        (request.user_id,)
    ).fetchall()
    conn.close()
    return jsonify([customization_to_dict(r) for r in rows]), 200


@app.route("/api/customization/active", methods=["GET"])
@require_auth
def get_active_customization():
    """Return the currently active layout."""
    conn = get_db()
    row  = conn.execute(
        "SELECT * FROM customizations WHERE user_id=? AND is_active=1 ORDER BY created DESC LIMIT 1",
        (request.user_id,)
    ).fetchone()
    conn.close()
    if not row:
        return jsonify({"layout": {}}), 200
    return jsonify({"id":row["id"],"name":row["name"],"layout":json.loads(row["layout"])}), 200


@app.route("/api/customization", methods=["POST"])
@require_auth
def save_customization():
    """Save a new layout and mark it as active."""
    data   = request.get_json()
    name   = (data.get("name") or "My Layout").strip()
    layout = json.dumps(data.get("layout", {}))
    now    = datetime.utcnow().isoformat()
    cid    = uuid.uuid4().hex
    conn   = get_db()
    # Deactivate all previous layouts for this user
    conn.execute("UPDATE customizations SET is_active=0 WHERE user_id=?", (request.user_id,))
    # Insert new layout as active
    conn.execute(
        "INSERT INTO customizations (id,user_id,name,layout,is_active,created) VALUES (?,?,?,?,1,?)",
        (cid, request.user_id, name, layout, now)
    )
    conn.commit()
    conn.close()
    return jsonify({"id":cid,"name":name,"saved":True}), 200


@app.route("/api/customization/<cid>/activate", methods=["POST"])
@require_auth
def activate_customization(cid):
    """Set a specific layout as active."""
    conn = get_db()
    row  = conn.execute("SELECT id FROM customizations WHERE id=? AND user_id=?", (cid, request.user_id)).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Not found"}), 404
    conn.execute("UPDATE customizations SET is_active=0 WHERE user_id=?", (request.user_id,))
    conn.execute("UPDATE customizations SET is_active=1 WHERE id=?", (cid,))
    conn.commit()
    conn.close()
    return jsonify({"activated": cid}), 200


@app.route("/api/customization/<cid>", methods=["DELETE"])
@require_auth
def delete_customization(cid):
    """Delete a saved layout."""
    conn = get_db()
    conn.execute("DELETE FROM customizations WHERE id=? AND user_id=?", (cid, request.user_id))
    conn.commit()
    conn.close()
    return jsonify({"deleted": cid}), 200


if __name__ == "__main__":
    app.run(debug=True, port=5000)
