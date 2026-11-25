# Modal Consistency Sweep

Engineer prompt for a full pass over every dialog in the app so they share one visual language, modeled on the Data & Privacy dialog.

## Objective

Give every `MatDialog` in `src/app` a consistent compact title (uppercase brand label with a leading glyph) and, where a dialog carries descriptive prose, the same bordered "tile" treatment used by the Data & Privacy dialog. These are visual changes only. Do not alter behavior, copy meaning, form fields, or submit logic unless a change is required to preserve the existing accessible heading name.

## Reference Implementation

The Data & Privacy dialog is the model. Read these first and copy their patterns:

- Title markup: `src/app/components/data-privacy-dialog/data-privacy-dialog.component.html`
- Tile markup and styles: `src/app/components/data-privacy-dialog/data-privacy-dialog.component.scss`

The shared title style already lives in `src/styles.scss` as `.mat-mdc-dialog-title.app-dialog-title`. Reuse it. Do not add per-component copies of the title rules.

Reference title line:

```html
<h2 mat-dialog-title class="app-dialog-title"><mat-icon aria-hidden="true">lock_outline</mat-icon>Data &amp; Privacy Request</h2>
```

Reference tile:

```html
<div class="privacy-option">
  <mat-icon aria-hidden="true">edit</mat-icon>
  <p><span class="scenario-ask">Anything incorrect or outdated?</span> <span class="scenario-do">Please keep us updated.</span></p>
</div>
```

The tile style is a flex row with a 12px gap, 12px/14px padding, a 1px `--color-border` border, `--radius-sm`, and `--color-surface-muted` background. The icon is 20px in `--color-brand-primary`. `.scenario-ask` is `--color-ink` at weight 600, `.scenario-do` is `--color-ink-2`. The "ask" and "do" collapse to stacked lines under 600px.

## Scope

Apply the compact title to every dialog that renders a `mat-dialog-title`. Inventory:

- `src/app/components/calendar-printer/calendar-printer.component.html`
- `src/app/components/prompt-modal/prompt-modal.component.html`
- `src/app/components/admin-photo-album-upload-dialog/admin-photo-album-upload-dialog.component.html`
- `src/app/components/recovery-request/recovery-request.component.html` (already done)
- `src/app/components/user-edit/user-edit.component.html`
- `src/app/components/expression-edit-dialog/expression-edit-dialog.component.html`
- `src/app/components/admin-data-requests/admin-data-requests.component.html` (already done)
- `src/app/components/song-draft-dialog/song-draft-dialog.component.html`
- `src/app/components/data-privacy-dialog/data-privacy-dialog.component.html` (already done, the model)
- `src/app/components/photo-album-edit-dialog/photo-album-edit-dialog.component.html`
- `src/app/components/confirm-dialog/confirm-dialog.component.html`
- `src/app/components/photo-album-picker-dialog/photo-album-picker-dialog.component.html`

Also check dialogs opened from `calendar-datepicker-dialog`, `calendar-agenda-sheet`, `auth` (recovery), and any inline `<ng-template>` dialog surfaces (for example the row modal in `admin-data-requests`).

## Rules

1. Title: every dialog title uses `class="app-dialog-title"`, starts with a `<mat-icon aria-hidden="true">` that matches the dialog's purpose, then the title text. Keep the heading text identical so existing `getByRole('heading', { name })` assertions still pass.
2. Icons: the app self-hosts a classic Material Icons subset at `assets/fonts/MaterialIcons-Regular.woff2`. Only use glyphs already proven in the codebase (`close`, `edit`, `delete`, `add`, `search`, `info_outline`, `error_outline`, `check_circle_outline`, `lock_outline`, `folder`, `folder_open`, `upload_file`, `perm_media`, `person`, `email`, `schedule`, `music_note`, `print`, `warning`, `block`, `admin_panel_settings`). Do not use newer names such as `lock_reset` or `support_agent`. A missing glyph renders as tofu.
3. Tiles: apply the bordered tile treatment to dialogs that present explanatory or notice prose a user reads, not to pure form/confirm dialogs. Group a short "ask" plus "do" into `.scenario-ask` and `.scenario-do` where it fits the meaning. Do not invent copy. Reuse the existing sentence and only split it into ask/do spans when that split is natural.
4. Confirm and prompt dialogs (small, message-driven) get the compact title and icon only. Do not convert their single message line into a tile.
5. Spacing: rely on the shared `.mat-mdc-dialog-title` padding and the shared `.mat-mdc-dialog-content` rhythm. Do not add per-dialog title padding overrides.
6. Accessibility: decorative icons stay `aria-hidden="true"`. Never put meaningful text only inside a decorative icon. Preserve every existing `data-testid`.
7. Markdown in this repo follows `docs/rulebook/markdown-style.md`. Capitalize Every Word In Titles And Headings. No semicolons in prose.

## Steps

1. Read the model files and `src/styles.scss` dialog block.
2. For each dialog in scope, add `class="app-dialog-title"` and a leading `aria-hidden` icon to its title.
3. For dialogs whose body is descriptive prose, wrap the prose into the tile pattern using the Privacy styles. Move the tile styles into a shared home if more than one component repeats them, otherwise scope them locally.
4. Remove any per-component title style blocks that now duplicate `.app-dialog-title`.
5. Update e2e specs where the heading accessible name or visible copy changed. Existing heading-name lookups must stay green.

## Verification

Java is required for the emulator suite. Export it first:

```
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
```

Run, in order:

- `npm run check` — static checks plus the unit suite.
- `npm run e2e:fast -- <touched specs>` while iterating.
- `npm run e2e:pr` before declaring the sweep done.

Read `docs/testing/TEST_POLICY.md` before changing any behavior. Every user-visible change ships with e2e coverage in the same change. Record the behavior assertion in the commit.

## Done Checklist

- Every in-scope dialog title renders the compact uppercase brand style with a leading icon.
- Descriptive dialogs use the tile pattern, form and confirm dialogs do not.
- No duplicated title style blocks remain in component scss.
- `npm run check` passes.
- `npm run e2e:pr` passes.
- Heading accessible names unchanged, so existing role-based assertions hold.
