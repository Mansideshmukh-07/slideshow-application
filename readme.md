# ◈ Frameflow — Slideshow Maker

A full-stack web application that lets users organize images into sections, build drag-and-drop slideshows, and customize the interface layout — all persisted per user in a SQLite database.

---

## Features

- **User Authentication** — Signup, login, and JWT-based session management
- **Image Library** — Upload images, organize into named sections, view with upload dates
- **Section Management** — Create, rename, and delete custom sections; images default to "All Images"
- **Cross-section Selection** — Select images from multiple sections for a single slideshow
- **Drag & Drop Arrange** — Drag images from pool into slide slots using jQuery UI
- **Slideshow Playback** — Play slideshow with configurable delay, fade transitions, fullscreen view
- **Save & Reload** — Slideshows saved to DB with slide order and selected images restored on reload
- **UI Customization** — Drag and resize buttons, save named layouts per user, auto-applied on login

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Backend | Python, Flask, Flask-CORS |
| Database | SQLite (via Python sqlite3) |
| Auth | Custom JWT (HMAC-SHA256, no external lib) |
| Frontend | HTML, CSS, Vanilla JavaScript |
| Drag & Drop | jQuery UI (draggable + droppable) |
| Fonts | Google Fonts — Playfair Display, DM Sans |

---

## Project Structure

```
slideshow-backend/
├── app.py                  # Flask backend — all API routes
├── requirements.txt        # Python dependencies
├── uploads/                # Uploaded image files (auto-created)
├── slideshows.db           # SQLite database (auto-created)
└── static/
    ├── index.html          # Full SPA — auth, gallery, arrange screens
    ├── style.css           # Complete dark-theme stylesheet
    └── script.js           # All frontend logic
```

---

## Database Schema

```
users            — id, username, email, password, created
sections         — id, user_id, name  (unique per user)
images           — id, user_id, filename, stored_as, section, uploaded
slideshows       — id, user_id, name, delay, selected_images, created, updated
slides           — id, slideshow_id, position, image_path, filename
customizations   — id, user_id, name, layout, is_active, created
```

---

## API Endpoints

### Auth
| Method | Route | Description |
|--------|-------|-------------|
| POST | `/api/signup` | Register new user |
| POST | `/api/login` | Login, returns JWT token |
| GET | `/api/me` | Get current user info |

### Sections
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/api/sections` | List all sections for user |
| POST | `/api/sections` | Create new section |
| DELETE | `/api/sections/<name>` | Delete section (images move to All Images) |
| POST | `/api/sections/<name>/rename` | Rename section |

### Images
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/api/images` | Get all images for user |
| POST | `/api/upload` | Upload images to a section |
| DELETE | `/api/images/<id>` | Delete image from library and disk |
| POST | `/api/images/<id>/move` | Move image to different section |

### Slideshows
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/api/slideshow` | List all saved slideshows |
| POST | `/api/slideshow` | Save or update slideshow |
| GET | `/api/slideshow/<id>` | Get single slideshow |
| DELETE | `/api/slideshow/<id>` | Delete slideshow |

### Customization
| Method | Route | Description |
|--------|-------|-------------|
| GET | `/api/customization` | List all saved layouts |
| POST | `/api/customization` | Save new layout |
| GET | `/api/customization/active` | Get currently active layout |
| POST | `/api/customization/<id>/activate` | Set layout as active |
| DELETE | `/api/customization/<id>` | Delete a layout |

---

## Setup & Run

### 1. Clone and install dependencies

```bash
git clone <your-repo-url>
cd slideshow-backend
python3 -m venv venv
source venv/bin/activate
pip install flask flask-cors
```

### 2. Run the server

```bash
python3 app.py
```

### 3. Open in browser

```
http://127.0.0.1:5000
```

The database and uploads folder are created automatically on first run.

---

## How It Works

### Authentication Flow
1. User signs up → password is salted and hashed with SHA-256
2. Server returns a JWT token (signed with HMAC-SHA256)
3. Token stored in `localStorage`, attached to every API request as `Authorization: Bearer <token>`
4. On page load, token is verified via `GET /api/me` — if invalid, user is redirected to login

### Image & Section Flow
1. User uploads images → modal asks which section to save to (default: All Images)
2. Section is stored as a text field on each image row in DB
3. Sections table stores named sections independently — so empty sections persist on reload
4. Home page loads `GET /api/sections` and `GET /api/images` in parallel
5. Section tabs are built from DB data, grid is filtered client-side by active section

### Slideshow Flow
1. User selects images across multiple sections → clicks "Use Selected"
2. Arrange screen opens — left pool shows selected images, right shows empty slide slots
3. User drags images from pool into slots → saves order in `tableOrder` array
4. On save → `selected_images` (ordered objects) + `slides` (positions) both saved to DB
5. On reload → `selected_images` restored to left pool, `slides` restored to table slots — independently

### Customization Flow
1. User clicks Customize → 4 options: Start, Load, Default, Maybe Later
2. Start Customizing → buttons become draggable + resizable (jQuery mouse events)
3. Save Customization → applies positions to page (no DB)
4. Save Layout → saves to DB with a name, marked as active
5. On login → `GET /api/customization/active` auto-applies the last saved layout

## Author

Built as a personal project — full stack development with Flask, SQLite, and vanilla JavaScript.
