# Mouseflow Player Reference

The Mouseflow replayer is a Single Page Application (SPA) that renders session data using a custom canvas/DOM overlay.

## Key Selectors

- **Player Container:** `.mf-player-container`, `.mf-player`
- **Play/Pause Button:** `button[class*="play"]`, `.mf-play`
- **Timeline/Seek Bar:** `.mf-timeline`, `.mf-progress-bar`, `.timeline-container`
- **Friction Markers:** `.mf-marker-friction`, `.mf-marker-dead-click`, `.mf-marker-rage-click`

## Seeking Mechanism

The player exposes an internal API for seeking if accessed correctly through the `window` object:

```javascript
// Example seeking to 5000ms
if (window.__mfReplayer) {
  window.__mfReplayer.seek(5000);
}
```

If the API is not available, the fallback is to simulate a mouse click on the timeline bar based on the percentage of total duration.

## Authentication

Mouseflow uses a session cookie `mf_session` and other local storage keys. The `storageState` feature of Playwright is used to persist these after a successful manual or automated login.
