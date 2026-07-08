/**
 * Extrae el array de sesiones de la respuesta cruda,
 * soportando múltiples formatos de envoltorio.
 */
function extractSessions(rawResponse) {
  if (!rawResponse) return [];

  if (Array.isArray(rawResponse)) {
    return rawResponse;
  }

  const wrappers = ['recordings', 'sessions', 'data', 'results', 'items'];
  for (const key of wrappers) {
    if (Array.isArray(rawResponse[key])) {
      return rawResponse[key];
    }
  }

  return [];
}

/**
 * Busca el primer campo presente en el objeto usando una lista de candidatos.
 */
function pickFirst(obj, candidates, defaultValue = null) {
  if (!obj || typeof obj !== 'object') return defaultValue;
  for (const key of candidates) {
    if (key in obj) {
      return obj[key];
    }
  }
  return defaultValue;
}

/**
 * Genera una etiqueta de fricción basada en el score numérico.
 */
function frictionLabelFromScore(score) {
  const n = Number(score);
  if (Number.isNaN(n)) return 'unknown';
  if (n === 0) return 'none';
  if (n < 20) return 'low';
  if (n < 40) return 'moderate';
  if (n < 60) return 'high';
  if (n < 80) return 'severe';
  return 'critical';
}

/**
 * Extrae URLs visitadas desde pageViews, con fallback a otros campos.
 */
function extractVisitedUrls(session) {
  const pageViews = session?.pageViews || session?.page_views || session?.pagesList || [];
  if (Array.isArray(pageViews) && pageViews.length > 0) {
    return pageViews
      .map(pv => pv?.uri || pv?.url || pv?.location || pv?.href)
      .filter(Boolean);
  }
  // Fallback: si existe entry o referrer con URL
  const fallback = [];
  const entry = session?.entry || session?.entryUrl || session?.landingPage;
  if (entry) fallback.push(entry);
  return fallback;
}

/**
 * Extrae eventos de fricción desde pageViews (tags + friction > 0).
 */
function extractFrictionEvents(session) {
  const pageViews = session?.pageViews || session?.page_views || [];
  if (!Array.isArray(pageViews)) return [];

  const events = [];
  for (const pv of pageViews) {
    const url = pv?.uri || pv?.url || 'unknown';
    // Eventos de fricción en Mouseflow: tags como click-error, rage-click, etc.
    const tags = pv?.tags || pv?.events || [];
    if (Array.isArray(tags)) {
      for (const tag of tags) {
        events.push({ type: tag, page: url, source: 'pageView' });
      }
    }
    // Si hay friction a nivel de página
    const pageFriction = Number(pv?.friction ?? pv?.frictionScore ?? 0);
    if (pageFriction > 0) {
      events.push({ type: 'page-friction', score: pageFriction, page: url, source: 'pageView' });
    }
  }
  return events;
}

/**
 * Parsea el array de variables de Mouseflow a objeto key-value.
 * Mouseflow las guarda como: ["utm_source=google", "utm_campaign=Busqueda", ...]
 */
function parseVariables(rawVariables) {
  const result = {};
  if (!Array.isArray(rawVariables)) return result;
  for (const v of rawVariables) {
    if (typeof v !== 'string') continue;
    const eq = v.indexOf('=');
    if (eq > 0) {
      result[v.substring(0, eq)] = v.substring(eq + 1);
    }
  }
  return result;
}

/**
 * Normaliza la respuesta cruda de Mouseflow a un array de sesiones limpias.
 *
 * @param {any} rawResponse – respuesta directa de la API de Mouseflow
 * @returns {Array<Object>} – sesiones normalizadas
 */
export function normalizeMouseflowSessions(rawResponse) {
  const sessions = extractSessions(rawResponse);

  return sessions.map(session => {
    const raw = session;

    // IDs
    const sessionId = pickFirst(raw, ['id', 'sessionId', 'recordingId', 'session_id', 'recording_id']);

    // URLs de reproducción
    const recordingUrl = pickFirst(raw, [
      'playbackUrl',
      'recordingUrl',
      'replayUrl',
      'recording_url',
      'replay_url',
      'url',
      'link'
    ]);

    // Friction
    const frictionScore = Number(raw?.friction ?? raw?.frictionScore ?? raw?.friction_score ?? 0);
    const frictionLabel = frictionLabelFromScore(frictionScore);

    // Dispositivo / SO / Navegador
    const device = pickFirst(raw, ['device', 'deviceType', 'device_type']);
    const osName = pickFirst(raw, ['os', 'operatingSystem', 'osName']);
    const osVersion = pickFirst(raw, ['osVersion', 'os_version']);
    const platform = osVersion ? `${osName} ${osVersion}` : osName;
    const browserName = pickFirst(raw, ['browser', 'browserName']);
    const browserVersion = pickFirst(raw, ['browserVersion', 'browser_version']);
    const browser = browserVersion ? `${browserName} ${browserVersion}` : browserName;

    // Páginas y URLs
    const pagesCount = raw?.pages ?? raw?.pageCount ?? raw?.page_count ?? raw?.pageViews?.length ?? 0;
    const visitedUrls = extractVisitedUrls(raw);

    // Entry page (primera URL de la sesión)
    const entryUrl = raw?.entry ?? null;
    let entryPage = null;
    if (entryUrl) {
      try {
        entryPage = new URL(entryUrl).pathname;
      } catch {
        entryPage = entryUrl;
      }
    }

    // Resolución de pantalla
    const screenRes = raw?.screenRes ?? raw?.screen_resolution ?? null;

    // Variables de campaña (utm_source, utm_campaign, etc.)
    const variables = parseVariables(raw?.variables);

    // Eventos y tags
    const frictionEvents = extractFrictionEvents(raw);
    const tags = Array.isArray(raw?.tags) ? raw.tags : [];

    // Engagement y duración real
    const engagementTime = raw?.engagementTime ?? raw?.engagement_time ?? 0;
    const lastActivity = raw?.lastActivity ?? raw?.last_activity ?? null;

    // Duración y fechas
    const duration = raw?.duration ?? raw?.durationMs ?? raw?.duration_ms ?? 0;
    const startedAt = pickFirst(raw, ['created', 'startedAt', 'startTime', 'start_time', 'timestamp']);
    const date = startedAt ? startedAt.split('T')[0] : null;

    // Ubicación y referrer
    const country = pickFirst(raw, ['country', 'countryCode', 'country_code']);
    const city = raw?.city ?? null;
    const region = raw?.region ?? null;
    const referrer = raw?.referrer ?? raw?.referrerUrl ?? raw?.referer ?? null;
    const referrerType = raw?.referrerType ?? raw?.referrer_type ?? 'unknown';

    // Medios (grabación disponible)
    const hasMedia = Boolean(recordingUrl);
    const mediaUrl = recordingUrl;

    return {
      sessionId,
      recordingUrl,
      date,
      startedAt,
      lastActivity,
      duration,
      engagementTime,
      frictionScore,
      frictionLabel,
      device,
      os: osName,
      osVersion,
      browser,
      browserVersion,
      screenRes,
      pagesCount,
      entryUrl,
      entryPage,
      visitedUrls,
      frictionEvents,
      tags,
      country,
      city,
      region,
      referrer,
      referrerType,
      variables,
      hasMedia,
      mediaUrl,
      raw
    };
  });
}
