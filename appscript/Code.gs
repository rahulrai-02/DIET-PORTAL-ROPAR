/**
 * Ropar District 103 Teachers Portal - Google Apps Script Backend
 * 
 * Setup:
 * 1. Open your Google Sheet containing the 103 teachers data.
 * 2. Go to Extensions -> Apps Script.
 * 3. Paste this entire file into Code.gs and save.
 * 4. Update CONFIG.DATA_SHEET_NAME if your main tab is not named "Sheet1".
 * 5. Change CONFIG.ADMIN_PIN (or set it via the custom menu in Google Sheets).
 * 6. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 7. Copy the Web App URL and paste it into the Portal's "Connect Google Sheet" modal.
 */

const CONFIG = {
  DATA_SHEET_NAME: 'Sheet1',
  SHOWCASE_SHEET_NAME: 'Impact_Stories',
  DEFAULT_ADMIN_PIN: 'CHANGE_ME', // Set your own PIN via Script Properties or the Sheet menu
  PUBLIC_HIDDEN_FIELDS: ['aadhar', 'dob', 'contact'] // Masked/omitted in public API
};

const TEACHER_COLUMNS = [
  'token', 'submitted_at', 'track', 'level', 'batch_index', 'title', 'name',
  'dob', 'gender', 'contact', 'email', 'aadhar', 'native_state', 'district',
  'organisation', 'department', 'designation', 'status', 'beneficiary_category',
  'institute_address', 'institute_contact', 'institute_email', 'highest_qual',
  'edu1_year', 'edu1_degree', 'edu1_university',
  'edu2_year', 'edu2_degree', 'edu2_university',
  'edu3_year', 'edu3_degree', 'edu3_university',
  'exp1_year', 'exp1_area', 'exp1_centre',
  'exp2_year', 'exp2_area', 'exp2_centre',
  'exp3_year', 'exp3_area', 'exp3_centre',
  'prev_fsp', 'prev_fsp_details', 'course_start_date', 'course_end_date',
  'whatsapp_link', 'google_form_link', 'resource_centre',
  'photo_url', 'sign_url', 'pdf_url', 'id'
];

const SHOWCASE_COLUMNS = [
  'story_id', 'teacher_id', 'teacher_name', 'organisation', 'category',
  'title', 'summary', 'impact_metric', 'image_url', 'created_at', 'featured'
];

/**
 * Adds a custom menu inside Google Sheets for easy Admin management.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ropar Portal Admin')
    .addItem('Initialize Impact_Stories Tab', 'setupShowcaseSheet')
    .addItem('Set Admin PIN', 'promptSetAdminPin')
    .addToUi();
}

function getAdminPin_() {
  const props = PropertiesService.getScriptProperties();
  return props.getProperty('ADMIN_PIN') || CONFIG.DEFAULT_ADMIN_PIN;
}

function promptSetAdminPin() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt('Set Portal Admin PIN', 'Enter new Admin PIN:', ui.ButtonSet.OK_CANCEL);
  if (result.getSelectedButton() === ui.Button.OK) {
    const pin = result.getResponseText().trim();
    if (pin.length < 4) {
      ui.alert('PIN must be at least 4 characters.');
      return;
    }
    PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', pin);
    ui.alert('Admin PIN updated successfully.');
  }
}

/**
 * Creates the Impact_Stories sheet if it does not exist.
 */
function setupShowcaseSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.SHOWCASE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHOWCASE_SHEET_NAME);
    sheet.appendRow(SHOWCASE_COLUMNS);
    sheet.getRange(1, 1, 1, SHOWCASE_COLUMNS.length).setFontWeight('bold');
    // Seed one example row
    sheet.appendRow([
      'STR-001',
      '',
      'Ropar District Educators',
      'Govt. Senior Secondary Schools, Ropar',
      'STEM & Innovation',
      'Low-Cost Science & Math Labs Across Ropar',
      'Teachers collaborated across blocks to build hands-on STEM kits using locally available materials, boosting practical engagement in rural classrooms.',
      '103+ Classrooms Reached',
      '',
      new Date().toISOString(),
      'TRUE'
    ]);
  }
  return sheet;
}

/**
 * Reads a sheet into an array of objects keyed by header row.
 */
function readSheetAsObjects_(sheet) {
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0].map(h => String(h).trim());
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    // Skip completely empty rows
    if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;
    const obj = { _rowNumber: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      const key = headers[j];
      if (!key) continue;
      let val = row[j];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      }
      obj[key] = val;
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * Sanitizes teacher object for public consumption (hides PII).
 */
function sanitizeTeacher_(teacher) {
  const copy = Object.assign({}, teacher);
  CONFIG.PUBLIC_HIDDEN_FIELDS.forEach(field => {
    delete copy[field];
  });
  return copy;
}

/**
 * GET Endpoint:
 *  - ?action=public (default): returns sanitized teachers + showcase stories
 *  - ?action=admin&pin=... : returns full teacher records + showcase stories
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'public';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const dataSheet = ss.getSheetByName(CONFIG.DATA_SHEET_NAME) || ss.getSheets()[0];
    const showcaseSheet = ss.getSheetByName(CONFIG.SHOWCASE_SHEET_NAME) || setupShowcaseSheet();

    const teachersRaw = readSheetAsObjects_(dataSheet);
    const stories = readSheetAsObjects_(showcaseSheet);

    if (action === 'admin') {
      const pin = params.pin || '';
      if (pin !== getAdminPin_()) {
        return jsonResponse_({ ok: false, error: 'Invalid Admin PIN' });
      }
      return jsonResponse_({
        ok: true,
        mode: 'admin',
        teachers: teachersRaw,
        stories: stories,
        updatedAt: new Date().toISOString()
      });
    }

    const publicTeachers = teachersRaw.map(sanitizeTeacher_);
    return jsonResponse_({
      ok: true,
      mode: 'public',
      teachers: publicTeachers,
      stories: stories,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

/**
 * POST Endpoint (use Content-Type: text/plain from frontend to avoid CORS preflight):
 * Body JSON: { pin, action, ...payload }
 * Actions:
 *  - verifyPin
 *  - updateTeacher: { id, token, updates: { status, track, level, batch_index, resource_centre, ... } }
 *  - addStory: { story: { teacher_id, teacher_name, organisation, category, title, summary, impact_metric, image_url, featured } }
 *  - deleteStory: { story_id }
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    const pin = body.pin || '';
    if (pin !== getAdminPin_()) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: Invalid Admin PIN' });
    }

    const action = body.action;
    if (action === 'verifyPin') {
      return jsonResponse_({ ok: true, message: 'PIN verified' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'updateTeacher') {
      const sheet = ss.getSheetByName(CONFIG.DATA_SHEET_NAME) || ss.getSheets()[0];
      const data = sheet.getDataRange().getValues();
      const headers = data[0].map(h => String(h).trim());
      const idCol = headers.indexOf('id');
      const tokenCol = headers.indexOf('token');

      let targetRow = -1;
      for (let i = 1; i < data.length; i++) {
        const rowId = idCol >= 0 ? String(data[i][idCol]) : '';
        const rowToken = tokenCol >= 0 ? String(data[i][tokenCol]) : '';
        if ((body.id && rowId === String(body.id)) || (body.token && rowToken === String(body.token))) {
          targetRow = i + 1;
          break;
        }
      }

      if (targetRow === -1) {
        return jsonResponse_({ ok: false, error: 'Teacher record not found' });
      }

      const updates = body.updates || {};
      Object.keys(updates).forEach(key => {
        const colIdx = headers.indexOf(key);
        if (colIdx >= 0) {
          sheet.getRange(targetRow, colIdx + 1).setValue(updates[key]);
        }
      });

      return jsonResponse_({ ok: true, message: 'Teacher updated', row: targetRow });
    }

    if (action === 'addStory') {
      const sheet = ss.getSheetByName(CONFIG.SHOWCASE_SHEET_NAME) || setupShowcaseSheet();
      const s = body.story || {};
      const storyId = s.story_id || ('STR-' + Date.now().toString().slice(-6));
      sheet.appendRow([
        storyId,
        s.teacher_id || '',
        s.teacher_name || '',
        s.organisation || '',
        s.category || 'Innovation',
        s.title || '',
        s.summary || '',
        s.impact_metric || '',
        s.image_url || '',
        new Date().toISOString(),
        s.featured ? 'TRUE' : 'FALSE'
      ]);
      return jsonResponse_({ ok: true, story_id: storyId });
    }

    if (action === 'deleteStory') {
      const sheet = ss.getSheetByName(CONFIG.SHOWCASE_SHEET_NAME);
      if (!sheet) return jsonResponse_({ ok: false, error: 'Impact_Stories sheet not found' });
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(body.story_id)) {
          sheet.deleteRow(i + 1);
          return jsonResponse_({ ok: true, deleted: body.story_id });
        }
      }
      return jsonResponse_({ ok: false, error: 'Story not found' });
    }

    return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
