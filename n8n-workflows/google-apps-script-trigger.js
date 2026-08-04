/**
 * ============================================================
 * Google Apps Script — Trigger automático para n8n
 * ============================================================
 * 
 * INSTRUCCIONES DE INSTALACIÓN:
 * 
 * 1. Abre tu Google Sheet:
 *    https://docs.google.com/spreadsheets/d/1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A/edit
 * 
 * 2. Ve a Extensiones → Apps Script
 * 
 * 3. Borra todo el contenido que haya y pega SOLO el código que
 *    está entre las líneas === INICIO === y === FIN ===
 * 
 * 4. Guarda (Ctrl+S)
 * 
 * 5. En Apps Script, ve a "Activadores" (ícono de reloj ⏰ en
 *    la barra lateral izquierda)
 * 
 * 6. Click en "+ Añadir activador" y configura:
 *    - Función: onEditTrigger
 *    - Evento: Al editar (onEdit)
 *    - Tipo: Desde hoja de cálculo
 * 
 * 7. Autoriza los permisos cuando te los pida
 * 
 * 8. ¡Listo! Cada vez que alguien escriba en la columna
 *    "Comentarios" (N), se disparará el workflow en n8n
 *    automáticamente.
 * 
 * ============================================================
 */

// === INICIO — Copiar desde aquí ===

/**
 * URL del webhook de n8n. 
 * Este endpoint dispara el workflow de re-análisis.
 */
var N8N_WEBHOOK_URL = 'https://kernel-ai-n8n.poweredbywoow.com/webhook/mouseflow-comment';

/**
 * Nombre de la pestaña a monitorear.
 */
var SHEET_NAME = 'Tabla gral';

/**
 * Columna de "Comentarios" (N = columna 14, 1-indexed).
 */
var COMENTARIOS_COL = 14;

/**
 * Columna de "Estado" (P = columna 16, 1-indexed).
 */
var ESTADO_COL = 16;

/**
 * Función principal que se dispara con cada edición.
 * Solo actúa cuando se edita la columna "Comentarios" en "Tabla gral".
 */
function onEditTrigger(e) {
  try {
    // Verificar que el evento tiene datos
    if (!e || !e.range) return;

    var sheet = e.range.getSheet();
    var sheetName = sheet.getName();

    // Solo monitorear "Tabla gral"
    if (sheetName !== SHEET_NAME) return;

    var editedCol = e.range.getColumn();
    var editedRow = e.range.getRow();

    // Solo actuar si se editó la columna "Comentarios" (N = 14)
    if (editedCol !== COMENTARIOS_COL) return;

    // Ignorar ediciones en el header (fila 1)
    if (editedRow <= 1) return;

    // Obtener el valor del comentario
    var comentario = e.range.getValue();
    if (!comentario || String(comentario).trim() === '') return;

    // Verificar que no esté ya marcado como "✅ Revisado"
    var estadoCell = sheet.getRange(editedRow, ESTADO_COL);
    var estado = estadoCell.getValue();
    if (estado && String(estado).indexOf('Revisado') >= 0) {
      Logger.log('Fila ' + editedRow + ' ya está revisada. Ignorando.');
      return;
    }

    // Obtener datos de contexto de la fila
    var rowData = sheet.getRange(editedRow, 1, 1, 16).getValues()[0];
    var headers = sheet.getRange(1, 1, 1, 16).getValues()[0];

    var payload = {
      event: 'comment_added',
      timestamp: new Date().toISOString(),
      row: editedRow,
      comentario: String(comentario).trim(),
      rowData: {},
    };

    // Construir objeto con los datos de la fila
    for (var i = 0; i < headers.length; i++) {
      if (headers[i]) {
        payload.rowData[headers[i]] = rowData[i] || '';
      }
    }

    Logger.log('Disparando webhook n8n para fila ' + editedRow + ': ' + String(comentario).substring(0, 50));

    // Enviar webhook a n8n
    var options = {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    };

    var response = UrlFetchApp.fetch(N8N_WEBHOOK_URL, options);
    var responseCode = response.getResponseCode();

    if (responseCode === 200) {
      Logger.log('✅ Webhook enviado exitosamente. Response: ' + response.getContentText().substring(0, 100));
    } else {
      Logger.log('⚠️ Webhook respondió con código ' + responseCode + ': ' + response.getContentText().substring(0, 200));
    }

  } catch (error) {
    Logger.log('❌ Error en onEditTrigger: ' + error.message);
  }
}

/**
 * Función de prueba — ejecutar manualmente desde Apps Script
 * para verificar que el webhook funciona.
 */
function testWebhook() {
  var payload = {
    event: 'test',
    timestamp: new Date().toISOString(),
    row: 2,
    comentario: '[TEST] Verificando conexión Apps Script → n8n',
    rowData: {
      Fecha: '2026-08-04',
      Producto: 'Test',
      Plataforma: 'Test',
    },
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  var response = UrlFetchApp.fetch(N8N_WEBHOOK_URL, options);
  Logger.log('Status: ' + response.getResponseCode());
  Logger.log('Body: ' + response.getContentText());
}

// === FIN — Copiar hasta aquí ===
