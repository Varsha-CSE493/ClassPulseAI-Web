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

## Direct ESP32 USB Serial

In Chrome or Edge on desktop, click **Connect** and select the ESP32-S3 serial port. The dashboard opens it at 115200 baud and parses the same newline-delimited JSON emitted by `esp32_classpulse.ino`:

```json
{"deviceId":"ESP32-S3-CLASSROOM-01","classroomId":1,"eventId":"...","eventType":"ENTRY","studentCount":12,"sensor1":false,"sensor2":false}
```

Supported `eventType` values are `ENTRY`, `EXIT`, and `HEARTBEAT`. Occupancy is clamped to 0–60, messages for classrooms other than Classroom 01 are rejected, and direct serial input updates the dashboard immediately.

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
