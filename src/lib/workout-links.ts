const SECTIONS: Record<string, string> = { history: '/history', plans: '/plans', exercises: '/exercises' };

/** Where a section of the former Workouts screen lives now. Null for Today, which is still /fitness. */
export function workoutSectionPath(section: string | null | undefined, date?: string | null) {
  const path = section ? SECTIONS[section] : undefined;
  if (!path) return null;
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && path !== '/plans' ? `${path}?date=${date}` : path;
}

/** The same for a whole link, as pinned shortcuts and older widgets still send it. */
export function redirectWorkoutLink(link: string) {
  const url = new URL(link, 'fitty://app/');
  const page = [url.hostname, url.pathname.replace(/^\/+|\/+$/g, '')].filter((part) => part && part !== 'app').join('/');
  return page === 'fitness' ? workoutSectionPath(url.searchParams.get('section'), url.searchParams.get('date')) : null;
}
