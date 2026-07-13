# Mouseflow Player Reference

## Recording URL Format

Direct recording URLs follow this pattern:

```
https://app.mouseflow.com/websites/{WEBSITE_ID}/recordings/{SESSION_ID}/play
```

Example:
```
https://app.mouseflow.com/websites/abc123/recordings/60c26359abcdef/play
```

## Player Structure

The Mouseflow player is a single-page application that loads inside `app.mouseflow.com`. Key elements:

### Main Player Container

```html
<div class="mf-player-container">
  <div class="mf-player-content">
    <iframe id="mf-player-iframe" src="...">
      <!-- The actual page replay renders here -->
    </iframe>
  </div>
  <div class="mf-player-controls">
    <!-- Timeline, play/pause, speed controls -->
  </div>
</div>
```

### Timeline Elements

The timeline shows markers for events. Common marker types:

| Marker | CSS Class / Attribute | Meaning |
|--------|----------------------|---------|
| Page load | `.mf-marker-page` | New page loaded in session |
| Click | `.mf-marker-click` | User clicked |
| Rage click | `.mf-marker-rage-click` or `[data-event="rage-click"]` | Multiple rapid clicks |
| Dead click | `.mf-marker-dead-click` or `[data-event="dead-click"]` | Click with no effect |
| Error | `.mf-marker-error` | JavaScript error |
| Input | `.mf-marker-input` | Form input changed |

### Navigation Controls

| Action | Element / Approach |
|--------|-------------------|
| Play/Pause | Button with `[title="Play"]` or `[title="Pause"]` |
| Timeline seek | Click on `.mf-timeline-progress` bar at specific offset |
| Next event | Button with `[title="Next event"]` |
| Previous event | Button with `[title="Previous event"]` |
| Speed control | Dropdown `[name="playbackSpeed"]` |

## Screenshot Strategy

### Option A: Capture the iframe content

The replay renders in an iframe. To screenshot the actual page being replayed:

```javascript
const iframe = page.frameLocator('#mf-player-iframe');
const screenshot = await iframe.locator('body').screenshot();
```

### Option B: Capture the full player

Screenshot the entire player including timeline (useful for showing context):

```javascript
const screenshot = await page.locator('.mf-player-container').screenshot();
```

### Option C: Full page

Capture the entire browser viewport:

```javascript
const screenshot = await page.screenshot({ fullPage: false });
```

## Friction Event Detection in Player

The timeline may show friction events. To find and navigate to them:

1. Look for timeline markers with `data-event="rage-click"` or similar
2. Get the `left` CSS position as a percentage of timeline width
3. Calculate the timestamp based on session duration
4. Use JavaScript to seek to that position

Example seek via JavaScript:

```javascript
await page.evaluate(() => {
  const timeline = document.querySelector('.mf-timeline');
  const clickEvent = document.querySelector('[data-event="rage-click"]');
  if (timeline && clickEvent) {
    const rect = timeline.getBoundingClientRect();
    const eventRect = clickEvent.getBoundingClientRect();
    const percent = (eventRect.left - rect.left) / rect.width;
    // Trigger seek
    timeline.dispatchEvent(new MouseEvent('click', {
      clientX: rect.left + rect.width * percent,
      clientY: rect.top + rect.height / 2
    }));
  }
});
```

## Known Limitations

- The iframe content is a recreation, not the actual live site
- Some dynamic content (videos, WebGL, canvas) may not replay correctly
- The player may show a "This recording has no media" message for sessions older than retention period
- Timeline markers are injected dynamically; wait for them after player loads
