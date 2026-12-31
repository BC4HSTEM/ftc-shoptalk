import type { TeamSummary } from '../api';

/** A team's logo (if it has one), name and program, e.g. on the team picker and the home screen. */
export function TeamBadge({ team, small }: { team: Pick<TeamSummary, 'name' | 'number' | 'program' | 'logo' | 'colors'>; small?: boolean }) {
  return (
    <span className={small ? 'team-badge small' : 'team-badge'}>
      {team.logo ? (
        <img src={team.logo} alt="" />
      ) : (
        <span className="team-initial" style={team.colors ? { background: team.colors.primary } : undefined} aria-hidden>
          {team.name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      <span className="team-words">
        <strong>{team.name}</strong>
        <span>
          {team.program}
          {team.number ? ` #${team.number}` : ''}
        </span>
      </span>
    </span>
  );
}
