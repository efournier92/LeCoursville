import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { TestSharedModule } from '../test-shared.module';
import { AppModule } from './app.module';
import { AppComponent } from './app.component';
import { RoutingService } from './services/routing.service';
import { AuthService } from './services/auth.service';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [
        AppComponent
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('renders the app shell', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement;
    expect(compiled.querySelector('mat-toolbar')).toBeTruthy();
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
  });

  it('isSuperAdmin is true only for supers', () => {
    const app = TestBed.createComponent(AppComponent).componentInstance;
    app.user = { id: 'u1', roles: { user: true, admin: true, super: false } } as any;
    expect(app.isSuperAdmin()).toBe(false);
    app.user = { id: 'u2', roles: { user: true, super: true } } as any;
    expect(app.isSuperAdmin()).toBe(true);
    app.user = undefined;
    expect(app.isSuperAdmin()).toBe(false);
  });

  it('returns a signed-in member to review when approval is revoked live', () => {
    const app = TestBed.createComponent(AppComponent).componentInstance;
    const routing = TestBed.inject(RoutingService);
    const auth = TestBed.inject(AuthService);
    const navigate = vi.spyOn(routing, 'NavigateToPromotedRoute').mockImplementation(() => {});
    const refresh = vi.spyOn(auth, 'refreshApprovalClaim').mockResolvedValue();

    app.trackMembership({ id: 'u1', roles: { user: true } } as any);
    expect(navigate).not.toHaveBeenCalled();

    app.trackMembership({ id: 'u1', roles: { user: false, admin: false, super: false } } as any);
    expect(refresh).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(false);
  });

  it('opens the nav modal for a regular member instead of navigating', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    app.user = { id: 'u1', roles: { user: true, admin: false, super: false } } as any;
    fixture.detectChanges();
    const dialog = TestBed.inject(MatDialog);
    const routing = TestBed.inject(RoutingService);
    const open = vi.spyOn(dialog, 'open').mockReturnValue({
      close: vi.fn(),
      afterClosed: () => of(undefined),
    } as any);
    const navigate = vi.spyOn(routing, 'handleLogoNavigation').mockImplementation(() => {});

    app.onLogoClick();

    expect(open).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      panelClass: 'app-nav-modal',
      autoFocus: 'dialog',
    }));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps logo navigation for a super admin', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    app.user = { id: 'u2', roles: { user: true, super: true } } as any;
    fixture.detectChanges();
    const dialog = TestBed.inject(MatDialog);
    const routing = TestBed.inject(RoutingService);
    const open = vi.spyOn(dialog, 'open').mockReturnValue({
      close: vi.fn(),
      afterClosed: () => of(undefined),
    } as any);
    const navigate = vi.spyOn(routing, 'handleLogoNavigation').mockImplementation(() => {});

    app.onLogoClick();

    expect(navigate).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('wires the admin nav toggle to the drawer state', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    const routing = TestBed.inject(RoutingService);
    vi.spyOn(routing, 'isOnAdminRoute').mockReturnValue(true);
    routing.openSidenav();
    fixture.detectChanges();
    app.authResolved = true;
    app.user = { id: 'u1', roles: { user: true, super: true } } as any;

    fixture.detectChanges();

    const toggle = fixture.nativeElement.querySelector('[data-testid="nav-menu-toggle"]');
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-controls')).toBe('admin-sidebar');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    routing.closeSidenav();
  });
});
