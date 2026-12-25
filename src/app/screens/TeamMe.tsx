import { useEffect, useState } from 'react';
import {
  errorText,
  memberAddItem,
  memberEditItem,
  memberMe,
  memberRemoveItem,
  memberRemovePhoto,
  memberSave,
  memberUploadPhoto,
  type Me,
  type MemberItem,
  type MemberProfile,
} from '../api';
import { downscalePhoto } from '../media';
import { navigate } from '../router';
import { SeasonsPicker } from '../components/SeasonsPicker';

/** /team/me: a team member edits their own profile while their personal PIN is on. */
export function TeamMe({ me }: { me: Me }) {
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me.person) memberMe().then(setProfile, (e) => setError(errorText(e)));
  }, [me.person]);

  if (!me.person) {
    return (
      <main className="alumni">
        <button className="link" onClick={() => navigate('/team')}>‹ Our team</button>
        <h1>My profile</h1>
        <p>Type your own PIN first, so ShopTalk knows whose profile this is.</p>
        <button onClick={() => navigate(`/unlock?back=${encodeURIComponent('/team/me')}`)}>Type my PIN</button>
      </main>
    );
  }
  if (!profile) return <main className="center">{error ?? 'Loading…'}</main>;

  const run = async (action: () => Promise<{ profile: MemberProfile }>) => {
    setError(null);
    try {
      setProfile((await action()).profile);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/team')}>‹ Our team</button>
      <h1>{profile.name}'s profile</h1>
      <p className="hint small">Your name comes from the team roster; ask a mentor to change it. Everything here is optional.</p>
      {profile.status === 'pending' && <p className="note">A mentor will look at your profile before the team sees it. You can keep adding to it.</p>}
      {profile.status === 'hidden' && <p className="note">A mentor has hidden your profile for now. Ask them if you're not sure why.</p>}
      {error && <p className="error">{error}</p>}

      <Picture profile={profile} run={run} />
      <About profile={profile} save={(patch) => run(() => memberSave(patch))} />
      <Interests items={profile.items} run={run} />

      <p className="note">
        Please keep it to first names, and leave out your school, address, phone or social media: the team sees this page.
      </p>
    </main>
  );
}

type Run = (a: () => Promise<{ profile: MemberProfile }>) => Promise<boolean>;

function Picture({ profile, run }: { profile: MemberProfile; run: Run }) {
  const [busy, setBusy] = useState(false);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    await run(async () => memberUploadPhoto(await downscalePhoto(file, 800, 0.85)));
    setBusy(false);
  }
  return (
    <section className="alumni-photo-form">
      <h2 className="label">Your picture</h2>
      {profile.photo ? <img className="alumni-photo" src={profile.photo} alt="Your picture" /> : <p className="hint">No picture yet.</p>}
      {profile.photo && !profile.photoOk && <p className="hint small">A mentor will look at this picture before the team sees it.</p>}
      <label className="secondary file-button">
        {busy ? 'Uploading…' : profile.photo ? 'Change picture' : 'Add a picture'}
        <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => void pick(e.target.files?.[0]).then(() => (e.target.value = ''))} />
      </label>
      {profile.photo && <button className="link" onClick={() => confirm('Take your picture off?') && void run(memberRemovePhoto)}>Remove picture</button>}
    </section>
  );
}

function About({ profile, save }: { profile: MemberProfile; save: (p: Partial<MemberProfile>) => Promise<boolean> }) {
  const [teamRole, setTeamRole] = useState(profile.teamRole ?? '');
  const [seasons, setSeasons] = useState<string[]>(profile.seasons);
  const [fllYears, setFllYears] = useState(profile.fllYears ?? '');
  const [futurePlans, setFuturePlans] = useState(profile.futurePlans ?? '');
  const [saved, setSaved] = useState(false);
  const changed = <T,>(set: (v: T) => void) => (v: T) => (set(v), setSaved(false));
  const sameSeasons = seasons.length === profile.seasons.length && seasons.every((s) => profile.seasons.includes(s));
  const dirty = teamRole !== (profile.teamRole ?? '') || !sameSeasons || fllYears !== (profile.fllYears ?? '') || futurePlans !== (profile.futurePlans ?? '');
  return (
    <form
      className="alumni-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ teamRole, seasons, fllYears, futurePlans }).then(setSaved);
      }}
    >
      <h2 className="label">About you</h2>
      <label>
        What you do on the team
        <input value={teamRole} onChange={(e) => changed(setTeamRole)(e.target.value)} maxLength={200} placeholder="e.g. Driver, CAD, outreach" />
      </label>
      <SeasonsPicker value={seasons} onChange={changed(setSeasons)} legend="FTC seasons you've been on the team" />
      <label>
        Years in FIRST LEGO League <span className="hint">(if you did FLL)</span>
        <input value={fllYears} onChange={(e) => changed(setFllYears)(e.target.value)} maxLength={40} placeholder="e.g. 2021-2023" />
      </label>
      <label>
        Future plans
        <textarea rows={2} value={futurePlans} onChange={(e) => changed(setFuturePlans)(e.target.value)} maxLength={500} placeholder="e.g. study engineering, build drones, be a pilot" />
      </label>
      <button type="submit" disabled={!dirty}>Save</button>
      {saved && !dirty && <span className="hint"> Saved.</span>}
    </form>
  );
}

function Interests({ items, run }: { items: MemberItem[]; run: Run }) {
  const [open, setOpen] = useState<null | 'new' | number>(null);
  return (
    <section className="alumni-kind">
      <h2 className="label">Interests and hobbies</h2>
      <ul>
        {items.map((i) =>
          open === i.id ? (
            <li key={i.id}>
              <ItemForm start={i} onCancel={() => setOpen(null)} onSave={(f) => run(() => memberEditItem(i.id, f)).then((ok) => ok && setOpen(null))} />
            </li>
          ) : (
            <li key={i.id}>
              <strong>{i.title}</strong>
              {i.detail && <> · {i.detail}</>}
              <button className="link" onClick={() => setOpen(i.id)}>Edit</button>
              <button className="link" onClick={() => confirm(`Remove “${i.title}”?`) && void run(() => memberRemoveItem(i.id))}>Remove</button>
            </li>
          ),
        )}
      </ul>
      {open === 'new' ? (
        <ItemForm start={{ title: '', detail: null }} onCancel={() => setOpen(null)} onSave={(f) => run(() => memberAddItem(f)).then((ok) => ok && setOpen(null))} />
      ) : (
        <button className="secondary" onClick={() => setOpen('new')}>+ Add {items.length ? 'another' : 'an'} interest</button>
      )}
    </section>
  );
}

function ItemForm({ start, onSave, onCancel }: { start: { title: string; detail: string | null }; onSave: (f: { title: string; detail: string | null }) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(start.title);
  const [detail, setDetail] = useState(start.detail ?? '');
  return (
    <form
      className="alumni-item-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ title, detail: detail || null });
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Drums, chess, soccer" />
      <input value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={500} placeholder="More about it (optional)" />
      <button type="submit" disabled={!title.trim()}>Save</button> <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
    </form>
  );
}
