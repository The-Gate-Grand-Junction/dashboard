/**
 * What was done on the website each month, in words for the client. The
 * "From Eric" card shows the newest month, and each monthly report shows its
 * own. Add to the month's list as work goes live and change `updated`; start a
 * new entry when the month changes.
 *
 * The client reads this, and the repo is public: no internal notes here.
 */
export interface MaintenanceNote {
  /** YYYY-MM */
  month: string;
  /** YYYY-MM-DD, the day this entry last changed. */
  updated: string;
  done: string[];
  /** What comes next, or what would help. No maintenance date: the card shows it from the calendar. */
  next?: string;
}

export const maintenanceNotes: MaintenanceNote[] = [
  {
    month: '2026-12',
    updated: '2026-12-17',
    done: [
      'Your website loads faster on phones, and pages no longer jump as they load.',
      'Links you share now show a picture with your logo.',
      'Each of Our Core Values has an icon on the About page.',
      'Your nonprofit details are on every page.',
      "Fixed the problem that kept Mona's About page edit from showing.",
      'The privacy policy now mentions the map on your Contact page.',
      'Upgraded the Studio, where you edit your content, and tightened security.',
    ],
    next: 'Three things from you would help most: your regular meeting times, a few photos of the space, and details on parking and accessibility. Please also read through the privacy policy, terms and accessibility pages and tell me about anything that needs changing.',
  },
];

/** One month's note, for its report. */
export const noteForMonth = (month: string) => maintenanceNotes.find((n) => n.month === month) ?? null;

/** The newest note that isn't for a month still ahead. */
export function latestNote(today = new Date()): MaintenanceNote | null {
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  return maintenanceNotes
    .filter((n) => n.month <= current)
    .reduce<MaintenanceNote | null>((a, b) => (!a || b.month > a.month ? b : a), null);
}
