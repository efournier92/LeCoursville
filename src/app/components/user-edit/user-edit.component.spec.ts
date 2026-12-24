import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { User } from 'src/app/models/user';
import { AdminService } from 'src/app/services/admin.service';
import { AuthService } from 'src/app/services/auth.service';
import { ConfirmDialogService } from 'src/app/services/confirm-dialog.service';
import { RtdbService } from 'src/app/services/rtdb.service';
import { UserEditComponent } from './user-edit.component';

const makeUser = (): User => ({
  id: 'user-1',
  name: 'Ada Lovelace',
  email: 'ada@example.test',
  roles: { user: true, admin: false, super: false },
  dateRegistered: new Date(2024, 0, 1),
  dateLastActive: new Date(2024, 1, 1),
});

describe('UserEditComponent', () => {
  let component: UserEditComponent;
  let fixture: ComponentFixture<UserEditComponent>;
  let user$: BehaviorSubject<any>;
  let adminService: {
    updateUser: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
    changeUserRole: ReturnType<typeof vi.fn>;
  };
  let confirmDialog: { confirm: ReturnType<typeof vi.fn> };
  let pendingUploadsSource: BehaviorSubject<unknown>;
  let rtdb: {
    list: ReturnType<typeof vi.fn>;
    orderByChild: ReturnType<typeof vi.fn>;
    equalTo: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    user$ = new BehaviorSubject<any>({ id: 'admin-1', roles: { user: true, admin: true, super: true } });
    pendingUploadsSource = new BehaviorSubject<unknown>([]);
    adminService = {
      updateUser: vi.fn(() => Promise.resolve()),
      deleteUser: vi.fn(),
      changeUserRole: vi.fn(() => Promise.resolve()),
    };
    confirmDialog = { confirm: vi.fn(() => Promise.resolve(false)) };
    rtdb = {
      list: vi.fn(() => ({
        valueChanges: () => pendingUploadsSource.asObservable(),
      })),
      orderByChild: vi.fn((key: string) => ({ key })),
      equalTo: vi.fn((value: string) => ({ value })),
    };

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        {
          provide: AuthService,
          useValue: {
            userObservable: user$.asObservable(),
            authResolved$: new BehaviorSubject<boolean>(false).asObservable(),
            isSignedOut: () => false,
            user: { id: 'admin-1', prefs: {} },
            updateUser: vi.fn(),
          },
        },
        { provide: AdminService, useValue: adminService },
        { provide: ConfirmDialogService, useValue: confirmDialog },
        { provide: RtdbService, useValue: rtdb },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UserEditComponent);
    component = fixture.componentInstance;
    component.userOnCard = makeUser();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders Last Active and Registered in canonical format in admin mode', () => {
    component.isAdminMode = true;
    fixture.detectChanges();

    const displayValue = (label: string) => {
      const field = (Array.from(
        fixture.nativeElement.querySelectorAll('.user-edit-display-field'),
      ) as HTMLElement[]).find(
        (el) => el.querySelector('.user-edit-display-label')?.textContent?.trim() === label,
      );
      return field?.querySelector('.user-edit-display-value')?.textContent?.trim() ?? '';
    };

    expect(displayValue('Last Active')).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    expect(displayValue('Registered')).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
  });

  it('deletes a user through the confirm dialog with the name and a destructive label', async () => {
    const user = makeUser();

    await component.onDeleteUser(user);

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Delete Ada Lovelace? This cannot be undone. This also deletes their sign-in account. 0 pending uploads reference this member. Pending uploads stay in the queue after deletion.',
        destructive: true,
      }),
    );
    expect(adminService.deleteUser).not.toHaveBeenCalled();

    confirmDialog.confirm.mockResolvedValue(true);
    await component.onDeleteUser(user);

    expect(adminService.deleteUser).toHaveBeenCalledWith(user);
  });

  it('confirms a privilege change before saving and does nothing on cancel', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    user.roles.admin = true;

    await component.onSaveUser(user);

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Give Ada Lovelace content admin access?',
        destructive: false,
      }),
    );
    expect(adminService.changeUserRole).not.toHaveBeenCalled();

    confirmDialog.confirm.mockResolvedValue(true);
    await component.onSaveUser(user);

    expect(adminService.changeUserRole).toHaveBeenCalledWith('user-1', {
      user: true,
      admin: true,
      super: false,
    });
    expect(adminService.updateUser).toHaveBeenCalledWith(user);
  });

  it('discards the working copy on cancel without touching the input user', () => {
    component.formUser.name = 'Changed Name';
    component.formUser.email = 'changed@example.test';
    component.formUser.roles.admin = true;

    component.onCancelEdit();

    expect(component.userOnCard.name).toBe('Ada Lovelace');
    expect(component.userOnCard.email).toBe('ada@example.test');
    expect(component.userOnCard.roles.admin).toBe(false);
    expect(component.formUser.name).toBe('Ada Lovelace');
    expect(component.formUser.email).toBe('ada@example.test');
    expect(component.formUser.roles.admin).toBe(false);
    expect(adminService.changeUserRole).not.toHaveBeenCalled();
  });

  it('restores the working copy when a privilege confirm is declined', async () => {
    component.formUser.name = 'Changed Name';
    component.formUser.roles.admin = true;

    await component.onSaveUser(component.formUser);

    expect(confirmDialog.confirm).toHaveBeenCalled();
    expect(adminService.changeUserRole).not.toHaveBeenCalled();
    expect(adminService.updateUser).not.toHaveBeenCalled();
    expect(component.userOnCard.name).toBe('Ada Lovelace');
    expect(component.userOnCard.roles.admin).toBe(false);
    expect(component.formUser.name).toBe('Ada Lovelace');
    expect(component.formUser.roles.admin).toBe(false);
  });

  it('commits the role change through the callable exactly once', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    user.roles.admin = true;

    await component.onSaveUser(user);

    expect(adminService.changeUserRole).toHaveBeenCalledTimes(1);
    expect(adminService.changeUserRole).toHaveBeenCalledWith('user-1', {
      user: true,
      admin: true,
      super: false,
    });
    expect(adminService.updateUser).toHaveBeenCalledWith(user);
  });

  it('records a super grant with admin implied in the callable payload', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    user.roles.super = true;

    await component.onSaveUser(user);

    expect(adminService.changeUserRole).toHaveBeenCalledWith(
      'user-1',
      { user: true, admin: true, super: true },
    );
  });

  it('confirms and sends a membership revocation', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    user.roles.user = false;
    user.roles.admin = false;
    user.roles.super = false;

    await component.onSaveUser(user);

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "Send Ada Lovelace back to review? They lose member access until re-approved.",
      }),
    );
    expect(adminService.changeUserRole).toHaveBeenCalledWith('user-1', {
      user: false,
      admin: false,
      super: false,
    });
  });

  it('strips privileges when membership is revoked', async () => {
    const user = makeUser();
    user.roles.admin = true;
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    user.roles.user = false;

    await component.onSaveUser(user);

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          "Send Ada Lovelace back to review? They lose member access until re-approved. Remove content admin access from Ada Lovelace?",
      }),
    );
    expect(adminService.changeUserRole).toHaveBeenCalledWith('user-1', {
      user: false,
      admin: false,
      super: false,
    });
    expect(adminService.updateUser).toHaveBeenCalledWith(user);
  });

  it('surfaces a save failure and does not write a profile or emit saved', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    adminService.changeUserRole.mockRejectedValueOnce(new Error('write failed'));
    user.roles.admin = true;
    const saved = vi.fn();
    component.userSavedEvent.subscribe(saved);

    await component.onSaveUser(user);

    expect(component.saveError).toContain('Could not save Ada Lovelace: write failed');
    expect(adminService.updateUser).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
  });

  it('names pending uploads for the user in the delete confirmation', async () => {
    pendingUploadsSource.next([
      { uploader: { email: 'ADA@example.test' } },
      { uploader: { email: 'ada@example.test' } },
      { uploader: { email: 'someone@example.test' } },
    ]);

    await component.onDeleteUser(makeUser());

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Delete Ada Lovelace? This cannot be undone. This also deletes their sign-in account. 2 pending uploads reference this member. Pending uploads stay in the queue after deletion.',
      }),
    );
  });

  it('warns when the pending upload read fails', async () => {
    pendingUploadsSource.error(new Error('permission denied'));

    await component.onDeleteUser(makeUser());

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Delete Ada Lovelace? This cannot be undone. This also deletes their sign-in account. Could not check pending uploads. Pending uploads stay in the queue after deletion.',
      }),
    );
  });

  it('surfaces a delete failure without emitting the close event', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    adminService.deleteUser.mockRejectedValueOnce(new Error('permission denied'));
    const cancelled = vi.fn();
    component.cancelEditClickedEvent.subscribe(cancelled);

    await component.onDeleteUser(user);

    expect(component.deleteError).toContain('Could not delete Ada Lovelace: permission denied');
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('emits saved after a successful admin-mode save', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.isAdminMode = true;
    component.ngOnInit();
    const saved = vi.fn();
    component.userSavedEvent.subscribe(saved);

    await component.onSaveUser(user);

    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('commits the working copy to the input user on a confirmed save', async () => {
    confirmDialog.confirm.mockResolvedValue(true);
    component.formUser.name = 'Changed Name';
    component.formUser.roles.admin = true;

    await component.onSaveUser(component.formUser);

    expect(component.userOnCard.name).toBe('Changed Name');
    expect(component.userOnCard.roles.admin).toBe(true);
  });

  it('uses destructive styling when removing a role', async () => {
    const user = makeUser();
    user.roles = { user: true, admin: true, super: true };
    component.userOnCard = user;
    component.ngOnInit();
    user.roles.super = false;
    user.roles.admin = false;

    await component.onSaveUser(user);

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Remove content admin access from Ada Lovelace? Remove super access from Ada Lovelace?',
        destructive: true,
      }),
    );
  });

  it('saves silently when admin and super are unchanged', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();

    await component.onSaveUser(user);

    expect(confirmDialog.confirm).not.toHaveBeenCalled();
    expect(adminService.updateUser).toHaveBeenCalledWith(user);
    expect(adminService.changeUserRole).not.toHaveBeenCalled();
  });

  it('resets the role baseline when the card is reused for a new user', async () => {
    const replacement = makeUser();
    replacement.roles.admin = true;

    fixture.componentRef.setInput('userOnCard', replacement);
    fixture.detectChanges();

    await component.onSaveUser(replacement);

    expect(confirmDialog.confirm).not.toHaveBeenCalled();
    expect(adminService.updateUser).toHaveBeenCalledWith(replacement);
  });

  it('keeps admin checked whenever super is enabled', () => {
    const user = makeUser();
    user.roles.super = true;

    component.onSuperChange(user);
    expect(user.roles.admin).toBe(true);

    user.roles.admin = false;
    component.onAdminChange(user);
    expect(user.roles.admin).toBe(true);
  });

  it('sends a user back to review by clearing membership, admin, and super', () => {
    const user = makeUser();
    user.roles = { user: true, admin: true, super: true };

    component.setUnderReview(user, true);
    expect(component.isUnderReview(user)).toBe(true);
    expect(user.roles.user).toBe(false);
    expect(user.roles.admin).toBe(false);
    expect(user.roles.super).toBe(false);

    component.setUnderReview(user, false);
    expect(component.isUnderReview(user)).toBe(false);
    expect(user.roles.user).toBe(true);
  });

  it('disables the Content Admin switch while Super is on', () => {
    component.formUser.roles.super = true;
    fixture.detectChanges();

    const toggles = fixture.debugElement.queryAll(By.css('mat-slide-toggle'));
    expect(toggles.map((toggle) => toggle.attributes['name'])).toEqual([
      'user-roles-user',
      'user-roles-admin',
      'user-roles-super',
      'user-roles-review',
    ]);
    const adminToggle = toggles[1].componentInstance;
    const superToggle = toggles[2].componentInstance;

    expect(superToggle.disabled).toBe(false);
    expect(adminToggle.disabled).toBe(true);
  });

  it('rolls the role switches back when the save fails', async () => {
    const user = makeUser();
    component.userOnCard = user;
    component.ngOnInit();
    confirmDialog.confirm.mockResolvedValue(true);
    adminService.changeUserRole.mockRejectedValueOnce(new Error('write failed'));
    component.formUser.roles.admin = true;

    await component.onSaveUser(component.formUser);

    expect(component.saveError).toContain('Could not save Ada Lovelace: write failed');
    expect(component.formUser.roles.admin).toBe(false);
  });

  it('has no localStorage-backed role fallback', () => {
    expect((component as any).shouldSeeRoles).toBeUndefined();
  });
});
