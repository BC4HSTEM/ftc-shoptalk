import { navigate } from '../router';

export const CHATBOT_URL = 'https://ftc-cmchatbot.firstinspires.org/';

/**
 * FIRST's Competition Manual chatbot, shown inside ShopTalk so students skip a hop. Nothing is built or
 * stored here: the frame is FIRST's page as-is. If a browser blocks it, the tab link opens the same page.
 */
export function GameAsk() {
  return (
    <main className="gameask">
      <header>
        <button className="link" onClick={() => history.length > 1 ? history.back() : navigate('/game')}>‹ Back</button>
        <span>FIRST’s manual chatbot: not official rulings. Check the manual or <a href="https://ftc.game/qa" target="_blank" rel="noreferrer">Q&amp;A</a>.</span>
        <a href={CHATBOT_URL} target="_blank" rel="noreferrer">Open in a tab</a>
      </header>
      <iframe src={CHATBOT_URL} title="FIRST Tech Challenge Competition Manual chatbot" allow="clipboard-write" referrerPolicy="no-referrer" />
    </main>
  );
}
