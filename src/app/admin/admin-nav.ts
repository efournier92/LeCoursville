// Content routes admit any admin; super-only routes are filtered from the
// sidebar and guarded per child route. This table drives both the sidebar and
// the route paths.

export const ADMIN_ROUTE = {
  users: 'users',
  families: 'families',
  people: 'people',
  calendars: 'calendars',
  familyExplorer: 'family-explorer',
  expressions: 'expressions',
  photos: 'photos',
  video: 'video',
  audio: 'audio',
  songs: 'songs',
  uploads: 'uploads',
  support: 'support',
  analytics: 'analytics',
  features: 'features',
} as const;

export type AdminRouteKey = keyof typeof ADMIN_ROUTE;

export type AdminNavGroup = 'System' | 'People' | 'Content';

export interface AdminNavItem {
  key: AdminRouteKey;
  path: string;
  label: string;
  icon: string;
  group: AdminNavGroup;
  featureFlag?: string;
  featureFlagOff?: string;
  superOnly?: boolean;
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = ['System', 'People', 'Content'];

export const ADMIN_NAV: AdminNavItem[] = [
  { key: 'support', path: '/admin/' + ADMIN_ROUTE.support, label: 'Support', icon: 'local_hospital', group: 'System', superOnly: true },
  { key: 'users', path: '/admin/' + ADMIN_ROUTE.users, label: 'Users', icon: 'manage_accounts', group: 'System', superOnly: true },
  { key: 'analytics', path: '/admin/' + ADMIN_ROUTE.analytics, label: 'Analytics', icon: 'insights', group: 'System', superOnly: true },
  { key: 'features', path: '/admin/' + ADMIN_ROUTE.features, label: 'Features', icon: 'toggle_on', group: 'System', superOnly: true },
  { key: 'people', path: '/admin/' + ADMIN_ROUTE.people, label: 'People', icon: 'person_add', group: 'People' },
  { key: 'families', path: '/admin/' + ADMIN_ROUTE.families, label: 'Families', icon: 'groups', group: 'People' },
  { key: 'calendars', path: '/admin/' + ADMIN_ROUTE.calendars, label: 'Calendars', icon: 'calendar_month', group: 'People', featureFlagOff: 'dynamicCalendarPrinter' },
  { key: 'photos', path: '/admin/' + ADMIN_ROUTE.photos, label: 'Photos', icon: 'photo_library', group: 'Content' },
  { key: 'video', path: '/admin/' + ADMIN_ROUTE.video, label: 'Video', icon: 'video_library', group: 'Content' },
  { key: 'audio', path: '/admin/' + ADMIN_ROUTE.audio, label: 'Audio', icon: 'library_music', group: 'Content' },
  { key: 'expressions', path: '/admin/' + ADMIN_ROUTE.expressions, label: 'Expressions', icon: 'format_quote', group: 'Content' },
  { key: 'songs', path: '/admin/' + ADMIN_ROUTE.songs, label: 'Songs', icon: 'queue_music', group: 'Content' },
  { key: 'familyExplorer', path: '/admin/' + ADMIN_ROUTE.familyExplorer, label: 'Family Explorer', icon: 'account_tree', group: 'Content', superOnly: true },
  { key: 'uploads', path: '/admin/' + ADMIN_ROUTE.uploads, label: 'User Uploads', icon: 'upload_file', group: 'Content', superOnly: true },
];

export function visibleAdminNav(
  flags: Record<string, { enabled?: boolean } | undefined> | null | undefined,
  user?: { roles?: { super?: boolean } } | null,
): AdminNavItem[] {
  return ADMIN_NAV.filter(item =>
    (!item.featureFlag || flags?.[item.featureFlag]?.enabled === true)
    && (!item.featureFlagOff || flags?.[item.featureFlagOff]?.enabled !== true)
    && (!item.superOnly || user?.roles?.super === true));
}
