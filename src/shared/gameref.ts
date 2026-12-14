/**
 * Game quick reference: short summaries, in the team's own words, of what students look up most, each
 * linked to the manual section it comes from and the version it was written from. When Game Watch sees a
 * newer version of a source section, the app marks that card "check the manual". Summaries never replace
 * the manual: the official answer is always the linked section, or FIRST's Q&A.
 */

export interface RefSource {
  /** Game Watch path of the section, e.g. /ftc/game/manual-10. */
  path: string;
  label: string;
  /** The section's version when this card was written, as Game Watch shows it (e.g. "TU10"). */
  version: string;
}
export interface RefCard {
  id: string;
  title: string;
  /** Plain lines; a line may be a table row written as "label | value". */
  lines: string[];
  sources: RefSource[];
}
export interface GameReference {
  season: string;
  game: string;
  /** Manual edition the cards were checked against. */
  checkedAgainst: string;
  cards: RefCard[];
}

const S8: RefSource = { path: '/ftc/game/manual-08', label: 'Section 8: Game Overview', version: 'V1' };
const S9: RefSource = { path: '/ftc/game/manual-09', label: 'Section 9: ARENA', version: 'TU06' };
const S10: RefSource = { path: '/ftc/game/manual-10', label: 'Section 10: Game Details', version: 'TU10' };
const S11: RefSource = { path: '/ftc/game/manual-11', label: 'Section 11: Game Rules', version: 'TU13' };
const S12: RefSource = { path: '/ftc/game/manual-12', label: 'Section 12: ROBOT Construction Rules', version: 'TU08' };

export const GAME_REFERENCES: GameReference[] = [
  {
    season: '2026-2027',
    game: 'BIOBUZZ',
    checkedAgainst: 'Competition Manual TU13 (Dec 10, 2026)',
    cards: [
      {
        id: 'match',
        title: 'A match at a glance',
        lines: [
          'Two alliances of two teams. 30 s AUTO, an 8 s transition, then 2:00 TELEOP.',
          'Collect POLLEN (yellow) and your NECTAR (red or blue) and LAUNCH them into the upward CELL of your HIVE until it TIPS.',
          'Each TIP lets your human player enter 1 of the 5 NECTAR waiting in your alliance area.',
          'With 1:00 left: all remaining NECTAR can enter, and FLOWER scoring opens.',
          'Finish by owning FLOWERS (your NECTAR on top) and parking in your LOADING ZONE.',
        ],
        sources: [S8, S10],
      },
      {
        id: 'points',
        title: 'How to score',
        lines: [
          'LEAVE (off the wall in AUTO) | 3 (AUTO only)',
          'PARK (partly in LOADING ZONE) | 5 in AUTO, 5 at the end',
          'HIVE TIP | 20 (AUTO or TELEOP)',
          'POLLEN or NECTAR left in an upward CELL at the end | 2 each',
          'Bottom NECTAR bonus (lowest NECTAR in a FLOWER is yours) | 5 per FLOWER',
          'Each POLLEN or NECTAR in a FLOWER you own | 2',
          'Each POLLEN or NECTAR in your GARDEN | 1',
          'Only launching into the upward CELL counts as a TIP. A TIP finished before TELEOP starts counts as AUTO.',
        ],
        sources: [S10],
      },
      {
        id: 'rp',
        title: 'Ranking points',
        lines: [
          'WIN | 3 RP',
          'TIE | 1 RP',
          'SWARM | LEAVE + PARK points of 16 or more: 1 RP',
          'POLLINATOR 1 | 4 or more TIPS: 1 RP',
          'POLLINATOR 2 | 7 or more TIPS: 1 RP',
          'Thresholds above are for regular events. Regional and World Championship thresholds come in Team Updates.',
        ],
        sources: [S10],
      },
      {
        id: 'start',
        title: 'Starting position',
        lines: [
          'On your own side: columns A–C for red, D–F for blue, fully inside the field.',
          'Touching the perimeter wall. Not touching a FLOWER, and not in the LOADING ZONE.',
          'Inside the 18 in cube (STARTING CONFIGURATION), and touching exactly 4 pre-load POLLEN.',
          'Not attached to any field element, and fully motionless once the OpMode has initialized.',
        ],
        sources: [S10, S11, S12],
      },
      {
        id: 'sizes',
        title: 'Element sizes and heights',
        lines: [
          'POLLEN | 2.8 in (7.1 cm) yellow balls, 40 per match',
          'NECTAR | 3.6 in (9.1 cm) red and blue balls, 8 of each',
          'HIVE pivot | 43.95 in (111.65 cm) above the tiles',
          'CELL opening | 20 in wide × 14 in tall × 12 in deep; the two CELLS are 18.8 in apart',
          'FLOWER top opening | 4 in (10.15 cm) across, 21.5 in (54.6 cm) above the tiles',
          'FLOWER retrieval opening | 3.55 in tall × 3.57 in deep, at the bottom',
          'HIVE frame | 49.46 in wide × 38.95 in deep at the base',
          'LOADING ZONE | about 23 × 11 in',
          'GARDEN | a 23 × 2 in strip, in opposite corners',
          'AprilTags | 3.25 in squares; a cluster of 4 under each CELL',
          'Balls are not perfectly round and vary in size: design for it.',
        ],
        sources: [S9],
      },
      {
        id: 'setup',
        title: 'How the field is set up',
        lines: [
          'POLLEN: 4 in each of the 4 FLOWERS, 4 in each GARDEN, 4 pre-loaded on each robot.',
          'NECTAR: 3 in each upward CELL, 5 in each alliance area.',
          'Each HIVE starts with the CELL that points at a FLOWER tilted down.',
        ],
        sources: [S10],
      },
      {
        id: 'robot',
        title: 'Robot limits and rules that bite',
        lines: [
          'Start inside 18 × 18 × 18 in. Expand to at most 18 × 24 in and 29 in tall, limited by hardware, not software.',
          'No weight limit. Never deliberately drop parts.',
          'Control at most 4 SCORING ELEMENTS at a time (G407).',
          'Never control the opponent’s NECTAR (G408).',
          'Don’t catch balls falling from a TIPPED HIVE before they touch something else (G409).',
          'NECTAR goes into FLOWERS only in the last 60 s (G410).',
          'Don’t keep the other alliance away from more than 8 elements (G411).',
        ],
        sources: [S11, S12],
      },
    ],
  },
];

export const referenceFor = (season: string) => GAME_REFERENCES.find((r) => r.season === season) ?? null;

/** Cards whose source sections Game Watch now shows at another version: "check the manual". */
export function staleSources(card: RefCard, documents: { path: string; version: string }[]): { source: RefSource; now: string }[] {
  const current = new Map(documents.map((d) => [d.path, d.version]));
  return card.sources.flatMap((s) => {
    const now = current.get(s.path);
    return now && now !== s.version ? [{ source: s, now }] : [];
  });
}
