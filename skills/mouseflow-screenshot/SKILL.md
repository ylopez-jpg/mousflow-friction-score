---
name: mouseflow-screenshot
description: This skill should be used when the user asks to "capture screenshots of Mouseflow recordings", "take screenshots of Mouseflow sessions", "screenshot Mouseflow replays", "captura de pantalla de grabaciones de Mouseflow", or "hacer screenshot de la grabación de Mouseflow". Also triggers when generating visual evidence from Mouseflow recordings, creating collages with session replay screenshots, or working with Mouseflow playback URLs.
version: 0.1.0
---

# Mouseflow Screenshot Capture Skill

Automate the capture of screenshots from Mouseflow session recordings by logging into the Mouseflow web interface, opening each recording URL, and extracting visual frames at key moments.

## When to Use This Skill

Use this skill when:
- Generating visual evidence of user friction from Mouseflow recordings
- Creating collages or reports that include actual screenshots from session replays
- The user needs screenshots of the Mouseflow player showing specific moments of user sessions
- Building automated pipelines that include visual capture from Mouseflow replays

## How It Works

The workflow follows these steps:

1. **Authenticate** with Mouseflow via web login (Playwright/Puppeteer)
2. **Read session data** from `last_sessions.json` (already filtered by friction score)
3. **Open each recording URL** in the Mouseflow player
4. **Navigate the replay** to moments with friction events
5. **Capture screenshots** at those moments
6. **Save** as PNG files with descriptive names

## Prerequisites

- Node.js 18+
- Playwright installed (`npm install playwright`)
- Environment variables configured in `.env`:
  - `MOUSEFLOW_EMAIL` — Mouseflow account email
  - `MOUSEFLOW_PASSWORD` — Mouseflow account password (not API key)
  - `MOUSEFLOW_WEBSITE_ID` — Website ID in Mouseflow

> **Note:** The web login requires the account **password**, not the API key. The API key is used only for REST API calls.

## Quick Start

Run the capture script:

```bash
node scripts/capture-mouseflow-screenshots.js
```

This reads `last_sessions.json`, opens each recording in the Mouseflow player, and saves screenshots to `capturas/`.

## Step-by-Step Manual Process

If automation fails or for a single recording, follow this manual process:

### 1. Log In to Mouseflow

Open `https://app.mouseflow.com` in a browser.
Enter credentials (email + password).

### 2. Navigate to Recordings

Go to the website dashboard: `https://app.mouseflow.com/websites/{WEBSITE_ID}/recordings`
Or use the direct recording URL from the session data.

### 3. Open a Specific Recording

Use the `recordingUrl` field from the normalized session data. Example:
```
https://app.mouseflow.com/websites/abc123/recordings/60c26359.../play
```

### 4. Navigate to Friction Moments

In the Mouseflow player:
- Use the timeline to jump to moments marked with friction indicators
- Look for red/yellow markers on the timeline (rage clicks, dead clicks, errors)
- Pause at those moments

### 5. Capture Screenshot

Use browser DevTools (F12) or system screenshot tool:
- Press `Ctrl+Shift+P` → type "screenshot" → select "Capture full size screenshot"
- Or use OS screenshot: `Win+Shift+S` (Windows) / `Cmd+Shift+4` (Mac)

### 6. Save with Descriptive Name

Format: `{sessionId}_{timestamp}_{event_type}.png`

## Script Usage

### capture-mouseflow-screenshots.js

This script automates the manual process above.

**Behavior:**
- Launches a headless (or headed) Chromium browser via Playwright
- Navigates to Mouseflow login page
- Fills in email and password
- Clicks login and waits for dashboard
- For each session in `last_sessions.json`:
  - Opens the `recordingUrl`
  - Waits for the player to load
  - Seeks to friction moments (if timeline markers are detectable)
  - Captures a screenshot
  - Saves to `capturas/` with naming convention: `{sessionId}_mf.png`

**Configuration (via env vars or flags):**
- `MOUSEFLOW_EMAIL` / `MOUSEFLOW_PASSWORD` — login credentials
- `HEADLESS` — set to `false` to see the browser (useful for debugging)
- `OUTPUT_DIR` — defaults to `capturas/`

**Running with visible browser (debug mode):**
```bash
$env:HEADLESS="false"
node scripts/capture-mouseflow-screenshots.js
```

## Output Structure

```
capturas/
├── {sessionId}_mf.png        # Screenshot from Mouseflow player
└── mf_metadata.json          # Metadata about captured screenshots
```

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Login fails with "Invalid credentials" | Verify using the web password, not the API key |
| Player shows "Loading..." indefinitely | The recording may have expired; check `hasMedia` flag |
| Timeline markers not detected | Mouseflow changes DOM; update selectors in script |
| Screenshots are blank | Increase wait time after page load; check if iframe is used |
| CAPTCHA appears | Run in headed mode and manually solve once |

## Additional Resources

### Reference Files

- **`references/mouseflow-player.md`** — DOM structure of the Mouseflow player, useful selectors, and timeline navigation
- **`references/mouseflow-auth.md`** — Authentication flows, session cookies, and keeping the login alive

### Scripts

- **`scripts/capture-mouseflow-screenshots.js`** — Main automation script (Playwright)
