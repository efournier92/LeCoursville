# Critique Ledger: People Pagination Page Size

- Goal: Choose the best page size for the /admin/people browser, planning for up to ~50 people.
- Started: 2026-12-06
- Branch: 2026-12-06_ProdPolish
- Lens set: product, scale, maintainability

## Findings

- C-20261206-01 | 2026-12-06 | product | high | high | addressed | pageSize 50 = ~2,200px / ~4 headerless desktop viewports (thead not sticky); 25 halves the wall | src/app/components/admin-people/admin-people.component.scss:88-122; src/app/styles/admin-data.scss:186-190
  - rebuttal | addressed | src/app/styles/admin-data.scss:209-217 | 50 ~2,200px vs 25 ~1,100px, no sticky header; supports 25.
- C-20261206-02 | 2026-12-06 | product | high | medium | addressed | at <=600px each person is a full 11-field card; 50 rows = ~13-18 phone screens | src/app/components/admin-people/admin-people.component.scss:133-221
  - rebuttal | addressed | src/app/components/admin-people/admin-people.component.scss:133-221 | 50 ~13-18 phone screens vs 25 ~7-9; 50 not defensible on phone.
- C-20261206-03 | 2026-12-06 | product | medium | high | addressed | at <=50 records pageSize 50 gives pageCount 1 and a permanently disabled pager; 25 yields two real pages | src/app/components/admin-people/admin-people.component.ts:129-131; src/app/components/admin-people/admin-people.component.html:152-162
  - rebuttal | addressed | src/app/admin/pagination.ts:15-16 | ceil(32/50)=1 vs 2 at 25; decisive.
- C-20261206-04 | 2026-12-06 | scale | medium | high | addressed | whole people node is fetched unfiltered client-side; page size changes only the rendered slice, not transfer/memory/sort | src/app/services/people.service.ts:36-51
  - rebuttal | addressed | src/app/services/people.service.ts:36-51 | page size neutral between 25/50; cannot justify the larger page.
- C-20261206-05 | 2026-12-06 | scale | medium | high | rejected | 50 rows is safe (~950 binding calls); show-all unsafe by ~300 rows on mobile; scale recommends 50 | src/app/components/admin-people/admin-people.component.html:128-143
  - rebuttal | rejected | src/app/components/admin-people/admin-people.component.html:128-143 | safety floor stands but the recommendation does not; 25 is strictly cheaper.
- C-20261206-06 | 2026-12-06 | maintainability | high | high | addressed | 50 makes pager code unreachable at planned scale and deletes the only Next/Prev assertions for this table | src/app/components/admin-people/admin-people.component.ts:36,124-131; e2e/specs/admin-people.spec.ts:15-34
  - rebuttal | addressed | e2e/specs/admin-people.spec.ts:29-34 | 50 leaves Next/Prev unreachable; 25 keeps them live. Utility unit tests survive either way.
