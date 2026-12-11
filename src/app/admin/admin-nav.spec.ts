import { ADMIN_NAV, ADMIN_NAV_GROUPS, visibleAdminNav } from './admin-nav';

describe('admin-nav', () => {
  it('has fourteen unique route keys', () => {
    const keys = ADMIN_NAV.map(item => item.key);
    expect(keys.length).toBe(14);
    expect(new Set(keys).size).toBe(14);
  });

  it('every path starts with /admin/', () => {
    ADMIN_NAV.forEach(item => expect(item.path.startsWith('/admin/')).toBe(true));
  });

  it('places Photos first in the Content group', () => {
    expect(ADMIN_NAV.find(item => item.group === 'Content')?.key).toBe('photos');
  });

  it('groups appear in ADMIN_NAV_GROUPS order', () => {
    const order = ADMIN_NAV.map(item => item.group);
    const unique = order.filter((group, i) => order.indexOf(group) === i);
    expect(unique).toEqual(ADMIN_NAV_GROUPS);
  });

  it('the retired contacts entry is gone and expressions sits in Content', () => {
    expect(ADMIN_NAV.some(item => (item.key as string) === 'contacts')).toBe(false);
    const expressions = ADMIN_NAV.find(item => item.key === 'expressions');
    expect(expressions?.group).toBe('Content');
    expect(expressions?.path).toBe('/admin/expressions');
    expect(expressions?.superOnly).toBeUndefined();
  });

  it('lists the media content entries in order', () => {
    const contentKeys = ADMIN_NAV.filter(item => item.group === 'Content').map(item => item.key);
    expect(contentKeys).toEqual(['photos', 'video', 'audio', 'expressions', 'songs', 'familyExplorer', 'uploads']);
  });

  it('shows calendars in legacy mode and hides super-only items when no flags are loaded', () => {
    const keys = visibleAdminNav(undefined).map(item => item.key);
    expect(keys).toContain('photos');
    expect(keys).toContain('video');
    expect(keys).toContain('audio');
    expect(keys).toContain('calendars');
    expect(keys).not.toContain('users');
    expect(keys).not.toContain('familyExplorer');
    expect(keys.length).toBe(8);
  });

  it('shows calendars in legacy mode (dynamic off) and hides them when dynamic is on', () => {
    const member = { roles: { super: false } };
    const legacy = visibleAdminNav({
      dynamicCalendarPrinter: { enabled: false },
    }, member).map(item => item.key);
    expect(legacy).toContain('calendars');
    expect(legacy.length).toBe(8);

    const dynamic = visibleAdminNav({
      dynamicCalendarPrinter: { enabled: true },
    }, member).map(item => item.key);
    expect(dynamic).not.toContain('calendars');
    expect(dynamic.length).toBe(7);
  });

  it('shows all fourteen items to a super when no flags are loaded', () => {
    const keys = visibleAdminNav(undefined, { roles: { super: true } }).map(item => item.key);
    expect(keys.length).toBe(14);
  });

  it('orders the System group keys', () => {
    const systemKeys = ADMIN_NAV.filter(item => item.group === 'System').map(item => item.key);
    expect(systemKeys).toEqual(['support', 'users', 'analytics', 'features']);
  });

  it('orders People before Families', () => {
    const keys = ADMIN_NAV.map(item => item.key);
    expect(keys.indexOf('people')).toBeLessThan(keys.indexOf('families'));
  });

  it('ends the Content group with User Uploads', () => {
    const content = ADMIN_NAV.filter(item => item.group === 'Content');
    expect(content[content.length - 1].key).toBe('uploads');
    expect(content[content.length - 1].label).toBe('User Uploads');
  });
});
