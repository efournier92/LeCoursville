import { NgModule, inject } from '@angular/core';
import { CanActivateFn, Router, RouterModule, Routes } from '@angular/router';
import { AuthActionComponent } from 'src/app/components/auth-action/auth-action.component';
import { AuthComponent } from 'src/app/components/auth/auth.component';
import { ChatComponent } from 'src/app/components/chat/chat.component';
import { ContactsComponent } from 'src/app/components/contacts/contacts.component';
import { PhotoShellComponent } from 'src/app/components/photo-shell/photo-shell.component';
import { PhotoAlbumDetailComponent } from 'src/app/components/photo-album-detail/photo-album-detail.component';
import { PhotoSlideshowComponent } from 'src/app/components/photo-slideshow/photo-slideshow.component';
import { AuthGuardService } from 'src/app/services/auth-guard.service';
import { ApprovedGuardService } from 'src/app/services/approved-guard.service';
import { FeatureDisabledComponent } from './components/feature-disabled/feature-disabled.component';
import { AuthAdminGuardService } from './services/auth-admin-guard.service';
import { FeatureFlagGuard } from './services/feature-flag-guard.service';
import { PhotoAlbumsFeatureGuard } from './services/photo-albums-feature.guard';
import { ExpressionsComponent } from './components/expressions/expressions.component';
import { PeopleComponent } from './components/people/people.component';
import { PublicUploadComponent } from './components/public-upload/public-upload.component';

// Old shared /family-explorer links land on the renamed route with params and query intact.
const legacyFamilyExplorerRedirect: CanActivateFn = (_, state) =>
  inject(Router).parseUrl(state.url.replace(/^\/family-explorer(?=\/|\?|#|$)/, '/family-trees'));

const routes: Routes =
  [
    {
      path: '',
      pathMatch: 'full',
      redirectTo: 'signin',
    },
    {
      path: 'signin',
      component: AuthComponent,
    },
    {
      path: 'account',
      component: AuthComponent,
      data: { account: true },
    },
    {
      path: 'contacts',
      component: ContactsComponent,
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'contacts' },
    },
    {
      path: 'calendar',
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'calendar' },
      loadChildren: () => import('./components/calendar/calendar.module').then(m => m.CalendarFeatureModule),
    },
    {
      path: 'songs',
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'songs' },
      loadChildren: () => import('./components/songs/songs.module').then(m => m.SongsFeatureModule),
    },
    {
      path: 'songs/:id',
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'songs' },
      loadChildren: () => import('./components/songs/songs.module').then(m => m.SongsFeatureModule),
    },
    {
      path: 'chat',
      component: ChatComponent,
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'chat' },
    },
    {
      path: 'expressions',
      component: ExpressionsComponent,
      canActivate: [AuthGuardService, FeatureFlagGuard],
      data: { featureId: 'expressions' },
    },
    {
      path: 'photos',
      component: PhotoShellComponent,
      canActivate: [AuthGuardService, FeatureFlagGuard],
      data: { featureId: 'photos' },
    },
    {
      path: 'photos/:albumId',
      component: PhotoAlbumDetailComponent,
      canActivate: [AuthGuardService, FeatureFlagGuard, PhotoAlbumsFeatureGuard],
      data: { featureId: 'photos', fallbackUrl: '/photos' },
    },
    {
      path: 'photos/:albumId/slideshow',
      component: PhotoSlideshowComponent,
      data: { layout: 'bare' },
    },
    // PEOPLE
    {
      path: 'people',
      component: PeopleComponent,
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
      data: { featureId: 'people' },
    },
    // FAMILY TREES — approved members only; renders inside the regular app shell.
    // The lazy module owns the index and detail child routes so one guard covers both.
    {
      path: 'family-trees',
      canActivate: [AuthGuardService, ApprovedGuardService],
      loadChildren: () => import('./components/family-trees/family-trees.module').then(m => m.FamilyTreesModule),
    },
    {
      // Legacy shared links; parseUrl preserves params and query string.
      path: 'family-explorer',
      pathMatch: 'full',
      canActivate: [legacyFamilyExplorerRedirect],
      children: [],
    },
    {
      path: 'family-explorer/:slug',
      canActivate: [legacyFamilyExplorerRedirect],
      children: [],
    },
    {
      path: 'contacts/:id',
      component: ContactsComponent,
      canActivate: [AuthGuardService, ApprovedGuardService, FeatureFlagGuard],
    },
    // MEDIA
    {
      path: 'media',
      pathMatch: 'full',
      component: AuthComponent,
      data: { notFound: true },
    },
    {
      path: 'media',
      loadChildren: () => import('./components/media/media.module').then(m => m.MediaFeatureModule),
    },
    // ADMIN
    {
      path: 'admin',
      canActivate: [AuthAdminGuardService],
      loadChildren: () => import('./components/admin/admin.module').then(m => m.AdminModule),
    },
    {
      path: 'feature-disabled',
      component: FeatureDisabledComponent,
    },
    // PUBLIC UPLOAD
    {
      path: 'upload',
      component: PublicUploadComponent,
    },
    {
      path: 'auth/action',
      component: AuthActionComponent,
    },
    {
      path: '**',
      component: AuthComponent,
      data: { notFound: true },
    },
  ];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})

export class AppRoutingModule { }