import { CommonModule } from '@angular/common';
import { NgModule, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CanActivateFn, Router, RouterModule, Routes } from '@angular/router';
import { combineLatest, of } from 'rxjs';
import { catchError, filter, map, take, timeout } from 'rxjs/operators';
import { ADMIN_ROUTE, visibleAdminNav } from 'src/app/admin/admin-nav';
import { AuthService } from 'src/app/services/auth.service';
import { FeatureFlagsService } from 'src/app/services/feature-flags.service';
import { AdminMediaComponent } from 'src/app/components/admin-media/admin-media.component';
import { ExpressionsComponent } from 'src/app/components/expressions/expressions.component';
import { AdminUserUploadsComponent } from 'src/app/components/admin-user-uploads/admin-user-uploads.component';
import { AdminAnalyticsComponent } from 'src/app/components/admin-analytics/admin-analytics.component';
import { LvLoadErrorComponent } from 'src/app/components/load-error/load-error.component';
import { NoResultsMessageComponent } from 'src/app/components/no-results-message/no-results-message.component';
import { AdminFilterBarComponent } from 'src/app/components/shared/admin-filter-bar/admin-filter-bar.component';
import { SharedModule } from 'src/app/components/shared/shared.module';
import { PageToolbarComponent } from 'src/app/components/shared/page-toolbar/page-toolbar.component';
import { MaterialModule } from 'src/app/modules/material.module';
import { SuperAdminGuard } from 'src/app/services/super-admin.guard';
import { AdminComponent } from './admin.component';
import { AdminCalendarsComponent } from '../admin-calendars/admin-calendars.component';
import { AdminDataRequestsComponent } from '../admin-data-requests/admin-data-requests.component';
import { AdminFamiliesComponent } from '../admin-families/admin-families.component';
import { AdminFamilyTreesComponent } from '../admin-family-trees/admin-family-trees.component';
import { AdminFamilyTreesUploadDialogComponent } from '../admin-family-trees-upload-dialog/admin-family-trees-upload-dialog.component';
import { AdminFeaturesComponent } from '../admin-features/admin-features.component';
import { AdminPeopleImportComponent } from '../admin-people-import/admin-people-import.component';
import { AdminPeopleComponent } from '../admin-people/admin-people.component';
import { AdminRecoveryComponent } from '../admin-recovery/admin-recovery.component';
import { AdminSongsComponent } from '../admin-songs/admin-songs.component';
import { AdminSupportComponent } from '../admin-support/admin-support.component';
import { AdminUsersComponent } from '../admin-users/admin-users.component';
import { SongDraftDialogComponent } from '../song-draft-dialog/song-draft-dialog.component';

// Lands bare /admin on the first visible nav item: Support for a super admin,
// People for a content admin (the super-only System items are filtered out).
const adminLanding: CanActivateFn = () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const flags = inject(FeatureFlagsService);
  const families = router.parseUrl('/admin/' + ADMIN_ROUTE.families);
  return combineLatest([
    auth.userObservable.pipe(filter((u: any) => !!u?.id), take(1), timeout(5000)),
    flags.getAllFeatureFlags().pipe(take(1)),
  ]).pipe(
    map(([user, allFlags]) => {
      const first = visibleAdminNav(allFlags, user as any)[0];
      return first ? router.parseUrl(first.path) : families;
    }),
    catchError(() => of(families)),
  );
};

// Old admin bookmarks land on the renamed child route; parseUrl preserves the query string.
const legacyAdminFamilyExplorerRedirect: CanActivateFn = (_, state) =>
  inject(Router).parseUrl(state.url.replace(/^\/admin\/family-explorer(?=\/|\?|#|$)/, '/admin/family-trees'));

const routes: Routes = [
  {
    path: '',
    component: AdminComponent,
    children: [
      {
        // AdminMedia and its upload tabs stay in AppModule: their shared
        // MediaListComponent is declared eagerly for the media-explorer route.
        path: ADMIN_ROUTE.photos,
        component: AdminMediaComponent,
        data: { mediaSection: 'photo-albums' },
      },
      {
        path: ADMIN_ROUTE.video,
        component: AdminMediaComponent,
        data: { mediaSection: 'video' },
      },
      {
        path: ADMIN_ROUTE.audio,
        component: AdminMediaComponent,
        data: { mediaSection: 'audio' },
      },
      {
        path: ADMIN_ROUTE.songs,
        component: AdminSongsComponent,
      },
      {
        path: ADMIN_ROUTE.users,
        component: AdminUsersComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        path: ADMIN_ROUTE.features,
        component: AdminFeaturesComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        path: ADMIN_ROUTE.people,
        component: AdminPeopleComponent,
      },
      {
        // Expressions reuse: the member route stays read-only; admin
        // create/edit lives here via route-aware controls.
        path: ADMIN_ROUTE.expressions,
        component: ExpressionsComponent,
      },
      {
        path: ADMIN_ROUTE.families,
        component: AdminFamiliesComponent,
      },
      {
        path: ADMIN_ROUTE.calendars,
        component: AdminCalendarsComponent,
      },
      {
        path: ADMIN_ROUTE.familyTrees,
        component: AdminFamilyTreesComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        // Legacy admin bookmarks; parent /admin guard still wraps this child route.
        path: 'family-explorer',
        pathMatch: 'full',
        canActivate: [legacyAdminFamilyExplorerRedirect],
        children: [],
      },
      {
        path: ADMIN_ROUTE.uploads,
        component: AdminUserUploadsComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        path: ADMIN_ROUTE.support,
        component: AdminSupportComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        path: 'recovery',
        redirectTo: ADMIN_ROUTE.support,
        pathMatch: 'full',
      },
      {
        path: 'data-requests',
        redirectTo: ADMIN_ROUTE.support,
        pathMatch: 'full',
      },
      {
        path: ADMIN_ROUTE.analytics,
        component: AdminAnalyticsComponent,
        canActivate: [SuperAdminGuard],
      },
      {
        // Functional landing guard. `canActivate` cannot combine with
        // `redirectTo`, and an empty `children` satisfies the route validator.
        path: '',
        pathMatch: 'full',
        canActivate: [adminLanding],
        children: [],
      },
    ],
  },
];

@NgModule({
  declarations: [
    AdminComponent,
    AdminUsersComponent,
    AdminFeaturesComponent,
    AdminPeopleImportComponent,
    AdminPeopleComponent,
    AdminFamiliesComponent,
    AdminCalendarsComponent,
    AdminFamilyTreesComponent,
    AdminFamilyTreesUploadDialogComponent,
    AdminRecoveryComponent,
    AdminSongsComponent,
    SongDraftDialogComponent,
    AdminAnalyticsComponent,
    AdminDataRequestsComponent,
    AdminSupportComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    MaterialModule,
    RouterModule.forChild(routes),
    LvLoadErrorComponent,
    NoResultsMessageComponent,
    PageToolbarComponent,
    AdminFilterBarComponent,
    SharedModule,
  ],
})
export class AdminModule {}
