/**
 * ShopTalk practice listener → the team's Google Doc. Free, from the team's Google account.
 *
 * ShopTalk sends each 2-minute piece of practice text here, and this adds it to one Google Doc under a heading for
 * the day. ShopTalk knows only this script's web app address and a token. Nobody's Google password is involved.
 *
 * Setup (once, signed in as the team Google account):
 *  1. In the team Drive, make a Google Doc for the listener, e.g. "Practice listener 2026-27". Copy its ID: the long
 *     part of its address between /d/ and /edit.
 *  2. Go to https://script.google.com → New project. Name it "ShopTalk practice listener".
 *     Replace everything in Code.gs with this file.
 *  3. Project Settings (gear): set Time zone to the team's (America/New_York). Then Script properties → Add:
 *       DOC_ID = the doc's ID from step 1
 *       TOKEN  = a long random password, made up now (e.g. 32 letters and digits). Keep it for step 6.
 *  4. Choose the function testAppend → Run. Approve the permissions Google asks for. The doc gets a test line.
 *  5. Deploy → New deployment → type Web app. Execute as: Me. Who has access: Anyone. Deploy, and copy the
 *     Web app URL. ("Anyone" can reach the address, but only a request with the TOKEN writes to the doc.)
 *  6. A mentor, in the ShopTalk folder on the computer that deploys it:
 *       npx wrangler secret put LISTEN_DOC_URL     (paste the Web app URL)
 *       npx wrangler secret put LISTEN_DOC_TOKEN   (paste the TOKEN)
 *     The listen page then says pieces go to the team doc.
 *
 * The doc ID and token live only in Script properties and Worker secrets, never in this file, so it is safe to keep
 * in a public repo. To stop it: delete the deployment (Deploy → Manage deployments), or delete the Worker secrets.
 */

/** ShopTalk posts one piece: { token, startedAt, endedAt, text }. */
function doPost(e) {
  const props = PropertiesService.getScriptProperties();
  let piece;
  try {
    piece = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'not JSON' });
  }
  if (!piece.token || piece.token !== props.getProperty('TOKEN')) return reply_({ ok: false, error: 'wrong token' });
  if (!piece.startedAt || !piece.endedAt || !piece.text) return reply_({ ok: false, error: 'missing a field' });

  // A piece sent twice (its answer got lost on the way back) is added once.
  const cache = CacheService.getScriptCache();
  const key = 'piece:' + piece.startedAt;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cache.get(key)) return reply_({ ok: true, duplicate: true });
    append_(props, new Date(piece.startedAt), new Date(piece.endedAt), String(piece.text));
    cache.put(key, '1', 21600);
    return reply_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

/** Run from the editor once (setup step 4): adds a test line, and asks Google for permission to edit the doc. */
function testAppend() {
  const now = new Date();
  append_(PropertiesService.getScriptProperties(), now, now, 'Test from the ShopTalk practice listener script. You can delete this line.');
}

function append_(props, start, end, text) {
  const doc = DocumentApp.openById(props.getProperty('DOC_ID'));
  const body = doc.getBody();
  const tz = Session.getScriptTimeZone();
  const day = Utilities.formatDate(start, tz, 'EEEE, MMMM d, yyyy');
  if (props.getProperty('LAST_DAY') !== day) {
    body.appendParagraph(day).setHeading(DocumentApp.ParagraphHeading.HEADING2);
    props.setProperty('LAST_DAY', day);
  }
  const time = (d) => Utilities.formatDate(d, tz, 'h:mm a');
  body.appendParagraph('[' + time(start) + '–' + time(end) + '] ' + text).setHeading(DocumentApp.ParagraphHeading.NORMAL);
  doc.saveAndClose();
}

function reply_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
