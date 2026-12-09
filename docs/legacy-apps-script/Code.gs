/**
 * Reference copy of the existing Chapter One Cafe Google Apps Script
 * inspected during Phase 1. Keep live Apps Script active until migration
 * verification and explicit cutover approval.
 */

var WEBHOOK_VERIFY_TOKEN = "chapterone_crm_webhook_token";

function doGet(e) {
  var action = e.parameter.action;

  if (e.parameter["hub.mode"] === "subscribe" && e.parameter["hub.verify_token"]) {
    if (e.parameter["hub.verify_token"] === WEBHOOK_VERIFY_TOKEN) {
      return ContentService.createTextOutput(e.parameter["hub.challenge"])
        .setMimeType(ContentService.MimeType.TEXT);
    }
    return ContentService.createTextOutput("Forbidden: Verification Token Mismatch")
      .setMimeType(ContentService.MimeType.TEXT);
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === "GET_PROFILES") {
    var sheet = getOrCreateSheet(ss, "CustomerMaster");
    var data = getSheetDataJson(sheet);
    return ContentService.createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "GET_TIMELINE") {
    var sheet = getOrCreateSheet(ss, "CustomerTimeline");
    var data = getSheetDataJson(sheet);
    var phone = e.parameter.phone;
    if (phone) {
      var targetPhone = cleanPhoneNumber(phone);
      data = data.filter(function(row) {
        return cleanPhoneNumber(row.phone) === targetPhone;
      });
    }
    return ContentService.createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "GET_WHATSAPP_MESSAGES") {
    var sheet = getOrCreateSheet(ss, "WHATSAPP_MESSAGES");
    var data = getSheetDataJson(sheet);
    var phone = e.parameter.phone;
    if (phone) {
      var targetPhone = cleanPhoneNumber(phone);
      data = data.filter(function(row) {
        return cleanPhoneNumber(row.phone) === targetPhone;
      });
    }
    return ContentService.createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({ error: "Unsupported action" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var payload;

  try {
    payload = JSON.parse(e.postData.contents);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ error: "Invalid JSON format" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (payload.object === "whatsapp_business_account" && payload.entry) {
    handleWhatsAppWebhook(ss, payload);
    return ContentService.createTextOutput(JSON.stringify({ status: "success", source: "webhook" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var action = payload.action;

  if (action === "UPSERT_CUSTOMER") {
    var sheet = getOrCreateSheet(ss, "CustomerMaster");
    upsertCustomer(sheet, payload.customer);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "ADD_TIMELINE_EVENT") {
    var sheet = getOrCreateSheet(ss, "CustomerTimeline");
    addTimelineEvent(sheet, payload.event);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "ADD_WHATSAPP_MESSAGE") {
    addWhatsAppMessage(ss, payload.message);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "MARK_MESSAGES_AS_READ") {
    var sheet = getOrCreateSheet(ss, "WHATSAPP_MESSAGES");
    markMessagesAsRead(sheet, payload.phone);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "DELETE_CONVERSATION") {
    var sheet = getOrCreateSheet(ss, "WHATSAPP_MESSAGES");
    deleteConversation(sheet, payload.phone);
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService.createTextOutput(JSON.stringify({ error: "Unsupported action" }))
    .setMimeType(ContentService.MimeType.JSON);
}
