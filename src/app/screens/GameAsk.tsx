import { navigate } from '../router';

export const CHATBOT_URL = 'https://ftc-cmchatbot.firstinspires.org/';

/**
 * FIRST's Competition Manual chatbot, shown inside ShopTalk so students skip a hop. Nothing is built or
 * stored here: the frame is FIRST's page as-is. If a browser blocks it, the tab link opens the same page.
 */
/** Where Back goes: the screen that opened the chatbot (?from=), else Game manual. Never history.back(),
 * because the chatbot's own page changes sit in the same history and Back would only step through those. */
const backTo = () => {
  const from = new URLSearchParams(location.search).get('from') ?? '';
  return /^\/[a-z/]*$/.test(from) ? from : '/game';
};

export function GameAsk() {
  return (
    <main className="gameask">
      <header>
        <button className="link back" onClick={() => navigate(backTo())}>‹ Back</button>
        <span>FIRST’s manual chatbot: not official rulings. Check the manual or <a href="https://ftc.game/qa" target="_blank" rel="noreferrer">Q&amp;A</a>.</span>
        <a href={CHATBOT_URL} target="_blank" rel="noreferrer">Open in a tab</a>
      </header>
      <iframe src={CHATBOT_URL} title="FIRST Tech Challenge Competition Manual chatbot" allow="clipboard-write" referrerPolicy="no-referrer"
        // No allow-top-navigation: a link inside the chatbot can never replace ShopTalk (on a home-screen app
        // there is no browser Back to get out). Its new-tab links still open in the browser.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
      />
    </main>
  );
}
