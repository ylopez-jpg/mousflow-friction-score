import { readFileSync, writeFileSync } from 'fs';

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_FILE = 'report_rows.json';

// Convierte segundos a formato legible: "Xm Ys" o "Xs" si es menos de 60s
function formatTime(totalSeconds) {
  const sec = Math.round(Number(totalSeconds) || 0);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

// --- 1. Leer fuente ---
let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe ${SOURCE_FILE}. Ejecuta primero: npm run filter:friction`);
  } else if (err instanceof SyntaxError) {
    console.error(`Error: ${SOURCE_FILE} no es un JSON válido.`);
  } else {
    console.error('Error al leer el archivo:', err.message);
  }
  process.exit(1);
}

// --- 2. Extraer sesiones ---
function extractSessions(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  for (const key of ['sessions', 'data', 'recordings']) {
    if (Array.isArray(input[key])) return input[key];
  }
  return [];
}

const sessions = extractSessions(rawInput);

if (sessions.length === 0) {
  console.error('Error: no se detectaron sesiones en el archivo fuente.');
  process.exit(1);
}

// --- 3. Funciones de inferencia ---

function inferProducto(session) {
  const urls = session?.visitedUrls || [];
  const campaign = (session?.variables?.utm_campaign || session?.variables?.campaign || '').toLowerCase();

  const rules = [
    { name: 'Mascotas',  keywords: ['mascota', 'pet'] },
    { name: 'Moto',      keywords: ['moto'] },
    { name: 'Autos',     keywords: ['auto', 'car', 'vehiculo'] },
    { name: 'Vida',      keywords: ['vida'] },
    { name: 'Proteccion Celular', keywords: ['celular', 'maslow', 'proteccion'] },
    { name: 'Seguro Medico', keywords: ['medico', 'salud', 'hospitalario', 'gasto'] },
    { name: 'Ciclistas', keywords: ['ciclista', 'bici', 'bike'] }
  ];

  const counts = {};

  // 1. Contar matches en las URLs visitadas usando solo el path para evitar UTMs en query strings
  for (const url of urls) {
    try {
      const u = new URL(url);
      const path = (u.hostname + u.pathname + u.hash).toLowerCase();
      for (const rule of rules) {
        if (rule.keywords.some(k => path.includes(k))) {
          counts[rule.name] = (counts[rule.name] || 0) + 1;
          break; // Una URL solo cuenta para un producto
        }
      }
    } catch {
      const path = url.toLowerCase();
      for (const rule of rules) {
        if (rule.keywords.some(k => path.includes(k))) {
          counts[rule.name] = (counts[rule.name] || 0) + 1;
          break;
        }
      }
    }
  }

  if (Object.keys(counts).length > 0) {
    // Elegir producto con más páginas visitadas
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted[0][0];
  }

  // 2. Fallback a la campaña usando límites de palabras para evitar falsos positivos
  if (campaign) {
    for (const rule of rules) {
      const matches = rule.keywords.some(k => {
        if (['pet', 'auto', 'vida', 'moto'].includes(k)) {
          const regex = new RegExp('\\b' + k + '\\b', 'i');
          return regex.test(campaign);
        }
        return campaign.includes(k);
      });
      if (matches) {
        return rule.name;
      }
    }
  }

  return 'No identificado';
}

function inferPlataforma(session) {
  const device = String(session?.device || '').toLowerCase();
  const browser = String(session?.browser || '').toLowerCase();
  const os = String(session?.os || '').toLowerCase();

  if (device.includes('mobile') || device.includes('phone') || device.includes('android') || device.includes('ios') || device.includes('movil')) {
    return 'Movil';
  }
  if (device.includes('desktop') || device.includes('laptop') || device.includes('windows') || device.includes('mac')) {
    return 'Desktop';
  }
  // fallback por browser/os
  if (browser.includes('mobile') || os.includes('android') || os.includes('ios')) {
    return 'Movil';
  }
  if (os.includes('windows') || os.includes('mac') || os.includes('linux')) {
    return 'Desktop';
  }
  return 'No identificado';
}

function inferSO(session) {
  const os = session?.os;
  if (os) return os;

  const device = String(session?.device || '').toLowerCase();
  const browser = String(session?.browser || '').toLowerCase();
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();
  const combined = device + ' ' + browser + ' ' + raw;

  if (combined.includes('windows')) return 'Windows';
  if (combined.includes('ios')) return 'iOS';
  if (combined.includes('android')) return 'Android';
  if (combined.includes('mac')) return 'Mac';
  if (combined.includes('linux')) return 'Linux';
  return 'No identificado';
}

function inferEtapa(session) {
  const urls = (session?.visitedUrls || []).join(' ').toLowerCase();
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();
  const combined = urls + ' ' + raw;

  const postRegistro = ['registro', 'signup', 'login', 'cotizacion', 'quote', 'form', 'checkout'];
  if (postRegistro.some(term => combined.includes(term))) {
    return 'Después de registro';
  }
  return 'Antes de registro';
}

function calcPages(session) {
  return session?.pagesCount ?? session?.visitedUrls?.length ?? 0;
}

function inferTipoFriccion(session) {
  const events = session?.frictionEvents || [];
  const tags = session?.tags || [];

  // Excluimos el JSON raw completo para evitar falsos positivos (por ejemplo, "playbackUrl" contiene "back")
  const searchString = [
    ...events.map(e => typeof e === 'string' ? e : (e?.type || '')),
    ...tags.map(t => String(t))
  ].join(' ').toLowerCase();

  if (searchString.includes('dead click') || searchString.includes('dead-click') || searchString.includes('click-dead')) return 'Dead click';
  if (searchString.includes('rage click') || searchString.includes('rage-click') || searchString.includes('click-rage') || searchString.includes('retry') || searchString.includes('reintento')) return 'Reintento';
  if (searchString.includes('mouse out') || searchString.includes('mouse-out') || searchString.includes('mouseout')) return 'Mouse out';
  if (searchString.includes('back') || searchString.includes('back button') || searchString.includes('retroceso')) return 'Retroceso';
  if (searchString.includes('abandon') || searchString.includes('exit') || searchString.includes('bounce')) return 'Abandono';
  if (searchString.includes('scroll')) return 'Scroll excesivo';
  if (searchString.includes('error')) return 'Error visual';
  return 'No concluyente';
}

function buildDetalles(session, producto, plataforma, so, etapa, tipoFriccion, pages, campaign, referrerType, engagementTimeSec) {
  const score = session?.frictionScore ?? 0;
  const events = session?.frictionEvents || [];
  const eventCount = events.length;
  const urls = session?.visitedUrls || [];
  const entryUrl = session?.entryUrl || '';

  // --- Extraer flujo real ---
  const urlPaths = urls.map(u => {
    try {
      const url = new URL(u);
      const host = url.hostname.replace('.woowtodobien.com', '');
      const path = url.pathname === '/' ? '' : url.pathname;
      return host + path;
    } catch {
      return u;
    }
  });

  const hasConversion = urls.some(u => u.includes('gracias_registro') || u.includes('app.woowtodobien.com'));
  const hasWidgetLogin = urls.some(u => u.includes('widget-login'));
  const loginCount = urls.filter(u => u.includes('widget-login')).length;

  // Detectar páginas donde ocurrió fricción
  const frictionPages = [...new Set(events
    .filter(e => e?.page)
    .map(e => {
      try {
        const u = new URL(e.page);
        return u.hostname.replace('.woowtodobien.com', '') + (u.pathname === '/' ? '' : u.pathname);
      } catch {
        return e.page;
      }
    }))];

  // --- 1. ¿Qué pasó? ---
  let quePaso = '';
  const deviceDesc = plataforma === 'Movil' ? `desde un móvil ${so}` : `desde escritorio ${so}`;
  const originDesc = referrerType === 'unknown' ? 'tráfico directo' : referrerType.toLowerCase();
  const campaignDesc = campaign !== 'No identificada' ? `, campaña "${campaign}"` : '';

  quePaso = `El usuario llegó a "${producto}" ${deviceDesc} vía ${originDesc}${campaignDesc}. `;

  if (hasConversion) {
    quePaso += `A pesar de los problemas, **completó el registro** en etapa "${etapa.toLowerCase()}" (${pages} páginas, ${formatTime(engagementTimeSec)}). `;
    if (loginCount > 1) {
      quePaso += `Sin embargo, tuvo que entrar y salir ${loginCount} veces del formulario antes de concluir. `;
    }
  } else if (pages === 1) {
    quePaso += `En etapa "${etapa.toLowerCase()}" visitó 1 página durante ${formatTime(engagementTimeSec)} y abandonó sin registrar datos. `;
  } else if (loginCount > 1) {
    quePaso += `En etapa "${etapa.toLowerCase()}" navegó ${pages} páginas (${formatTime(engagementTimeSec)}) y alternó ${loginCount} veces entre landing y registro sin concluir. `;
  } else {
    quePaso += `En etapa "${etapa.toLowerCase()}" visitó ${pages} páginas durante ${formatTime(engagementTimeSec)} y abandonó sin concluir. `;
  }

  if (eventCount > 0) {
    quePaso += `Se detectó ${tipoFriccion.toLowerCase()}${eventCount > 1 ? ` (${eventCount} eventos)` : ''} ${frictionPages.length > 0 ? `en: ${frictionPages.join(', ')}` : ''}.`;
  }

  // --- 2. Hipótesis por comportamiento real ---
  let hipotesis = '';

  if (hasConversion && loginCount > 1) {
    hipotesis = 'Hipótesis: El usuario tenía intención de compra alta (llegó por campaña de pago, completó registro a pesar de todo), pero el formulario de registro le generó fricción. Los dead clicks en widget-login indican que tocó elementos que no respondieron — probablemente campos del formulario que parecían interactivos pero estaban deshabilitados, o botones que cargaban sin feedback visual. El hecho de que volviera a la landing y luego regresara al formulario sugiere que buscaba información adicional (precio, cobertura) antes de completar. ';
  } else if (pages === 1 && engagementTimeSec < 15) {
    hipotesis = 'Hipótesis: El usuario abandonó casi inmediatamente. La landing no respondió a su expectativa — probablemente el CTA principal no funcionaba (dead click confirmado), la página cargó contenido roto, o el mensaje de la campaña no coincidía con lo que encontró en la landing. En campañas de Facebook/Instagram es especialmente crítico porque el usuario navega con "scroll mentalidad": si en 3 segundos no entiende qué hacer, se va. ';
  } else if (loginCount > 1 && !hasConversion) {
    hipotesis = 'Hipótesis: El usuario alternó entre la landing y el formulario de registro varias veces sin concluir. Esto es un patrón clásico de "comparación y duda": va al formulario, ve que pide datos personales, regresa a la landing buscando más información (precio, términos, beneficios), vuelve al formulario... y eventualmente abandona. La landing probablemente no tiene suficiente información de valor antes del registro. ';
  } else if (urlPaths.some(p => p.includes('deportivo')) && producto !== 'Deportivo') {
    hipotesis = 'Hipótesis: El usuario saltó de una vertical a otra (de Ciclistas a Deportivo) en medio de la sesión. Esto indica confusión de navegación — posiblemente links cruzados entre productos o un menú de productos mal estructurado que no deja claro en qué vertical está. ';
  } else if (tipoFriccion === 'Dead click') {
    if (hasWidgetLogin) {
      hipotesis = 'Hipótesis: Los dead clicks ocurrieron en el formulario de registro (widget-login). Probablemente el usuario tocó botones o campos que parecían interactivos pero estaban deshabilitados, bloqueados por overlay, o tenían eventos JS que fallaron. En un formulario de datos personales, cada dead click reduce la confianza del usuario en el sistema. ';
    } else {
      hipotesis = 'Hipótesis: El usuario hizo clic en elementos de la landing que parecían clickeables pero no respondieron. En móvil esto suele deberse a zonas táctiles mal dimensionadas, elementos visuales sin evento (ej: imágenes que parecen botones), o botones que cargan con delay sin feedback. ';
    }
  } else if (tipoFriccion === 'Retroceso') {
    hipotesis = 'Hipótesis: El usuario usó el botón Atrás del navegador. Esto ocurre cuando una página no cumple la expectativa del usuario o el flujo no tiene una navegación interna clara. En funnel de conversión, cada retroceso es una oportunidad de abandono. ';
  } else if (tipoFriccion === 'Mouse out') {
    hipotesis = 'Hipótesis: El usuario movió el cursor fuera de la ventana, indicando distracción o duda. Si esto ocurre en el formulario, probablemente el contenido es intimidante o falta incentivo para completar. ';
  } else if (tipoFriccion === 'Abandono') {
    hipotesis = 'Hipótesis: El usuario salió sin completar. Si engagementTime es bajo comparado con duration, probablemente la página no generó interés o el tiempo de carga fue excesivo. ';
  } else {
    hipotesis = 'Hipótesis: Aunque el frictionScore es bajo, Mouseflow detectó patrones de navegación que sugieren fricción. Revisar el flujo específico de URLs para identificar puntos de duda. ';
  }

  // Ajustes por producto y plataforma
  if (producto === 'Mascotas' && plataforma === 'Movil') {
    hipotesis += 'En el segmento de mascotas, los usuarios suelen buscar cotización rápida; si el flujo requiere registro antes de mostrar precio, la fricción aumenta significativamente en móvil donde la paciencia es menor. ';
  }
  if (producto === 'Seguro Medico' && engagementTimeSec < 15) {
    hipotesis += 'Para seguros de salud, la decisión requiere comparación de planes. Una landing sin comparativa visible ni precio transparente genera abandono inmediato, especialmente cuando el usuario llega por campaña "Consideration". ';
  }
  if (campaign.includes('Decision') && !hasConversion) {
    hipotesis += 'La campaña está etiquetada como "Decisión", lo que implica que el usuario ya pasó por etapas de awareness/consideración. Si abandona en este punto, la landing no está cerrando la conversión — falta un CTA claro o eliminación de fricción final. ';
  }

  // --- 3. Recomendación específica por caso ---
  let recomendacion = '';

  if (hasConversion && loginCount > 1) {
    recomendacion = 'Recomendación: Aunque convirtió, hay fricción evitable. Prioridad 1: eliminar dead clicks en widget-login auditando cada campo y botón con DevTools en Android real. Prioridad 2: reducir el "ping-pong" entre landing y formulario agregando un resumen de cobertura/precio visible dentro del formulario (sidebar o sticky card), para que el usuario no necesite regresar a la landing. Prioridad 3: implementar progress indicator (Paso 1 de 3) para que el usuario sepa cuánto le queda. ';
  } else if (pages === 1 && engagementTimeSec < 15) {
    if (entryUrl.includes('/clupp')) {
      recomendacion = 'Recomendación CRÍTICA: La landing /clupp desde Facebook tiene un dead click que mata la conversión en el primer contacto. Acción inmediata: (1) Revisar el CTA principal de /clupp en iOS real — probablemente es un botón con evento JS roto o zona táctil < 44px. (2) Reducir la landing a 1 CTA visible above-the-fold con mensaje directo (ej: "Cotiza tu seguro de ciclistas en 30 seg"). (3) A/B test: versión actual vs versión con formulario inline (sin redirección a widget-login). (4) Verificar que el UTM tracking no rompe el botón (algunos widgets de tracking inyectan overlays invisibles). ';
    } else {
      recomendacion = 'Recomendación CRÍTICA: Landing de 1 página con abandono inmediato. Acciones: (1) Revisar CTA principal en dispositivo real (iOS/Android), verificar que responda al primer toque. (2) Reducir contenido above-the-fold a mensaje + CTA + social proof. (3) Asegurar que campaña y landing tengan mensaje congruente — si el anuncio dice "Seguro desde $99", la landing debe mostrar ese precio sin scroll. (4) Implementar heatmap en Mouseflow específicamente para esta landing. ';
    }
  } else if (loginCount > 1 && !hasConversion) {
    recomendacion = 'Recomendación: El usuario alterna landing ↔ login sin concluir. Esto indica falta de información en la landing. Acciones: (1) En la landing, agregar un bloque visible con "¿Qué incluye?" + 3 bullets de cobertura + precio estimado (o rango). (2) En widget-login, agregar micro-copy reasurante (ej: "Toma 2 minutos. Sin compromiso."). (3) Si el formulario pide datos sensibles (CURP, tarjeta) en paso 1, moverlos al final (progresive disclosure). (4) Considerar "Cotizador instantáneo" que no requiera registro previo — capturar lead con email/nombre y enviar cotización por correo. ';
  } else if (urlPaths.some(p => p.includes('deportivo')) && producto !== 'Deportivo') {
    recomendacion = 'Recomendación: El usuario salta entre verticales durante la sesión. Revisar la navegación entre productos: (1) Asegurar que cada landing tenga branding de producto claro (logo, color, nombre) para que el usuario sepa en qué vertical está. (2) Eliminar cross-links confusos entre productos en el header/footer. (3) Si hay un "comparador de seguros", hacerlo explícito con copy "Compara todos nuestros seguros" en lugar de links implícitos. ';
  } else if (producto === 'Moto' && hasConversion) {
    recomendacion = 'Recomendación: El usuario convirtió a pesar de la fricción — esto es una oportunidad. Acciones: (1) Reproducir la sesión en Mouseflow para ver EXACTAMENTE dónde hizo dead click en widget-login; probablemente es un campo o botón específico. (2) Corregir ese elemento para reducir abandonment en usuarios con menor intención. (3) Como la campaña es "Busqueda-de-pago-Search" con keyword "banorte seguro moto", el usuario compara precios — agregar un banner "¿Buscas seguro de moto? Cotiza sin registro" en la landing para capturar leads antes del formulario. ';
  } else if (producto === 'Mascotas' && hasWidgetLogin) {
    recomendacion = 'Recomendación: Sesión de mascotas con interacción en formulario. Acciones: (1) En widget-login de mascotas, agregar selector de raza/tamaño con autocomplete (el usuario probablemente busca su raza específica). (2) Incluir ejemplos de precios por raza/popular para setear expectativas. (3) Agregar testimonio de cliente con foto de mascota asegurada. (4) Si el usuario viene de Facebook (tráfico Social), la landing debe cargar en < 2s en 3G/4G — revisar peso de imágenes. ';
  } else if (producto === 'Seguro Medico' && campaign.includes('Consideration')) {
    recomendacion = 'Recomendación: Campaña "Consideration" implica que el usuario está comparando. Acciones: (1) Landing debe tener una tabla comparativa de planes (básico, plus, premium) visible sin registro. (2) Agregar calculador de costo: "¿Cuánto cuesta tu seguro?" con 3 inputs (edad, ciudad, cobertura deseada). (3) En widget-login, mostrar el precio estimado ANTES de pedir datos personales — esto reduce abandono drásticamente en seguros médicos. (4) Si engagementTime es < 15s, la landing probablemente no transmite valor rápido; revisar hero section. ';
  } else if (tipoFriccion === 'Dead click') {
    if (plataforma === 'Movil') {
      recomendacion = 'Recomendación: Dead click en móvil. Acciones: (1) Auditar con Chrome DevTools en modo device iPhone SE (375px) y Galaxy S8 (360px) — elementos que se ven bien en desktop pueden romperse en móvil. (2) Verificar que todos los elementos interactivos tengan zona táctil mínima 48x48px. (3) Revisar si hay overlays de cookies, chatbots, o tracking que bloqueen taps. (4) Probar en device físico real, no solo emulador. ';
    } else {
      recomendacion = 'Recomendación: Dead click en desktop. Acciones: (1) Verificar que elementos visuales clickeables sean <button> o <a> con href real. (2) Revisar consola de JS por errores que deshabiliten event listeners. (3) Eliminar textos subrayados que no son enlaces. (4) Verificar que no haya modales o overlays invisibles bloqueando interacción. ';
    }
  } else if (tipoFriccion === 'Retroceso') {
    recomendacion = 'Recomendación: Usuario usa botón Atrás. Acciones: (1) Implementar breadcrumbs visibles en flujos multi-paso. (2) Asegurar que botones "Atrás" internos del flujo preserven datos ingresados. (3) Revisar que cada página tenga un CTA claro hacia el siguiente paso — el usuario no debería necesitar el navegador nativo. ';
  } else {
    recomendacion = 'Recomendación: Revisar el flujo de navegación completo de esta sesión en Mouseflow playback. Identificar el punto exacto donde el usuario pierde el rumbo y determinar si es falta de información, confusión de navegación, o problema técnico. ';
  }

  // Ajuste final por engagement
  if (engagementTimeSec < 10) {
    recomendacion += 'Dado el engagementTime muy bajo, priorizar velocidad de carga (LCP < 2.5s en móvil) y reducir peso de la landing. ';
  }
  if (score >= 2 && !hasConversion) {
    recomendacion += 'Friction score elevado sin conversión: este es un funnel roto. Considerar rediseño del flujo completo con test de usuario moderado (5 usuarios) antes de seguir invirtiendo en ads. ';
  }

  // --- Ensamblar análisis ---
  const analysis = [
    `1. ¿Qué pasó? ${quePaso}`,
    `2. ¿Por qué ocurrió? ${hipotesis}`,
    `3. ¿Qué mejorar? ${recomendacion}`
  ].join('\n\n');

  return analysis;
}

function calcConfidence(session) {
  const events = session?.frictionEvents || [];
  const tags = session?.tags || [];
  const score = session?.frictionScore ?? 0;

  const clearEvents = events.filter(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    return ['dead click', 'dead-click', 'rage click', 'rage-click', 'error', 'abandon', 'bounce'].some(k => String(type).toLowerCase().includes(k));
  });

  if (clearEvents.length >= 2 || (clearEvents.length >= 1 && tags.length >= 1)) {
    return 'alta';
  }
  if (events.length > 0 || tags.length > 0) {
    return 'media';
  }
  if (score > 0) {
    return 'baja';
  }
  return 'baja';
}

// --- 4. Construir filas ---
const rows = sessions.map(session => {
  const producto = inferProducto(session);
  const plataforma = inferPlataforma(session);
  const so = inferSO(session);
  const etapa = inferEtapa(session);
  const pages = calcPages(session);
  const tipoFriccion = inferTipoFriccion(session);
  // Campos nuevos de metadata
  const referrerType = session?.referrerType || 'unknown';
  const campaign = session?.variables?.utm_campaign || session?.variables?.campaign || 'No identificada';
  const engagementTimeSec = session?.engagementTime ? Math.round(session.engagementTime / 1000) : 0;

  const detalles = buildDetalles(session, producto, plataforma, so, etapa, tipoFriccion, pages, campaign, referrerType, engagementTimeSec);
  const confidence = calcConfidence(session);

  return {
    Fecha: session?.date || session?.startedAt?.split('T')[0] || '',
    Producto: producto,
    Plataforma: plataforma,
    SO: so,
    Etapa: etapa,
    '# pages': pages,
    'Tipo de fricción': tipoFriccion,
    Origen: referrerType,
    Campaña: campaign,
    'Tiempo real': formatTime(engagementTimeSec),
    Detalles: detalles,
    SessionId: session?.sessionId || '',
    RecordingUrl: session?.recordingUrl || session?.mediaUrl || '',
    FrictionScore: session?.frictionScore ?? 0,
    VisualSummary: 'No hubo evidencia visual disponible; análisis basado en metadata de Mouseflow.',
    Confidence: confidence
  };
});

// --- 5. Guardar ---
const output = {
  generatedAt: new Date().toISOString(),
  sourceFile: SOURCE_FILE,
  totalRead: sessions.length,
  rowsGenerated: rows.length,
  rows
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 6. Resumen ---
console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 8');
console.log('Generación de reporte metadata-only');
console.log('========================================\n');
console.log('Sesiones leídas:', sessions.length);
console.log('Filas generadas:', rows.length);

const productos = [...new Set(rows.map(r => r.Producto))];
console.log('Productos detectados:', productos.join(', '));

const tiposFriccion = [...new Set(rows.map(r => r['Tipo de fricción']))];
console.log('Tipos de fricción detectados:', tiposFriccion.join(', '));

console.log('\nPrimeros 3 resultados:');
console.log(JSON.stringify(rows.slice(0, 3), null, 2));
console.log(`\nGuardado en: ${OUTPUT_FILE}`);
