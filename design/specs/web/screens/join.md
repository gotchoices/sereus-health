---
id: join
route: Join
variants: [happy, error]
description: The only screen of a browser with no record — start a new one, or join one elsewhere
---

# Join

A browser with no record has nothing else to show, so this is its only screen. It is also the page a
guest-invitation link lands on in a browser (`navigation.md` → Arriving from an invitation link).
Stories: `design/stories/web/01-desktop.md` (steps 1–4, alternatives B and C), `02-provider.md`
(step 2) and `03-starting-on-web.md` (steps 1–2).

## What the user sees first

- A plain statement that this browser has no record yet, and two ways forward.
- **Start a new record here.** The browser becomes the first cadron of a new cadre and keeps the record
  on this computer, then continues to `GettingStarted`. The user is told that until a second machine
  joins, this browser is the only place the record is kept.
- **Join a record you already have, or one you have been invited to.** Where an invitation comes from:
  - **Your own record:** on a phone or computer that already holds it, ask for an invitation for a
    new device (Settings → Sereus Connections), then bring it here.
  - **Someone else's record:** its owner sends you an invitation.
- Invitations travel out of band, as a QR code or a link, and both are accepted here:
  - **Scan a QR code** with this computer's camera, where it has one — the phone shows the code.
  - **Paste** an invitation, either the code itself or a link carrying it (copied from an email, say).
  - **Arrive by link** — opening an invitation link fills this screen in (`navigation.md` → Arriving
    from an invitation link).
- When arriving from an invitation link, the invitation is already filled in and its contents shown
  at once.

## Once an invitation is given

The screen says what kind of invitation it is, before anything is joined:

- **To the owner's own cadre** (a device invitation). The browser will become one of the owner's
  cadrons. The user chooses how:
  - **Keep the record on this computer** — the default, for the owner's own machine. It holds the
    record and keeps working when the owner's other machines are away.
  - **This is a computer I'm only borrowing** — it keeps none of the record, works only while one of
    the owner's machines is reachable, and is never something the owner's other machines wait on
    (`docs/sereus-findings.md` §4).
- **To someone else's record, as a guest.** The screen names whose record it is and states what a
  guest may do: read the whole record, add entries of their own, not change anyone else's. The
  invitation's expiry is shown if it has one.

The user confirms with **Join**. Nothing is joined before that, however the invitation arrived: a link
can be sent by anyone.

## While joining

Progress is shown in plain words, because a join can take a while when machines have to find each
other. The user can cancel.

## When it works

The record opens at History. A guest lands on History too, with the rail showing whose record it is.

## When it does not

Each says what happened and what the user can do next. None leaves a half-joined browser behind.

- **Expired**, or **already used** — which of the two, and that the user should ask for a new one.
- **Not an invitation** — the pasted text is something else. If it is recognisably the wrong Sereus
  code (a node code, an owner key), say what it is; never send an owner key anywhere.
- **Nobody answered** — no machine able to admit this browser could be reached. A phone accepts no
  inbound connections, so a browser can only join through an always-on cadron or a relay. For one's
  own cadre, say that this is what is missing; for a guest, that the owner's always-on machine seems to
  be down and the owner is the one who can fix it.
- **Borrowed computer, nothing reachable** — joining worked, but it keeps none of the record and none of
  the owner's machines is reachable, so there is nothing to show yet.

## Acceptance criteria

- [ ] A browser with no record shows only this screen, whatever address was opened.
- [ ] Starting a new record makes this browser the first cadron of a new cadre, says it is the only
      place the record is kept, and continues to `GettingStarted`.
- [ ] For joining, it explains where invitations come from, for one's own record and for someone else's.
- [ ] An invitation can be scanned as a QR code with the computer's camera, pasted as a code or as a
      link, or arrive filled in from an invitation link.
- [ ] Before joining, the user is told whether the invitation is to their own cadre or to someone
      else's record as a guest, and for a guest whose record it is and what a guest may do.
- [ ] Joining one's own cadre offers keeping the record on this computer (default) or borrowing it.
- [ ] Nothing is joined until the user confirms.
- [ ] An expired, used, unrecognised or unanswerable invitation is refused with which of those it was.
- [ ] After a successful join the record opens at History.
