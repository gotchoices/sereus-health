# STATUS (web)

The **web** target: health's record reached from a browser. The browser is a cadron in the owner's
cadre, or a guest's machine, running the same `@serfab/health-core` as the phone. Stories:
`design/stories/web/` (01 the owner at a desktop, 02 a provider). Stack facts this rests on, with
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

- [ ] `apps/web` on bonum's stack, consuming `@serfab/health-core` source-direct.
- [ ] Wire `createMockModel` — no database, no node. Proves the core loads in a browser and shows the
      screen set at desktop size, at almost no risk.
- [ ] vitest for the web app's own code; contract tests already cover the model.

### 3. The live model, browser alone

- [ ] `createEdgeNode` over IndexedDB, with the core's `StrandHost` implemented for the browser (the
      phone's is `apps/mobile/src/db/index.ts`).
- [ ] The schema from `design/specs/domain/schema.qsql`, bundled as text.
- [ ] The browser founds its own record: logging, catalog, graphs, documents and backup working end to
      end, with no other machine.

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

## Decided

- **Sereus 3.0.2** (2026-12-24): the phone moved first (`docs/sereus-findings.md` §9). A party's machines
  must all run the same Quereus, so the web app is built on the 3.0 wave from the start —
  `@serfab/cadre-core` ^3.0.2, `@optimystic/*` 1.35.0 exact, `@quereus/*` ^6.4.0 — and must stay in
  step with `apps/mobile/use-stack.sh` whenever either moves.
- **SvelteKit** (2026-12-24), as bonum uses: the proven path for this stack in a browser, and nothing in
  `health-core` depends on React. The web and mobile apps share the core, not UI code.

## Open questions

- **Getting an invitation from a phone to a desktop** — partly settled. The stack has no network
  handoff: the person carries the text, in both directions for a targeted invitation, once for an open
  one (`docs/sereus-findings.md` §3). For an owner adding their own desktop, an open invitation (one
  carry, as bonum does) is the lighter flow; copying to oneself or scanning with a webcam are the
  carriers. Still open: whether that is acceptable, or worth asking upstream for a handoff.
- **The browser needs a machine it can reach** to redeem an invitation. A phone accepts no inbound
  connections, so the owner needs an always-on cadron or a relay first — story 01 already assumes the
  cadron, but `Join` should say so when nothing answers.
- **Guests and the catalog.** A guest's entry can use the owner's catalog items, but can a guest add a
  catalog item? The write rules in `domain/logging.md` cover entries only. The specs make catalog
  management owner-only for now.
- **Should the web ever start a record of its own**, for someone with no phone? Neither story has it.
  Step 3 has the browser found a record alone, but as a development stage, not a product behaviour.
- **Where the web app is served**, and how `https://sereus.org/health/invite/<token>` hands off to
  `Join` (`navigation.md` → Arriving from an invitation link). The static landing site lives in
  `web/` and publishes to `sereus.org/health`.

- Does the web target need the AI assistant? Not in either story.
- Mock data for the web target: reuse `mock/data/*.happy.json`, or add desktop-specific variants.
