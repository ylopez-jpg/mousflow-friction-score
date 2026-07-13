# Mouseflow Authentication Reference

## Web Login vs API Authentication

Mouseflow uses **two separate authentication systems**:

### 1. Web Login (for player access)

- **URL:** `https://app.mouseflow.com/login`
- **Credentials:** Email + Password (the account password)
- **Method:** Form-based login with CSRF token
- **Result:** Session cookie (`mf_session` or similar) that grants access to the player
- **Needed for:** Viewing recordings in the web player

### 2. API Authentication (for REST API)

- **URL:** `https://api.mouseflow.com/` or custom endpoint
- **Credentials:** Email + API Key
- **Method:** HTTP Basic Auth
- **Needed for:** Fetching session lists, metadata, statistics
- **Not valid for:** Web player access

## Login Flow for Automation

### Step 1: Navigate to Login Page

```javascript
await page.goto('https://app.mouseflow.com/login');
```

### Step 2: Fill Credentials

The login form typically has:
- Email input: `[name="email"]` or `#email`
- Password input: `[name="password"]` or `#password`
- Submit button: `[type="submit"]`

```javascript
await page.fill('input[name="email"]', process.env.MOUSEFLOW_EMAIL);
await page.fill('input[name="password"]', process.env.MOUSEFLOW_PASSWORD);
await page.click('button[type="submit"]');
```

### Step 3: Wait for Dashboard

After successful login, the URL changes to `/websites` or similar.

```javascript
await page.waitForURL(/\/websites/);
```

### Step 4: Navigate to Recording

With the authenticated session, open the recording URL directly:

```javascript
await page.goto(`https://app.mouseflow.com/websites/${WEBSITE_ID}/recordings/${SESSION_ID}/play`);
```

## Keeping the Session Alive

The session cookie typically lasts for the browser session. In Playwright:
- Use a persistent context (`browser.newContext({ storageState })`) to save login state
- Or login once and reuse the same page for all recordings

### Save Login State for Reuse

```javascript
// First run: login and save state
const context = await browser.newContext();
const page = await context.newPage();
await login(page);
await context.storageState({ path: 'mf-auth.json' });

// Subsequent runs: reuse state
const context = await browser.newContext({ storageState: 'mf-auth.json' });
```

## Two-Factor Authentication (2FA)

If the account has 2FA enabled:
- The script will need to handle the 2FA prompt
- Run in headed mode (`headless: false`) for the first login
- Complete 2FA manually, then save the storage state
- Subsequent runs can use the saved state without 2FA

## Troubleshooting Login Issues

| Symptom | Cause | Fix |
|---------|-------|-----|
| "Invalid credentials" | Using API key instead of password | Use the account password |
| "Session expired" | Cookie expired | Re-login and save new state |
| CAPTCHA shown | Unusual login pattern | Use headed mode, solve manually |
| Redirect loop | Authentication issue | Clear cookies, retry |
| "Access denied" | Wrong website permissions | Verify WEBSITE_ID and account permissions |
