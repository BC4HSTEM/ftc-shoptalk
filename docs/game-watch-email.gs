/**
 * ShopTalk Game Watch → email, from the team's Gmail account. Free, no domain needed.
 *
 * Setup (once, signed in as the team Google account):
 *  1. Go to https://script.google.com → New project. Name it "ShopTalk Game Watch".
 *  2. Replace everything in Code.gs with this file. Set SHOPTALK below to your ShopTalk address.
 *  3. Project Settings (gear) → Script properties → Add property:
 *       ALERT_TO = who gets alerts, comma-separated (they are sent as BCC, so nobody sees the others).
 *  4. Choose the function sendTestEmail → Run. Approve the permissions Google asks for. Check the inbox.
 *  5. Choose the function install → Run. From now on it checks every hour.
 *
 * Addresses live only in Script properties, never in this file, so it is safe to keep in a public repo.
 */
const SHOPTALK = 'https://ftc-shoptalk.ftc14169alpha.workers.dev';

/** Runs hourly: emails anything Game Watch found since the last email. */
function checkGameWatch() {
  const props = PropertiesService.getScriptProperties();
  const since = props.getProperty('LAST_SEEN');
  const game = fetchGame_(since || new Date().toISOString());
  if (!game) return;
  if (!since) {
    // First run: start from now, so old changes are not emailed.
    props.setProperty('LAST_SEEN', new Date().toISOString());
    return;
  }
  if (!game.changes.length) return;
  send_(game.changes, false);
  props.setProperty('LAST_SEEN', game.changes[0].foundAt);
}

/** Sends one email now: the latest changes if there are any, otherwise the newest team update and section. */
function sendTestEmail() {
  const game = fetchGame_('');
  if (!game) throw new Error('Could not reach ShopTalk at ' + SHOPTALK);
  let items = game.changes.slice(0, 5);
  if (!items.length) {
    const newest = (group) => game.documents.filter((d) => d.group === group).sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
    items = [newest('Team Updates'), newest('Manual Sections')].filter(Boolean).map((d) => ({ kind: 'latest', title: d.title, newVersion: d.version, updated: d.updated, url: d.url }));
  }
  send_(items, true);
}

/** Creates the hourly trigger (once). */
function install() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'checkGameWatch').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkGameWatch').timeBased().everyHours(1).create();
  checkGameWatch();
}

function fetchGame_(since) {
  const res = UrlFetchApp.fetch(SHOPTALK + '/api/game?since=' + encodeURIComponent(since), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  return JSON.parse(res.getContentText());
}

function describe_(c) {
  const day = c.updated ? ' (' + Utilities.formatDate(new Date(c.updated + 'T12:00:00Z'), 'UTC', 'MMM d, yyyy') + ')' : '';
  if (c.kind === 'new') return 'New: ' + c.title + day;
  if (c.kind === 'updated') return 'Changed: ' + c.title + ', ' + (c.oldVersion === c.newVersion ? c.newVersion + ', re-dated' : c.oldVersion + ' → ' + c.newVersion) + day;
  return 'Latest: ' + c.title + ', ' + c.newVersion + day;
}

function send_(items, test) {
  const to = (PropertiesService.getScriptProperties().getProperty('ALERT_TO') || '').trim();
  if (!to) throw new Error('Add a Script property ALERT_TO with the email addresses to alert.');
  const me = Session.getEffectiveUser().getEmail();
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const subject = (test ? '[Test] ' : '') + 'Game Watch: ' + (items.length === 1 ? describe_(items[0]) : items.length + ' manual or team update changes');
  const lines = items.map((c) => '• ' + describe_(c) + '\n  ' + c.url);
  const intro = test ? 'This is a test of Game Watch email alerts. When FIRST changes the game manual or posts a team update, an email like this arrives within the hour.' : 'FIRST changed the game manual or posted a team update:';
  const footer = 'All changes and every manual section: ' + SHOPTALK + '/game';
  MailApp.sendEmail({
    to: me,
    bcc: to,
    subject: subject,
    body: intro + '\n\n' + lines.join('\n') + '\n\n' + footer,
    htmlBody:
      '<p>' + esc(intro) + '</p><ul>' +
      items.map((c) => '<li><a href="' + esc(c.url) + '">' + esc(describe_(c)) + '</a></li>').join('') +
      '</ul><p><a href="' + SHOPTALK + '/game">All changes and every manual section</a></p>',
    name: 'ShopTalk Game Watch',
  });
}
