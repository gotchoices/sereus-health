# STATUS (web)

The **web** target: health's record reached from a browser. The browser is a cadron in the owner's
cadre, or a guest's machine, running the same `@serfab/health-core` as the phone. Stories:
`design/stories/web/` (01 the owner at a desktop, 02 a provider, 03 starting a record on the web). Stack facts this rests on, with
sources: `docs/sereus-findings.md` — read it before assuming how joining, nodes or write rules work.

**Model to follow: `ser/bonum/apps/web`** — an appeus project with a platform-agnostic core under
SvelteKit + Vite, running cadre-core in the browser over `@optimystic/db-p2p-storage-web` (IndexedDB),
with vitest and Playwright. `ser/sereus/packages/reference-app-web` is the smaller reference for the
cadre screens.

## Checklist

Ordered so each step stands on the one before. Steps 1–3 need nothing new from the stack or the phone.

### 1. Specs

- [x] `design/specs/web/navigation.md` — who reaches what (not joined / owner / borrowed computer /
      guest), sections, addresses, and `Join` as the invite-link landing page.
- [x] `design/specs/web/screens/index.md` — twelve screens. Eleven do the phone's job and cite its
      spec plus differences; `Join` is web-only (`screens/join.md`). Guest view and forgetting this
      device are modes of existing screens, not screens of their own.
- [x] `design/specs/web/global/general.md` — who is looking, who made an entry, wide windows, the
      keyboard, files in a browser, being out of touch.
- [x] Domain contract checked for single-member assumptions. Found and fixed: backups must carry each
      entry's author, and author is part of an entry's identity on import (`import-export.md` →
      Backups of a record with more than one member); restoring another member's entry needs their
      signature (`docs/STATUS.md` → Write validity, decision 6). Also corrected `import-export.md`,
      which still said a solo phone cannot upgrade its schema.

### 2. Scaffold on the mock model

- [x] `apps/web` created with appeus's `add-app.sh` (SvelteKit 2, Vite 6, static adapter), consuming
      `@serfab/health-core` through a `link:` dependency; on yarn 4 since 2026-12-25, as the phone, with
      the stack pins kept by `apps/mobile/use-stack.sh --app web` (`global/toolchain.md`).
- [x] `createMockModel` wired, chosen once at start (`src/lib/model.ts`), `?variant=` as on the phone.
      Verified in headless Chrome: the core loads in the browser and the shell renders. Every address in
      `navigation.md` exists; screens not yet built say so and name their spec.
- [x] History with the open entry beside it (`LogHistory`, `EditEntry`), on the fixtures: day headers by
      originating date, times in the zone each entry was made in with a hint when it differs, rows as
      links, two panes wide and one narrow, loading/error/empty states. Verified in headless Chrome.
- [x] The catalog on the fixtures (`ConfigureCatalog`): types, Items / Categories / Bundles, filter as
      you type ("/" focuses it), type and view kept in the address. Read-only; editors are placeholders.
- [x] vitest for the web app's own code (`yarn test`): the core loads through this app's resolver and
      its fixtures; contract tests in the core cover the model itself.

### 3. The live model, browser alone

- [x] **A save path the web can share** (2026-12-25). The save queue moved from the phone into the
      core (`@serfab/health-core` → `sync/`), on cadre-core's own `DurableSlot` — the shape chat's host
      provides — rather than a new storage port. The host supplies `slot(name)`: AsyncStorage on the
      phone (same keys as before, so a journaled save survives the update), and a browser slot to come
      with the live model. The model gained `entryEditor.submit`, so mock/live is decided where every
      other such choice is. First tests the queue has had: 15, against a real database.
- [x] **The browser's own node** (2026-12-25): cadre-core's `createEdgeNode` over IndexedDB
      (`@optimystic/db-p2p-storage-web`), adapted from the reference web app with health's own database
      names (`apps/web/src/lib/sereus/`). The core's `StrandHost` is implemented for the browser; its
      slots live in the node-local database beside the identity, so clearing the site clears them
      together. The schema is bundled as text (`?raw`). What every machine must agree on — sApp id,
      schema version, strand-id record — moved from the phone into the core (`sereus/sapp.ts`).
- [x] **The browser founds its own record** (story 03): a browser with no record shows `Join` at any
      address; "Start a new record" founds a party of one and continues to `GettingStarted` (starter
      catalog, file, or by hand, previewed before commit). Nothing is founded unasked. Saving and
      deleting an entry go through the core's save queue. Verified in headless Chromium with no other
      machine: founded in 2.5 s (owner enrolled, schema applied), Small imported (80 items), an entry
      saved, all there after reload (reopen ≈ 0.4 s).
- [x] **Logging with items** (2026-12-25): the item picker in the entry editor — filter the Type's items
      and bundles by typing, add with Enter, create a new item inline with its category and a
      quantifier, set quantifier values; Now · −1h · Yesterday. Verified in headless Chromium: picked,
      created, saved with Ctrl+Enter, values back after reload.
- [x] **Every import file imported whole** (2026-12-25): GettingStarted's file import takes a catalog, a
      backup or a whole-record archive, says which, and brings everything in it (core `readImportFile`).
      Verified with a synthetic log-history backup restored onto a new browser record.
- [x] **Changes on their way** (2026-12-25): History merges in pending saves and deletes (core
      `sync/historyOverlay`), marks them "Saving…" / "This browser only", and reports a refused change
      with Dismiss. The editor waits for an entry whose save has not landed rather than calling it
      unopenable. **Reload durability, measured:** a reload 0 ms after Save beats the local commit and
      health's journal replays it (one copy); from 100 ms on the write had already reached IndexedDB
      and survived, with no replay — with or without a flush on `pagehide`, so none was added. A solo
      strand's durability window is milliseconds (db-p2p `durability-window.ts`); a cohort's is wider,
      so re-measure once a second machine joins (step 4).
- [ ] The catalog editors (item, category, bundle), Graphs, documents and backup/restore screens — still
      placeholders; each is the phone's screen against the same core.
- [ ] A Playwright run of the story 03 path, kept in `apps/web` (run by hand, not CI).

### 4. Joining the owner's cadre (story 01)

- [ ] **Phone side:** mint a device invitation. Health's phone cannot today — it can claim a dialable
      node and create a guest invitation, but not admit a device. `@serfab/cadre-client` (2.5, and still 3.0.2) wraps
      neither a device invitation nor a join request; extend it rather than going around it.
- [ ] **Browser side:** redeem the invitation and become a cadron (`docs/sereus-findings.md` §3).
- [ ] Verify the record is one record: an entry made on either machine appears on the other.
- [ ] First run with two serving machines. Durability (`heldElsewhere`), sync status, and the
      collect-first backup advisory become testable for the first time — expect findings.

### 5. A borrowed computer (story 01, alternative C)

- [ ] Join as a client node, `roles.strandCohortMember: false` (§4): no copy of the record, never on
      another machine's write path, needs a serving machine reachable.
- [ ] "Finished with this computer": forget the device locally (bonum's `leaveThisDevice()` deletes the
      app's IndexedDB databases), and tell the owner to remove it from the cadre from another machine.

### 6. A provider (story 02) — needs the items marked *before production*

- [ ] **Attribution in the schema:** an author column on `log_entries`, with a schema version bump.
- [ ] **Write validity — before production.** Signed writes checked in the schema, so a guest can add
      entries and not alter the owner's. Mechanism and the six open decisions: `docs/STATUS.md` →
      Write validity; example `ser/sereus/schemas/chat.qsql`.
- [ ] An always-on cadron in place first: a guest invitation needs a reachable machine, and three
      serving machines tolerate no absence (§6).
- [ ] Guest join in a browser, probably as a client node for a visit; a provider who keeps the record
      long-term joins as a serving member.
- [ ] The owner can see which machines keep the record and whose they are, end a guest's access, and
      delete (not edit) a guest's entry.

### 7. Publishing

- [ ] Self-hosting works from a clone or `npm install`, with the steps in `apps/web/README.md`.
- [ ] `apps/web/publish.sh`, modeled on `site/publish.sh`, publishes a build under `sereus.org/health/`.
- [ ] The hosted app answers or forwards `/health/invite/<token>` to `Join`.

## Decided

- **Catalog management is owner-only, for now** (2026-12-24). Later, an invited party should be able
  to have full permissions — Sereus itself puts no limit on what a member writes; any limit is health's
  schema. That means the write rules will need a per-member level ("guest" or "full"), not just
  owner versus everyone else (`docs/STATUS.md` → Write validity).
- **A browser can start a record of its own** (2026-12-24), not only join one: story 03, `Join`,
  `GettingStarted`.
- **Hosting** (2026-12-25): anyone can host the web app themselves, by cloning or `npm install`, and
  it is also published on `sereus.org` (under `/health/`, path to be chosen) by its own publish script
  in `apps/web`, modeled on `site/publish.sh`. Hosting on `sereus.org` is also what lets one invitation
  link open the phone app where installed and the web app everywhere else, and keeps starter-catalog
  fetches same-origin.
- **Invitations travel as a QR code or a link** (2026-12-25). `Join` scans a QR code with the
  computer's camera, accepts a pasted code or link, and is where an invitation link lands.
- **Sereus 3.0.2** (2026-12-24): the phone moved first (`docs/sereus-findings.md` §9). A party's machines
  must all run the same Quereus, so the web app is built on the 3.0 wave from the start —
  `@serfab/cadre-core` ^3.0.2, `@optimystic/*` 1.35.0 exact, `@quereus/*` ^6.4.0 — and must stay in
  step with `apps/mobile/use-stack.sh` whenever either moves.
- **SvelteKit** (2026-12-24), as bonum uses: the proven path for this stack in a browser, and nothing in
  `health-core` depends on React. The web and mobile apps share the core, not UI code.

## Open questions

- **Starter catalogs and CORS.** sereus.org sends no `Access-Control-Allow-Origin`, so a browser can
  fetch its catalogs only from a page sereus.org serves. The web app therefore serves `site/catalogs` at
  its own `catalogs/` (dev server and every build): published under sereus.org/health that is the same
  files; a self-hosted build carries the copy it was built with. A CORS header on
  `sereus.org/health/catalogs/` would let every build read the live ones instead.
- **The browser needs a machine it can reach** to redeem an invitation. A phone accepts no inbound
  connections, so the owner needs an always-on cadron or a relay first — story 01 already assumes the
  cadron, but `Join` should say so when nothing answers.
- Does the web target need the AI assistant? No web story uses it.
- Mock data for the web target: reuse `mock/data/*.happy.json`, or add desktop-specific variants.
