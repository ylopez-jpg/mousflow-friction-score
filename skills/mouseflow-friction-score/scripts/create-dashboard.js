import dotenv from 'dotenv';
import { readFileSync, existsSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SERVICE_ACCOUNT_PATH = './service-account.json';
const NEW_SHEET_NAME = 'Sesiones resueltas';

if (!SPREADSHEET_ID) {
  console.error('Error: La variable GOOGLE_SHEETS_ID es requerida en el .env');
  process.exit(1);
}

if (!existsSync(SERVICE_ACCOUNT_PATH)) {
  console.error(`Error: No se encontró el archivo de cuenta de servicio en '${SERVICE_ACCOUNT_PATH}'`);
  process.exit(1);
}

const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));

const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

async function main() {
  try {
    console.log('1. Conectando a Google Sheets...');
    const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    
    // Buscar si ya existe la pestaña y borrarla para recrearla limpia con todos sus estilos
    const existingSheet = spreadsheet.data.sheets.find(s => s.properties.title === NEW_SHEET_NAME);
    if (existingSheet) {
      console.log(`Pestaña "${NEW_SHEET_NAME}" existente encontrada. Eliminándola para recrearla...`);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [
            {
              deleteSheet: {
                sheetId: existingSheet.properties.sheetId
              }
            }
          ]
        }
      });
    }

    // 2. Crear la nueva pestaña "Sesiones resueltas"
    console.log(`Creando nueva pestaña "${NEW_SHEET_NAME}"...`);
    const addSheetRes = await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [
          {
            addSheet: {
              properties: {
                title: NEW_SHEET_NAME,
                gridProperties: {
                  rowCount: 40,
                  columnCount: 10,
                  hideGridlines: false
                }
              }
            }
          }
        ]
      }
    });

    const newSheetId = addSheetRes.data.replies[0].addSheet.properties.sheetId;
    console.log(`✅ Pestaña creada con sheetId: ${newSheetId}`);

    // 3. Escribir valores y fórmulas dinámicas
    console.log('Escribiendo valores y fórmulas dinámicas...');
    
    const values = [
      [], // Fila 1 (Spacer)
      ['', '📊 METAS Y CONTROL DE AVANCE - SESIONES CURADAS'], // Fila 2 (Título)
      ['', 'Resumen dinámico del estado de revisión de sesiones curadas (desde el 13 de mayo)'], // Fila 3 (Subtítulo)
      [], // Fila 4 (Spacer)
      [], // Fila 5 (Spacer)
      ['', 'Categoría de Revisión', 'Cantidad de Sesiones', 'Distribución %', 'Indicador Visual'], // Fila 6 (Headers)
      ['', 'Total de Sesiones', "=COUNTA('Tabla gral'!M74:M)", '=1', '100% Total'], // Fila 7 (Total)
      ['', 'Sesiones Nuevas', '=COUNTIF(\'Tabla gral\'!M74:M, "Nuevo")', '=C8/C7', '=SPARKLINE(C8, {"charttype", "bar"; "max", C7; "color1", "#95A5A6"})'], // Fila 8 (Nuevo)
      ['', 'En Revisión', '=COUNTIF(\'Tabla gral\'!M74:M, "En revison")', '=C9/C7', '=SPARKLINE(C9, {"charttype", "bar"; "max", C7; "color1", "#F39C12"})'], // Fila 9 (En revisión)
      ['', 'Calidad de Bloqueo', '=COUNTIF(\'Tabla gral\'!M74:M, "Bloqueo")', '=C10/C7', '=SPARKLINE(C10, {"charttype", "bar"; "max", C7; "color1", "#E74C3C"})'], // Fila 10 (Bloqueo)
      ['', 'Sesiones Resueltas', '=COUNTIF(\'Tabla gral\'!M74:M, "Resuelto")', '=C11/C7', '=SPARKLINE(C11, {"charttype", "bar"; "max", C7; "color1", "#2ECC71"})'], // Fila 11 (Resuelto)
      [], // Fila 12 (Spacer)
      ['', '📈 AVANCE GENERAL', '', '=C11/C7', '=SPARKLINE(C11, {"charttype", "bar"; "max", C7; "color1", "#27AE60"})'], // Fila 13 (Avance General)
    ];

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${NEW_SHEET_NAME}!A1:E13`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values }
    });

    // 4. Aplicar estilos y formatos profesionales mediante batchUpdate
    console.log('Aplicando estilos y formato profesional...');

    const requests = [
      // Configurar anchos de columna
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 0,
            endIndex: 5
          },
          properties: {
            pixelSize: 120
          },
          fields: 'pixelSize'
        }
      },
      // Personalizar anchos de columna específicos
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 0,
            endIndex: 1
          },
          properties: { pixelSize: 30 }, // Columna A (Spacer)
          fields: 'pixelSize'
        }
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 1,
            endIndex: 2
          },
          properties: { pixelSize: 220 }, // Columna B (Categoría)
          fields: 'pixelSize'
        }
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 2,
            endIndex: 3
          },
          properties: { pixelSize: 160 }, // Columna C (Cantidad)
          fields: 'pixelSize'
        }
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 3,
            endIndex: 4
          },
          properties: { pixelSize: 130 }, // Columna D (Distribución %)
          fields: 'pixelSize'
        }
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId: newSheetId,
            dimension: 'COLUMNS',
            startIndex: 4,
            endIndex: 5
          },
          properties: { pixelSize: 250 }, // Columna E (Visual SPARKLINE)
          fields: 'pixelSize'
        }
      },
      // Estilo de Título (Fila 2 - B2)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 1,
            endRowIndex: 2,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          cell: {
            userEnteredFormat: {
              textFormat: {
                fontSize: 16,
                bold: true,
                foregroundColor: { red: 0.11, green: 0.23, blue: 0.36 } // Dark steel blue
              }
            }
          },
          fields: 'userEnteredFormat.textFormat'
        }
      },
      // Estilo de Subtítulo (Fila 3 - B3)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 2,
            endRowIndex: 3,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          cell: {
            userEnteredFormat: {
              textFormat: {
                fontSize: 11,
                italic: true,
                foregroundColor: { red: 0.43, green: 0.5, blue: 0.5 } // Muted gray
              }
            }
          },
          fields: 'userEnteredFormat.textFormat'
        }
      },
      // Estilos de Cabeceras de Tabla (Fila 6)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 5,
            endRowIndex: 6,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.17, green: 0.24, blue: 0.31 }, // Dark navy #2C3E50
              textFormat: {
                bold: true,
                foregroundColor: { red: 1, green: 1, blue: 1 },
                fontSize: 10
              },
              horizontalAlignment: 'CENTER'
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)'
        }
      },
      // Estilos de la Fila Total (Fila 7)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 6,
            endRowIndex: 7,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.93, green: 0.94, blue: 0.95 }, // Soft gray #ECF0F1
              textFormat: {
                bold: true,
                foregroundColor: { red: 0.17, green: 0.24, blue: 0.31 }
              }
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)'
        }
      },
      // Estilos de la Fila de Avance General (Fila 13)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 12,
            endRowIndex: 13,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.9, green: 0.97, blue: 0.92 }, // Light mint green #E8F8F5
              textFormat: {
                bold: true,
                foregroundColor: { red: 0.1, green: 0.49, blue: 0.19 }, // Dark green
                fontSize: 11
              }
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)'
        }
      },
      // Alinear datos numéricos (Columnas C y D, Filas 7 a 13)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 6,
            endRowIndex: 13,
            startColumnIndex: 2,
            endColumnIndex: 4
          },
          cell: {
            userEnteredFormat: {
              horizontalAlignment: 'CENTER'
            }
          },
          fields: 'userEnteredFormat.horizontalAlignment'
        }
      },
      // Formato numérico entero (Columna C, filas 7 a 11)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 6,
            endRowIndex: 11,
            startColumnIndex: 2,
            endColumnIndex: 3
          },
          cell: {
            userEnteredFormat: {
              numberFormat: {
                type: 'NUMBER',
                pattern: '#,##0'
              }
            }
          },
          fields: 'userEnteredFormat.numberFormat'
        }
      },
      // Formato numérico de porcentaje (Columna D, filas 7 a 13)
      {
        repeatCell: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 6,
            endRowIndex: 13,
            startColumnIndex: 3,
            endColumnIndex: 4
          },
          cell: {
            userEnteredFormat: {
              numberFormat: {
                type: 'PERCENT',
                pattern: '0.0%'
              }
            }
          },
          fields: 'userEnteredFormat.numberFormat'
        }
      },
      // Bordes de la tabla principal (Filas 6 a 13)
      {
        updateBorders: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 5,
            endRowIndex: 11,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          bottom: { style: 'SOLID', width: 1, color: { red: 0.74, green: 0.76, blue: 0.78 } },
          top: { style: 'SOLID', width: 1, color: { red: 0.74, green: 0.76, blue: 0.78 } },
          left: { style: 'SOLID', width: 1, color: { red: 0.74, green: 0.76, blue: 0.78 } },
          right: { style: 'SOLID', width: 1, color: { red: 0.74, green: 0.76, blue: 0.78 } },
          innerHorizontal: { style: 'SOLID', width: 1, color: { red: 0.88, green: 0.89, blue: 0.9 } },
          innerVertical: { style: 'SOLID', width: 1, color: { red: 0.88, green: 0.89, blue: 0.9 } }
        }
      },
      // Bordes específicos de la Fila de Avance General (Fila 13)
      {
        updateBorders: {
          range: {
            sheetId: newSheetId,
            startRowIndex: 12,
            endRowIndex: 13,
            startColumnIndex: 1,
            endColumnIndex: 5
          },
          bottom: { style: 'DOUBLE', width: 3, color: { red: 0.15, green: 0.68, blue: 0.37 } },
          top: { style: 'SOLID', width: 2, color: { red: 0.15, green: 0.68, blue: 0.37 } },
          left: { style: 'SOLID', width: 1, color: { red: 0.15, green: 0.68, blue: 0.37 } },
          right: { style: 'SOLID', width: 1, color: { red: 0.15, green: 0.68, blue: 0.37 } }
        }
      }
    ];

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests }
    });

    console.log(`\n🎉 ¡Dashboard creado y formateado con éxito bajo la pestaña "${NEW_SHEET_NAME}"!`);

  } catch (err) {
    console.error('Error creando el dashboard:', err);
  }
}

main();
