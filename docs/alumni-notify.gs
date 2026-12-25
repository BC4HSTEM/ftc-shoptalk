/**
 * ShopTalk alumni → an email to the team when something waits for a mentor. Free, from the team's Google account.
 *
 * When an alumnus adds their entry, or adds or changes their picture, ShopTalk posts here, and this emails the team
 * Google account (the account this script runs as) a link to ShopTalk's Alumni entries page, where a mentor shows the
 * entry or approves the picture. ShopTalk knows only this script's web app address and a token.
 *
 * Setup (once, signed in as the team Google account):
 *  1. Go to https://script.google.com → New project. Name it "ShopTalk alumni emails".
 *     Replace everything in Code.gs with this file.
 *  2. Project Settings (gear) → Script properties → Add:
 *       TOKEN = a long random password, made up now (e.g. 32 letters and digits). Keep it for step 5.
 *     Optional: TO = other addresses to email instead, separated by commas. Without it, mail goes to this account.
 *  3. Choose the function testEmail → Run. Approve the permissions Google asks for. A test email arrives.
 *  4. Deploy → New deployment → type Web app. Execute as: Me. Who has access: Anyone. Deploy, and copy the
 *     Web app URL. ("Anyone" can reach the address, but only a request with the TOKEN sends mail.)
 *  5. A mentor, in the ShopTalk folder on the computer that deploys it:
 *       npx wrangler secret put ALUMNI_NOTIFY_URL     (paste the Web app URL)
 *       npx wrangler secret put ALUMNI_NOTIFY_TOKEN   (paste the TOKEN)
 *
 * The token and addresses live only in Script properties and Worker secrets, never in this file, so it is safe to keep
 * in a public repo. To stop the emails: delete the deployment (Deploy → Manage deployments), or the Worker secrets.
 */

/** ShopTalk posts { token, event: 'entry' | 'picture', name, link }. */
function doPost(e) {
  const props = PropertiesService.getScriptProperties();
  let msg;
  try {
    msg = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'not JSON' });
  }
  if (!msg.token || msg.token !== props.getProperty('TOKEN')) return reply_({ ok: false, error: 'wrong token' });
  if ((msg.event !== 'entry' && msg.event !== 'picture') || !msg.name || !/^https:\/\//.test(String(msg.link))) {
    return reply_({ ok: false, error: 'missing a field' });
  }
  send_(props, msg.event, String(msg.name).slice(0, 60), String(msg.link));
  return reply_({ ok: true });
}

/** Run from the editor once (setup step 3): sends a test email, and asks Google for permission to send mail. */
function testEmail() {
  send_(PropertiesService.getScriptProperties(), 'entry', 'Test Alum', 'https://ftc-shoptalk.ftc14169alpha.workers.dev/admin/alumni');
}

function send_(props, event, name, link) {
  const to = props.getProperty('TO') || Session.getEffectiveUser().getEmail();
  const what = event === 'entry' ? 'a new alumni entry' : 'a new alumni picture';
  const subject = 'ShopTalk: ' + name + ' sent ' + what + ' to approve';
  const body =
    name + ' sent ' + what + '. The team sees it only after a mentor approves it.\n\n' +
    'Open Alumni entries (you will need the mentor PIN):\n' + link + '\n\n' +
    (event === 'entry' ? 'Tap "Show to the team", or Hide it.' : 'Tap "Approve picture", or Delete picture.') + '\n';
  MailApp.sendEmail({ to: to, subject: subject, body: body, name: 'ShopTalk' });
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
