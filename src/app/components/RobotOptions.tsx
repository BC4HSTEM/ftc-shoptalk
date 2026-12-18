import { mentorRobots, teamRobots, type RobotRef } from '../../shared/robots';

/** <option>s for a robot <select>: the team's robots first, then mentor bots grouped under "Mentor code". */
export function RobotOptions({ robots, suffix = '' }: { robots: readonly (RobotRef & { name: string })[]; suffix?: string }) {
  const mentors = mentorRobots(robots);
  return (
    <>
      {teamRobots(robots).map((r) => <option key={r.id} value={r.id}>{r.name}{suffix}</option>)}
      {mentors.length > 0 && (
        <optgroup label="Mentor code">
          {mentors.map((r) => <option key={r.id} value={r.id}>{r.name}{suffix}</option>)}
        </optgroup>
      )}
    </>
  );
}
