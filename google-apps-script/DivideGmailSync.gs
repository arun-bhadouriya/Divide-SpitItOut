/**
 * Divide Free Gmail Sync (Google Apps Script)
 *
 * Runs 100% inside YOUR personal Google account for $0 — no OAuth CASA audit needed,
 * and supports both real-time triggers (every 5-10 min) and historical backfill.
 *
 * Setup:
 * 1. Go to https://script.google.com -> New project.
 * 2. Paste this file and update TRANSACTION_API_BASE + DIVIDE_INGEST_KEY.
 *    (Generate your key in Divide app -> Capture Setup / Profile -> Ingest Key.)
 * 3. Run `syncBankAlertEmails()` once manually to authorize Gmail + external fetch.
 * 4. Optional: Run `backfillLast30Days()` once to import recent bank emails.
 * 5. Triggers (clock icon) -> Add Trigger -> `syncBankAlertEmails` -> Time-driven -> Every 10 minutes.
 */

const TRANSACTION_API_BASE = 'https://your-transaction-service.example.com';
const DIVIDE_INGEST_KEY = 'div_ing_PASTE_YOUR_KEY_HERE';
const PROCESSED_LABEL = 'Divide-Synced';

// Customize query to match your banks/cards/wallets
const GMAIL_QUERY =
  'is:unread newer_than:2d (debited OR spent OR charged OR "transaction alert" OR "payment of" OR "order total") -label:' +
  PROCESSED_LABEL;

function syncBankAlertEmails() {
  processQuery_(GMAIL_QUERY, 30);
}

function backfillLast30Days() {
  const query =
    'newer_than:30d (debited OR spent OR charged OR "transaction alert" OR "payment of") -label:' +
    PROCESSED_LABEL;
  processQuery_(query, 100);
}

function processQuery_(query, maxThreads) {
  const label = getOrCreateLabel_(PROCESSED_LABEL);
  const threads = GmailApp.search(query, 0, maxThreads);
  const endpoint = TRANSACTION_API_BASE.replace(/\/+$/, '') + '/api/transactions/ingest';

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const msg of messages) {
      const subject = msg.getSubject() || '';
      const sender = msg.getFrom() || '';
      const plainBody = (msg.getPlainBody() || '').slice(0, 6000);
      if (!plainBody.trim()) continue;

      const payload = {
        rawText: plainBody,
        subject: subject.slice(0, 280),
        sender: sender.slice(0, 180),
        source: 'GMAIL_APPS_SCRIPT',
        idempotencyKey: 'gmail:' + msg.getId(),
      };

      const res = UrlFetchApp.fetch(endpoint, {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'X-Ingest-Key': DIVIDE_INGEST_KEY,
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });

      const code = res.getResponseCode();
      if (code >= 400) {
        Logger.log('Failed message ' + msg.getId() + ': HTTP ' + code + ' ' + res.getContentText());
      }
    }
    thread.addLabel(label);
  }
}

function getOrCreateLabel_(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}
