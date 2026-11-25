# ![LeCoursville](https://raw.githubusercontent.com/efournier92/LeCoursville/master/src/assets/img/logo/LeCoursville_Logo_Green.png)

## Contents

- [Overview](#overview)
- [Demo](#demo)
- [Development Philosophy](#development-philosophy)
- [Stack](#stack)
- [Configuration](#configuration)
- [Build](#build)
- [Deploy](#deploy)
- [Test](#test)
- [Contribute](#contribute)
- [Licence](#license)
- [Major Version History](#major-version-history)
- [Features To Do](#features-to-do)

## Overview

Built as a platform for distributing information across large families, this application packs a handful of cool features. It was developed using [Angular](https://angular.io/) and employs [Firebase](https://firebase.google.com/) tools heavily. It features an address-book page, where users can view, add, and update contact information. It also features a calendar, for viewing and managing birthdays/anniversary data, along with a chat page to function as a message board. Both calendar and contact data can be printed, leveraging [jsPDF](https://github.com/MrRio/jsPDF/) on the code side. A photos component displays user-uploaded images. Three tiers of user privileges, along with a confirmation-prompt module, ensure data isn't altered accidentally. Users with `super` privileges can visit the admin page to edit user information, or to delete a user. This app is a work in progress, and new features are still being added.

## Demo

[LeCoursville.com](https://www.lecoursville.com)

## Development Philosophy

Built for large families that need one live source of truth, this application started as a way to replace the printed calendars and contact booklets that used to go out every year. The goal was simple: keep birthdays, anniversaries, and contact details current without reprinting anything. Since the tools are meant for users of all ages, keeping them simple and easy to use was the primary goal. In an effort to keep the site styled consistently, it was built with [Angular Material](https://github.com/angular/material2) from the start. It was designed using a mobile-first approach, so all pages render nicely on devices of any size. I'd been wanting to experiment with using Firebase tools in lieu of a back-end, which I accomplished here using their [Auth](https://firebase.google.com/products/auth/), [Hosting](https://firebase.google.com/products/hosting/), and [Realtime Database](https://firebase.google.com/products/realtime-database/) modules. The result is a clean and simple interface, with production-grade security of the DB side. This site was, and continues to be, a joy to build and maintain.

## Stack

- [Angular](https://angular.io/)
- [Angular Material](https://material.angular.io/)
- [TypeScript](https://www.typescriptlang.org/)
- [Firebase Realtime Database](https://firebase.google.com/products/realtime-database/)
- [Firebase Hosting](https://firebase.google.com/products/hosting/)
- [Firebase Authentication](https://firebase.google.com/products/auth/)
- [SCSS](https://sass-lang.com)
- [Bootstrap](https://getbootstrap.com/)
- [RxJS](http://reactivex.io/)
- [jsPDF](https://github.com/MrRio/jsPDF/)

## Configuration

### /src/environments/environment.ts

1. Create `enviroment.ts` in `/src/environments/`.
   a. For Production, create `enviroment.prod.ts` in `/src/environments/`.
2. Copy the following object into `environment.ts`.
3. Populate values with details from your Firebase account.

```typescript
export const secrets = {
  production: IS_PRODUCTION,
  firebaseConfig: {
    apiKey: 'API_KEY',
    authDomain: 'AUTH_DOMAIN',
    databaseURL: 'DATABASE_URL',
    projectId: 'PROJECT_ID',
    storageBucket: 'STORAGE_BUCKET',
    messagingSenderId: 'MESSAGE_SENDER_ID',
  },
  googleApiKey: 'API_KEY',
  promotedRoute: 'PROMOTED_ROUTE',
};
```

## Serve

- `ng serve`

## Build

- `ng build --configuration={ENVIRONMENT}`

## Test

`ng test`

## Deploy

Deploys go through `scripts/deploy.sh` so the e2e gate and its explicit sign-off always run first:

- `bash scripts/deploy.sh prod` (production, `master` only)
- `bash scripts/deploy.sh dev`
- `npm run deploy:prod` / `npm run deploy:dev` (same thing)

Approve at the prompt with any input containing `deploy` or `yes` (any casing), or a bare `y`/`d`; Enter aborts.
A red gate prints the report paths and asks for the same confirmation; `E2E_FORCE=1` overrides it in a non-interactive shell.

To deploy without re-running the gate, after you have already run and passed it:

- `npm run deploy:dev:nogate` (`SKIP_GATE=1`)
- `npm run deploy:prod:nogate`

Sign-off still applies, and the bundle identity check still runs.

Each deploy builds the bundle, then ships hosting, functions, database rules (`database.rules.json`), and storage rules (`storage.rules.prod`).
The storage emulator keeps using the open `storage.rules`, so never run a bare `firebase deploy`: it would ship the emulator rules to the bucket.

To ship rules without rebuilding hosting:

- `RULES_ONLY=1 bash scripts/deploy.sh prod`
- `RULES_ONLY=1 bash scripts/deploy.sh dev`

## Contribute

If you have feature suggestions, please contact me here or at efournier92@gmail.com. If you'd like to submit a pull request, please feel free and I'll merge it at my earliest convenience.

## License

This project is provided under the [`MIT`](https://opensource.org/licenses/MIT) licence and I hereby grant rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the software without limitation, provided the resulting software also carries the same open-source licensing statement.

## Features

### Calendar

- View birthdays and anniversaries by date via calendar GUI
- Print calendars for any year
- Add new calendar events [_Admin Only_]
  ![Calendar Screenshot](https://raw.githubusercontent.com/efournier92/LeCoursville/master/src/assets/img/screenshots/Screenshot_Calendar.png)

### Contacts

- View contact info
- Search contact info by string
- Sort contact info by family
- Add or edit contacts [_Admin Only_]
  ![Contacts Screenshot](https://raw.githubusercontent.com/efournier92/LeCoursville/master/src/assets/img/screenshots/Screenshot_Contacts.png)

### Chat

- Post messages to a common board
- Attach documents of any type
- Reply to a message
- Like a message
- Edit existing message [_Original Poster or Admin Only_]

### Photos

- View and upload family photos

# Lecoursville

## Commands

### Run the Development Server

- Run `ng serve` for a dev server.
  - Navigate to `http://localhost:4200/`.
  - The app will automatically reload if you change any of the source files.

### Run Unit Tests

- Run `ng test` to execute the unit tests via [Karma](https://karma-runner.github.io).

### Render a Printable Calendar PDF

Render a year of calendar pages from a people CSV through the real app renderer.

```bash
node scripts/calendar/calendar-pdf.mjs --csv scripts/calendar/synthetic-people.csv --year 2027 --out /tmp/calendar.pdf --ink indigo
```

- `--csv <path>` required input people CSV.
- `--out <path>` output PDF path, default `scripts/calendar/out/calendar-<year>.pdf`.
- `--year <1900-2100>` calendar year, default the current year.
- `--month <1-12>` render a single month, default all twelve.
- `--ink <name|#rrggbb>` structural ink color: `midnight`, `indigo`, `burgundy`, `forest`, or a hex value. The color names come from the shared library `src/app/config/calendar-colors.ts` (add or swap entries there).
- `--no-birthdays` omit birthdays.
- `--no-anniversaries` omit anniversaries.
- `--no-holidays` omit holidays.
- `--include-deceased` include deceased people.
- `--out-html <path>` also write the rendered HTML.

## Run End-to-End Tests

- Run `ng e2e` to execute the end-to-end tests via [Protractor](http://www.protractortest.org/).

### Deploy a Build

#### Build for Production

- `ng build --configuration=production`
  - The build artifacts will be stored in the `dist/` directory.

#### Deploy via Firebase

##### Select Environment

- `firebase use --add`
  - Select:
    - `lecoursville` for Production
    - `lecoursville-dev` for Test

##### Deploy to the Selected Environment

- `firebase deploy`

## Major Version History

### `26.5.17`

- Add `People` feature.
  - Populate `People` via Admin CSV upload.
  - Consume from:
    - `Contacts`.
    - `Calendar`.
- Light UI polish work on other user-facing pages.
- Minor bug fixes.

### `24.3.17`

- Minor bug fixes to ExpressionsComponent
  - Prevent Random mode from being resorted on filtration in Expressions component.
  - Ensure Sort-By and arrow buttons remain on the same line in ExpressionsComponent.
  - Add `shouldResort` boolean to `getItemsToDisplay` in `SortSettingsForExpressions`.
  - Remove superfluous methods from ExpressionComponent.
- Prevent re-randomzation on filtration from `ExpressionsComponent`.
- Clear query params from `onShowAll` in `ExpressionsComponent`.
- Change `ArrayServiceshuffle.shuffle()` algorithm to avoid top-of-array bias.
- Add Promoted-Route navigation.
  - Add `isSignedIn` method to `AppComponent`.
  - Add `NavigateToPromotedRoute` to RoutingService.
  - Navigate to promoted route from `AppComponent` when the user is already signed in.
  - Navigate to promoted route from `AppComponent` after successful user registration.
  - Prevent unintentional navigation to promoted route.
- Fix button styling in `AdminMediaUpload` forms

### `24.3.14`

- Resolve add-calendar-event bug.
  - Add default values to `RecurringEvent` constructor
  - Add card to `displayedEvents` on add form AdminCalendarComponent.
- Add confirmation dialog on delete of calendar event.
- Adjust `mat-card` margins across the project.
- Adjust card styling in `AdminCalendarComponent`.
- Enhance styling across `AdminMedia` components
- Add dialog to better explain `getShareableLink` functionality.
- Standardize Admin button styling between `UserEdit` and `CalendarEdit` components.
- Add pointer cursor to calendar-arrow-button.

### `24.3.3`

- Upgrade to `Angular 17`.
- Add `ExpressionsComponent` with associated functionality.
- Abstract `MessageComponent` from `ChatComponent` for inheritance from `ExpressionsComponent`.
- Resolve no-inputs bug after 1st auth flow.
- Add `noindex` tag to block search crawlers.
- Add `Not Living` toggle to calendar.
- Improve `SortSettings` implementation and consume from `AdminCalendarComponent`, `AdminUsersComponent` and `ExpressionsComponent`.

### `22.5.25`

- Upgrade to `Angular 12`.
- Restructure project to put all components at the same level.
- Add bulk-upload tooling to `Admin`.
- Add GA analytics logging functionality.
- Restyle main element of `CalendarComponent` for enhanced printability.
- Create generic `Media` models and components.
- Add `AudioComponent` with associated functionality.
- Add `VideoComponent` with associated functionality.

### `19.3.10`

- Add `Admin` functionality.
- Add download functionality for `PhotosComponent`.
- Resolve bugs discovered during testing.
- Refactor components from initial build.

### `18.12.22`

- Initial build.
- Establish app styling.
- Build `Auth` flow.
- Add `ContactsComponent` with associated functionality.
- Add `PhotosComponent` with associated functionality.
- Add `ChatComponent` with associated functionality.
- Add `CalendarComponent` with associated functionality.

## Features TODO

- [ ] Edit name
- [ ] Edit event mobile styling (dialog width)
- [ ] Contact edit button styling
- [ ] Blank message validation
- [ ] New contact edit mode
- [ ] Bulk photo delete
- [ ] Photo comments
- [ ] Upload component
  - [ ] Chat message becomes first comment
- [ ] Fix message nested reply pattern
- [ ] `lightgallery` component
  - [ ] Photos
  - [ ] Chat
- [ ] Cancel button for `Sort By Family`
- [x] File input component
- [x] PDF print-from-html
- [x] IE Chat Bug
- [x] Confirm prompt instances
  - [x] Upload photos
  - [x] Delete photo
  - [x] Post message
  - [x] Delete message
  - [x] Restore message
  - [x] Sign out
  - [x] Add contact
  - [x] Create event
  - [x] Delete event
- [ ] Photo lightbox labels
- [x] Name above `sign out` button
- [-] Label Photos
- [ ] Integrate GA
- [x] `zlib` warning
- [x] Chat photo in message
- [x] Admin tools (super user)
- [x] Photos upload progress bar
- [x] Photos click lightbox with zoom
- [x] Photos Sortability
- [x] PhotoBy
- [x] DB Rules
- [x] IE Compatibility
- [x] Calendar Cell Dialog always show title
- [x] Fix Birthdays
- [x] Caching
- [x] Extend years in photos-edit component
- [x] Add `circa` feature to photos-edit component
- [x] Opt-in flow, email only
  - [x] Collect name at time of opt-in
- [x] Restore deleted message
- [x] Deceased functionality
- [x] Calendar event editability (Admin)
- [x] Upload calendar data to FireBase RTD
- [x] Endless scroll deletes message
- [x] Chat delete if no replies
- [x] Label chat icons
- [x] Message sticky
- [x] Only Email option (test across browsers & devices)
- [x] Multiple calendar years should be available[Print PDFs from FTM when home]
- [x] Calendar should be uploadable
- [x] Contacts print should open in hidden iframe
- [x] Edit contact Labels
- [x] Add isSaved to message
- [x] Fix name prompt (chat.component)
- [x] Fix chat naming conventions
- [x] Admin can edit any message
- [x] Chat message cancel deletes existing message
- [x] Chat should be sorted newest first
- [x] All typescript declarations
