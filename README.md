# ClassPulse AI Web Dashboard

A separate React and TypeScript dashboard for the existing JavaFX ClassPulse AI project. It does not modify or replace the desktop application.

## Development

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite.

## Demo and backend modes

The app starts in `DEMO MODE` and uses only sample data from `src/data/demoData.ts`. It will not claim a physical hardware connection without verified status.

To connect a REST backend:

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_API_MODE=live`.
3. Set `VITE_API_BASE_URL` to the hosted Java backend origin.
4. Implement the proposed `/api/*` endpoints in the Java backend.

The frontend is prepared for Web Serial API permission prompts only in supported desktop browsers.

## Direct ESP32 USB Serial & Live Inputs

In Chrome or Edge on desktop (including on the deployed HTTPS GitHub Pages site), click **Connect** (or **Auto-detect** for previously paired ports) and select your ESP32 USB serial port. The dashboard opens it at 115200 baud (configurable to 9600 or 57600), switches cleanly to `LIVE SESSION`, and parses newline-delimited JSON emitted by `esp32_classpulse.ino`:

```json
{"deviceId":"ESP32-S3-CLASSROOM-01","classroomId":1,"eventId":"...","eventType":"ENTRY","studentCount":12,"sensor1":false,"sensor2":false}
```

Supported `eventType` values are `ENTRY`, `EXIT`, and `HEARTBEAT` (plus `STATUS`). Occupancy is clamped to 0–60, duplicate `eventId` entries are ignored, IR sensor states (`TRIGGERED` / `AVAILABLE`) update live, and linear trend analytics + charts recalculate immediately from the live session data.

You can also send commands directly to the connected ESP32 over Serial TX (`ENTRY`, `EXIT`, `STATUS`, `RESET`, or custom lines/JSON), inspect the live RX/TX Serial Monitor, or give direct classroom inputs (`+1 Entry`, `-1 Exit`, `Count 0–60`, `Reset`) from the dashboard at any time.

When `VITE_API_MODE=live`, each accepted hardware message is also submitted to:

```text
POST /api/hardware/events
```

The live Java backend must validate the event, prevent duplicate `eventId` values, update MySQL, and return the accepted state. The web dashboard will not claim MySQL or hardware persistence without a successful backend response.

## Build

```powershell
npm run build
npm run preview
```

## GitHub Pages deployment

The Vite base path is `/ClassPulseAI-Web/`.

```powershell
git init
git add .
git commit -m "Build ClassPulse AI web dashboard"
git branch -M main
git remote add origin https://github.com/varsha-cse493/ClassPulseAI-Web.git
git push -u origin main
```

In the GitHub repository, open **Settings > Pages > Build and deployment** and select **GitHub Actions**. Pushing to `main` publishes the workflow.

Expected URL:

`https://varsha-cse493.github.io/ClassPulseAI-Web/`

GitHub Pages hosts the static frontend only. The Java/MySQL backend must be hosted separately and allow browser access from the GitHub Pages origin.

## Docker & GitHub Container Registry

Pushing to `main` also triggers `.github/workflows/docker.yml` to build and push the multi-stage Nginx Docker image to GitHub Container Registry (`ghcr.io/varsha-cse493/classpulseai-web:latest`).

```powershell
docker pull ghcr.io/varsha-cse493/classpulseai-web:latest
docker run -d -p 8080:80 --name classpulseai-web ghcr.io/varsha-cse493/classpulseai-web:latest
```

Or build locally with Docker Compose:

```powershell
docker compose up --build -d
```

Open `http://localhost:8080` in desktop Chrome or Edge (`localhost` supports Web Serial API for direct ESP32 connection).

## Deploy Docker on Render

`render.yaml` configures Render to build and serve `./Dockerfile` on Render's dynamic `$PORT` with an HTTPS URL (which supports Web Serial API for connecting your ESP32):

1. Open `https://render.com/deploy?repo=https://github.com/Varsha-CSE493/ClassPulseAI-Web` (or create a **New > Blueprint** / **Web Service (Docker)** in Render connected to `Varsha-CSE493/ClassPulseAI-Web`).
2. Click **Apply** / **Deploy** to get your live `https://classpulseai-web.onrender.com` URL.
