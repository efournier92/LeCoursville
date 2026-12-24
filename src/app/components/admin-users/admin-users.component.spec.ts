import { readFileSync } from 'node:fs';

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EventEmitter } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminService } from 'src/app/services/admin.service';
import { AuthService } from 'src/app/services/auth.service';
import { User } from 'src/app/models/user';
import { UserEditComponent } from 'src/app/components/user-edit/user-edit.component';
import { AdminUsersComponent } from './admin-users.component';

const makeUser = (id: number, name: string): User => ({
  id: `user-${id}`,
  name,
  email: `user${id}@example.com`,
  roles: { user: true, admin: false, super: false },
  dateRegistered: new Date(2024, 0, id),
  dateLastActive: new Date(2024, 1, id),
});

const roleScss = readFileSync('src/app/components/admin-users/admin-users.component.scss', 'utf-8');
const tokensScss = readFileSync('src/styles.scss', 'utf-8');

describe('AdminUsersComponent', () => {
  let component: AdminUsersComponent;
  let fixture: ComponentFixture<AdminUsersComponent>;
  let usersSource: BehaviorSubject<unknown>;
  let adminService: {
    allUsersObservable: unknown;
  };
  let dialog: { open: ReturnType<typeof vi.fn> };
  let dialogRef: {
    componentRef: { setInput: ReturnType<typeof vi.fn> };
    componentInstance: {
      userSavedEvent: EventEmitter<void>;
      cancelEditClickedEvent: EventEmitter<void>;
    };
    close: ReturnType<typeof vi.fn>;
    afterClosed: () => Subject<unknown>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let queryParams: Record<string, string>;

  const users = [
    makeUser(1, 'Ada Lovelace'),
    makeUser(2, 'Grace Hopper'),
    makeUser(3, 'Alan Turing'),
  ];

  beforeEach(async () => {
    usersSource = new BehaviorSubject<unknown>({});
    queryParams = {};
    adminService = {
      allUsersObservable: usersSource.asObservable(),
    };
    dialogRef = {
      componentRef: { setInput: vi.fn() },
      componentInstance: {
        userSavedEvent: new EventEmitter<void>(),
        cancelEditClickedEvent: new EventEmitter<void>(),
      },
      close: vi.fn(),
      afterClosed: () => new Subject<unknown>(),
    };
    dialog = { open: vi.fn(() => dialogRef) };
    router = { navigate: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        { provide: AdminService, useValue: adminService },
        {
          provide: AuthService,
          useValue: { userObservable: of({}), isUserAdmin: () => true },
        },
        { provide: MatDialog, useValue: dialog },
        { provide: Router, useValue: router },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: (key: string) => queryParams[key] ?? null } } },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUsersComponent);
    component = fixture.componentInstance;
  });

  const settle = (nextUsers: unknown) => {
    usersSource.next(nextUsers);
    fixture.detectChanges();
  };

  it('shows a skeleton until the user list resolves, then the table', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.admin-skeleton-rows')).toBeTruthy();

    settle(users);

    expect(fixture.nativeElement.querySelector('.admin-skeleton-rows')).toBeFalsy();
    expect(fixture.nativeElement.querySelectorAll('.admin-table tbody tr')).toHaveLength(3);
    expect(component.showingRange).toBe('Showing 1-3 of 3');
  });

  it('renders the contract columns and compact role badges', () => {
    fixture.detectChanges();
    settle(users);

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-table thead th'),
    ).map((cell: Element) => cell.textContent?.trim());
    expect(headers).toEqual(['Name', 'Email', 'Last Active', 'Registered', 'Roles', '']);

    const lastActive = fixture.nativeElement.querySelector('td[data-label="Last Active"]') as HTMLElement;
    expect(lastActive.textContent?.trim()).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);

    const registered = fixture.nativeElement.querySelector('td[data-label="Registered"]') as HTMLElement;
    expect(registered.textContent?.trim()).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);

    const admin = { ...users[0], roles: { user: true, admin: true, super: true } };
    expect(component.userRoles(admin)).toEqual(['Member', 'Content Admin', 'Super']);
  });

  it('renders the expected badge class for member, admin, super, and admin plus super', () => {
    fixture.detectChanges();
    settle([
      { ...makeUser(1, 'Member Only'), roles: { user: true, admin: false, super: false } },
      { ...makeUser(2, 'Admin Only'), roles: { user: true, admin: true, super: false } },
      { ...makeUser(3, 'Super Only'), roles: { user: true, admin: false, super: true } },
      { ...makeUser(4, 'Admin And Super'), roles: { user: true, admin: true, super: true } },
    ]);

    const rowBadges = (name: string) =>
      (Array.from(fixture.nativeElement.querySelectorAll('.admin-table tbody tr')) as HTMLElement[])
        .find(row => row.textContent?.includes(name))!
        .querySelectorAll<HTMLElement>('.role-badge');

    const labels = (name: string) =>
      Array.from(rowBadges(name)).map(badge => ({
        text: badge.textContent?.trim(),
        className: badge.className,
      }));

    expect(labels('Member Only')).toEqual([
      { text: 'Member', className: 'role-badge role-badge-member' },
    ]);
    expect(labels('Admin Only')).toEqual([
      { text: 'Member', className: 'role-badge role-badge-member' },
      { text: 'Content Admin', className: 'role-badge role-badge-admin' },
    ]);
    expect(labels('Super Only')).toEqual([
      { text: 'Member', className: 'role-badge role-badge-member' },
      { text: 'Super', className: 'role-badge role-badge-super' },
    ]);
    expect(labels('Admin And Super')).toEqual([
      { text: 'Member', className: 'role-badge role-badge-member' },
      { text: 'Content Admin', className: 'role-badge role-badge-admin' },
      { text: 'Super', className: 'role-badge role-badge-super' },
    ]);
  });

  it('paints each badge from its declared token pair, with no undefined accent token', () => {
    fixture.detectChanges();
    settle([
      { ...makeUser(1, 'Member Only'), roles: { user: true, admin: false, super: false } },
      { ...makeUser(2, 'Admin Only'), roles: { user: true, admin: true, super: false } },
      { ...makeUser(3, 'Super Only'), roles: { user: true, admin: false, super: true } },
    ]);

    // JSDOM leaves a custom-property reference in the computed value instead of
    // substituting it, so this asserts the token the cascade actually binds.
    const badgeStyle = (rowName: string, role: string) => {
      const row = (Array.from(fixture.nativeElement.querySelectorAll('.admin-table tbody tr')) as HTMLElement[])
        .find(candidate => candidate.textContent?.includes(rowName))!;
      const badge = (Array.from(row.querySelectorAll<HTMLElement>('.role-badge')))
        .find(candidate => candidate.textContent?.trim() === role)!;
      const style = getComputedStyle(badge);
      return { background: style.backgroundColor, color: style.color };
    };

    expect(badgeStyle('Member Only', 'Member')).toEqual({
      background: 'var(--role-member-bg)',
      color: 'var(--role-member-fg)',
    });
    expect(badgeStyle('Admin Only', 'Content Admin')).toEqual({
      background: 'var(--role-admin-bg)',
      color: 'var(--role-admin-fg)',
    });
    expect(badgeStyle('Super Only', 'Super')).toEqual({
      background: 'var(--role-super-bg)',
      color: 'var(--role-super-fg)',
    });

    // Every token the badge rules reference must be one of the declared role
    // pairs, so an undefined token cannot come back as a silent fallback.
    const badgeRules = roleScss.slice(roleScss.indexOf('.role-badge'), roleScss.indexOf('.users-pagination'));
    const referenced = Array.from(
      badgeRules.matchAll(/var\((--[\w-]+)/g),
      match => match[1],
    );
    expect([...new Set(referenced)].sort()).toEqual([
      '--radius-sm', // role badges: spec section 4 locks radius-sm (C-20261031-12)
      '--role-admin-bg',
      '--role-admin-fg',
      '--role-member-bg',
      '--role-member-fg',
      '--role-super-bg',
      '--role-super-fg',
    ]);
    for (const declaration of [
      '--role-member-bg: #EBEDF0;',
      '--role-member-fg: #37474F;',
      '--role-admin-bg: #DCEFE3;',
      '--role-admin-fg: #123726;',
      '--role-super-bg: #27744A;',
      '--role-super-fg: #FFFFFF;',
    ]) {
      expect(tokensScss).toContain(declaration);
    }
  });

  it('renders the empty state when there are no users', () => {
    fixture.detectChanges();
    settle([]);

    expect(component.state).toBe('ready');
    expect(fixture.nativeElement.querySelector('app-no-results-message')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('.admin-table tbody tr')).toHaveLength(0);
  });

  it('resets to page 1 when the filter changes and paginates 10 at a time', () => {
    const many = Array.from({ length: 12 }, (_, i) => makeUser(i + 1, `Person ${i + 1}`));
    fixture.detectChanges();
    settle(many);

    expect(component.pageIndex).toBe(1);
    expect(component.filteredTotal).toBe(12);
    expect(component.displayedUsers).toHaveLength(10);

    component.nextPage();
    fixture.detectChanges();
    expect(component.pageIndex).toBe(2);
    expect(component.displayedUsers).toHaveLength(2);

    component.onFilterQueryChange('Person 2');
    fixture.detectChanges();
    expect(component.pageIndex).toBe(1);
    expect(component.filteredTotal).toBe(1);
    expect(component.displayedUsers[0].name).toBe('Person 2');
  });

  it('restores search, sort, and page from query params', () => {
    queryParams = { q: 'Person', sort: 'name', dir: 'ASC', page: '2' };
    fixture = TestBed.createComponent(AdminUsersComponent);
    component = fixture.componentInstance;
    const many = Array.from({ length: 12 }, (_, i) => makeUser(i + 1, `Person ${i + 1}`));

    usersSource.next(many);
    fixture.detectChanges();

    expect(component.sortSettings.activeFilterQuery).toBe('Person');
    expect(component.sortSettings.activeSortProperty.key).toBe('name');
    expect(component.isSortDescending()).toBe(false);
    expect(component.pageIndex).toBe(2);
  });

  it('persists search, sort, and page changes to query params', () => {
    const many = Array.from({ length: 12 }, (_, i) => makeUser(i + 1, `Person ${i + 1}`));
    fixture.detectChanges();
    settle(many);

    component.onFilterQueryChange('Person');
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ q: 'Person', page: null }),
    }));

    component.sortByName();
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ sort: 'name', dir: null }),
    }));

    component.nextPage();
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ page: 2 }),
    }));
  });

  it('opens the editor dialog with the row user and closes on save or cancel', () => {
    fixture.detectChanges();
    settle(users);

    component.openEditor(users[0]);

    expect(dialog.open).toHaveBeenCalledWith(
      UserEditComponent,
      expect.objectContaining({ width: '520px' }),
    );
    expect(dialogRef.componentRef.setInput).toHaveBeenCalledWith('userOnCard', users[0]);
    expect(dialogRef.componentRef.setInput).toHaveBeenCalledWith('isAdminMode', true);

    dialogRef.componentInstance.userSavedEvent.emit();
    expect(dialogRef.close).toHaveBeenCalledTimes(1);

    dialogRef.componentInstance.cancelEditClickedEvent.emit();
    expect(dialogRef.close).toHaveBeenCalledTimes(2);
  });

  it('makes each row a keyboard-focusable edit target labelled by user name', () => {
    fixture.detectChanges();
    settle(users);

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-table tbody tr'),
    ) as HTMLElement[];
    expect(rows.every(row => row.classList.contains('user-row'))).toBe(true);
    expect(rows.map(row => row.getAttribute('role'))).toEqual(['button', 'button', 'button']);
    expect(rows.map(row => row.getAttribute('tabindex'))).toEqual(['0', '0', '0']);
    expect(rows.map(row => row.getAttribute('aria-label'))).toEqual([
      'Edit Alan Turing',
      'Edit Grace Hopper',
      'Edit Ada Lovelace',
    ]);
  });

  it('opens the editor with the row user on click, Enter, and Space', () => {
    fixture.detectChanges();
    settle(users);

    const rows = fixture.nativeElement.querySelectorAll('.admin-table tbody tr') as NodeListOf<HTMLElement>;
    rows[1].click();

    expect(dialog.open).toHaveBeenCalledWith(
      UserEditComponent,
      expect.objectContaining({ width: '520px' }),
    );
    expect(dialogRef.componentRef.setInput).toHaveBeenCalledWith('userOnCard', users[1]);

    dialog.open.mockClear();
    dialogRef.componentRef.setInput.mockClear();
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(dialog.open).toHaveBeenCalledWith(
      UserEditComponent,
      expect.objectContaining({ width: '520px' }),
    );
    expect(dialogRef.componentRef.setInput).toHaveBeenCalledWith('userOnCard', users[2]);

    dialog.open.mockClear();
    dialogRef.componentRef.setInput.mockClear();
    rows[2].dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(dialog.open).toHaveBeenCalledWith(
      UserEditComponent,
      expect.objectContaining({ width: '520px' }),
    );
    expect(dialogRef.componentRef.setInput).toHaveBeenCalledWith('userOnCard', users[0]);
  });

  it('ignores row keyboard events originating in nested controls', () => {
    fixture.detectChanges();
    settle(users);

    const row = fixture.nativeElement.querySelector('.admin-table tbody tr') as HTMLElement;
    const nested = row.querySelector('td') as HTMLElement;
    nested.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('renders a trailing chevron affordance cell on every row', () => {
    fixture.detectChanges();
    settle(users);

    const opens = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-table tbody tr td.user-open'),
    ) as HTMLElement[];
    expect(opens).toHaveLength(3);
    for (const cell of opens) {
      expect(cell.getAttribute('aria-hidden')).toBe('true');
      expect(cell.querySelector('mat-icon')?.textContent?.trim()).toBe('chevron_right');
    }
  });

  it('renders the error state and retries the subscription', () => {
    const failing = throwError(() => new Error('offline'));
    adminService.allUsersObservable = failing;
    component.retry();
    fixture.detectChanges();

    expect(component.state).toBe('error');
    expect(fixture.nativeElement.querySelector('.admin-error')).toBeTruthy();

    adminService.allUsersObservable = of(users);
    component.retry();
    fixture.detectChanges();

    expect(component.state).toBe('ready');
    expect(fixture.nativeElement.querySelectorAll('.admin-table tbody tr')).toHaveLength(3);
  });
});
