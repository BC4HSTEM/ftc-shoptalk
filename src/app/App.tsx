import { useCallback, useEffect, useState } from 'react';
import { fetchConfig, fetchMe, type Me, type PublicConfig } from './api';
import { setSpeechModel, startAutoFlush } from './queue';
import { navigate, usePath } from './router';
import { resolveRobotId } from '../shared/robots';
import { AdminQr } from './screens/AdminQr';
import { AdminRoster } from './screens/AdminRoster';
import { Capture } from './screens/Capture';
import { Home } from './screens/Home';
import { Join } from './screens/Join';
import { Listen } from './screens/Listen';
import { MechanismDetails } from './screens/MechanismDetails';
import { MentorUnlock } from './screens/MentorUnlock';
import { PersonSignIn } from './screens/PersonSignIn';
import { Measure } from './screens/Measure';
import { NewEntry } from './screens/NewEntry';
import { Notebook } from './screens/Notebook';
import { Today } from './screens/Today';
import { Game } from './screens/Game';
import { GameReference } from './screens/GameReference';
import { GameAsk } from './screens/GameAsk';
import { Quests } from './screens/Quests';
import { QuestNew } from './screens/QuestNew';
import { QuestDetail } from './screens/QuestDetail';
import { Alumni } from './screens/Alumni';
import { AlumniBoard } from './screens/AlumniBoard';
import { AdminAlumni } from './screens/AdminAlumni';
import { Team } from './screens/Team';
import { Points } from './screens/Points';
import { TeamMe } from './screens/TeamMe';
import { AdminMembers } from './screens/AdminMembers';
import { AdminTeams } from './screens/AdminTeams';

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = usePath();

  const refreshMe = useCallback(() => fetchMe().then(setMe), []);
  const loadConfig = useCallback(
    () =>
      fetchConfig().then((c) => {
        if (c.speechModel) setSpeechModel(c.speechModel);
        setConfig(c);
        // The team's own colours, beside the ShopTalk look (styles.css uses them for accents).
        const root = document.documentElement.style;
        if (c.team.colors) (root.setProperty('--team-primary', c.team.colors.primary), root.setProperty('--team-accent', c.team.colors.accent));
        else (root.removeProperty('--team-primary'), root.removeProperty('--team-accent'));
      }, (e: Error) => setError(e.message)),
    [],
  );
  /** After joining or switching team: this device now works on another team's settings and roster. */
  const teamChanged = useCallback(() => void Promise.all([loadConfig(), refreshMe()]).then(() => navigate('/')), [loadConfig, refreshMe]);

  useEffect(() => {
    void loadConfig().then(() => startAutoFlush());
    void refreshMe();
  }, [loadConfig, refreshMe]);

  if (error) return <main className="center">Could not load team config: {error}</main>;
  if (!config || !me) return <main className="center">Loading…</main>;
  const [first, rawSecond, third] = path;
  // Alumni don't join the team (docs/alumni.md): /alumni lists them, /alumni/me is where an alumnus adds or edits their
  // own entry with the alumni code or their PIN. /alumni/board is the old address of the list.
  if (first === 'alumni') return rawSecond === 'me' ? <Alumni config={config} /> : <AlumniBoard config={config} teamPhone={me.joined} />;
  if (!me.joined) return <Join config={config} onJoined={teamChanged} />;

  // An old robot id (a robot's alias, e.g. "mentors" on a printed QR label) opens the robot it now means.
  const second = rawSecond && first !== 'admin' && first !== 'game' && first !== 'quests' ? (resolveRobotId(rawSecond, config.robots) ?? rawSecond) : rawSecond;
  if (first === 'capture' && second) return <Capture config={config} robotId={second} subsystemId={third} />;
  if (first === 'today') return <Today config={config} />;
  if (first === 'points') return <Points config={config} me={me} />;
  // Team member profiles (docs/team.md): /team for the team, /team/me to edit your own with your PIN.
  if (first === 'team') return rawSecond === 'me' ? <TeamMe me={me} /> : <Team config={config} me={me} />;
  if (first === 'game') return second === 'reference' ? <GameReference config={config} /> : second === 'ask' ? <GameAsk /> : <Game config={config} me={me} />;
  if (first === 'new') return <NewEntry config={config} />;
  if (first === 'measure') return <Measure config={config} robotId={second} subsystemId={third} />;
  if (first === 'notebook') return second ? <MechanismDetails config={config} robotId={second} /> : <Notebook config={config} me={me} />;
  if (first === 'quests') {
    const onMeChanged = () => void refreshMe();
    if (second === 'new') return <QuestNew config={config} me={me} onMeChanged={onMeChanged} />;
    if (second && /^\d+$/.test(second)) return <QuestDetail id={Number(second)} config={config} me={me} onMeChanged={onMeChanged} />;
    return <Quests config={config} me={me} onMeChanged={onMeChanged} />;
  }
  // A student taps their name and types their PIN (signs them in; may open some areas). Mentors can use the mentor PIN.
  // ?back=/quests/3 returns there afterwards (only paths on this site).
  if (first === 'unlock') {
    const back = new URLSearchParams(location.search).get('back');
    const to = back && back.startsWith('/') && !back.startsWith('//') ? back : '/notebook';
    return <PersonSignIn onSignedIn={() => void refreshMe().then(() => navigate(to))} />;
  }
  if (first === 'admin') {
    if (me.role !== 'mentor') return <MentorUnlock onUnlocked={() => void refreshMe()} />;
    // Teams and alumni belong to the whole program: a team mentor unlocks them with the mentor PIN.
    if ((second === 'teams' || second === 'alumni') && !me.admin) return <MentorUnlock onUnlocked={() => void refreshMe()} />;
    if (second === 'qr') return <AdminQr config={config} />;
    if (second === 'roster') return <AdminRoster onLocked={() => void refreshMe()} />;
    if (second === 'listen') return <Listen />;
    if (second === 'alumni') return <AdminAlumni />;
    if (second === 'members') return <AdminMembers />;
    if (second === 'teams') return <AdminTeams me={me} onSwitched={teamChanged} />;
  }
  return <Home config={config} me={me} />;
}
