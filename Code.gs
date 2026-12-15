/**
 * Craft Tech – Temporary Google Sheets Result Collector (Google Apps Script)
 * Zero-cost, no permanent backend server or SQL/Firebase/Supabase database.
 *
 * Setup (takes ~2 minutes):
 * 1. Create a new Google Sheet (e.g., "Craft Tech Quiz Results").
 * 2. Click Extensions -> Apps Script.
 * 3. Paste this entire file and click Save.
 * 4. Click Deploy -> New deployment -> Select type: Web app.
 * 5. Execute as: "Me", Who has access: "Anyone".
 * 6. Click Deploy, authorize once, and copy the Web App URL.
 * 7. Paste the URL on organizer.html (or in js/config.js).
 */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Results") || ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "Name",
      "Email",
      "Score",
      "TotalQuestions",
      "Correct",
      "Incorrect",
      "Unanswered",
      "CompletionTimeSec",
      "CompletionTimeFormatted",
      "SubmittedAt"
    ]);
  }
  return sheet;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    var data = JSON.parse(raw);
    var email = String(data.email || "").trim().toLowerCase();
    if (!email) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Missing email" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getSheet_();
    var lastRow = sheet.getLastRow();
    // Deduplicate by email so one student cannot submit multiple times
    if (lastRow > 1) {
      var emails = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      for (var i = 0; i < emails.length; i++) {
        if (String(emails[i][0] || "").trim().toLowerCase() === email) {
          return ContentService.createTextOutput(JSON.stringify({ ok: true, duplicate: true }))
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }

    sheet.appendRow([
      String(data.name || "").trim(),
      email,
      Number(data.score || 0),
      Number(data.totalQuestions || 50),
      Number(data.correct || 0),
      Number(data.incorrect || 0),
      Number(data.unanswered || 0),
      Number(data.completionTimeSec || 0),
      String(data.completionTimeFormatted || ""),
      String(data.submittedAt || new Date().toISOString())
    ]);

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  var sheet = getSheet_();
  var lastRow = sheet.getLastRow();

  if (e && e.parameter && e.parameter.action === "check") {
    var targetEmail = String(e.parameter.email || "").trim().toLowerCase();
    var exists = false;
    if (targetEmail && lastRow > 1) {
      var emails = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      for (var k = 0; k < emails.length; k++) {
        if (String(emails[k][0] || "").trim().toLowerCase() === targetEmail) {
          exists = true;
          break;
        }
      }
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, exists: exists }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var results = [];
  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r[1]) continue;
      results.push({
        name: String(r[0]),
        email: String(r[1]),
        score: Number(r[2]),
        totalQuestions: Number(r[3] || 50),
        correct: Number(r[4]),
        incorrect: Number(r[5]),
        unanswered: Number(r[6]),
        completionTimeSec: Number(r[7]),
        submittedAt: String(r[9])
      });
    }
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, results: results }))
    .setMimeType(ContentService.MimeType.JSON);
}
