/**
 * Safe Parallel Migration Forwarder Snippet for Google Apps Script.
 *
 * Instructions (apply ONLY when ready for parallel webhook testing):
 * 1. Set Script Properties in Apps Script (Project Settings -> Script Properties):
 *    - CRM_FORWARD_URL: https://<your-api-domain>/api/webhooks/whatsapp/forward
 *    - CRM_FORWARD_SECRET: <matches APPS_SCRIPT_FORWARD_SECRET in backend .env>
 * 2. Call forwardPayloadToNewCrm(rawBody) inside doPost() BEFORE or AFTER existing sheet writes.
 *    It uses muteHttpExceptions: true and try/catch so the existing POS/Sheets workflow never fails.
 * 3. Also fixes the legacy sheet.getCell() bug in updateCustomerOptIn (uses sheet.getRange()).
 */

function forwardPayloadToNewCrm(rawBody, sourceTag) {
  try {
    var props = PropertiesService.getScriptProperties();
    var forwardUrl = props.getProperty("CRM_FORWARD_URL");
    var forwardSecret = props.getProperty("CRM_FORWARD_SECRET");
    if (!forwardUrl || !forwardSecret) {
      return;
    }

    var signatureBytes = Utilities.computeHmacSha256Signature(
      rawBody,
      forwardSecret,
      Utilities.Charset.UTF_8
    );
    var signatureHex = signatureBytes
      .map(function (b) {
        var v = b < 0 ? b + 256 : b;
        return ("0" + v.toString(16)).slice(-2);
      })
      .join("");

    UrlFetchApp.fetch(forwardUrl, {
      method: "post",
      contentType: "application/json",
      payload: rawBody,
      headers: {
        "X-Forwarding-Signature": "sha256=" + signatureHex,
        "X-Forwarding-Source": sourceTag || "google_apps_script"
      },
      muteHttpExceptions: true
    });
  } catch (err) {
    Logger.log("CRM forwarding skipped/failed safely: " + err);
  }
}

/**
 * Fixed helper (replaces buggy sheet.getCell in legacy Code.gs).
 */
function safeUpdateCustomerOptIn(sheet, phone, status) {
  var headers = getHeaders(sheet);
  var data = sheet.getDataRange().getValues();
  var phoneColIdx = headers.indexOf("phone");
  var optInColIdx = headers.indexOf("whatsappOptIn");

  if (phoneColIdx === -1 || optInColIdx === -1) return;

  for (var i = 1; i < data.length; i++) {
    if (cleanPhoneNumber(data[i][phoneColIdx]) === phone) {
      sheet.getRange(i + 1, optInColIdx + 1).setValue(status);
      break;
    }
  }
}
