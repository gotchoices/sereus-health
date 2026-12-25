---
id: join
route: Join
variants: [happy, error]
description: The only screen of a browser in no cadre — explains why, takes an invitation, and joins
---

# Join

A browser that is part of no cadre can show no record, so this is the only screen it has. It is also
the page a guest-invitation link lands on in a browser (`navigation.md` → Arriving from an invitation
link). Stories: `design/stories/web/01-desktop.md` (steps 1–4, alternatives B and C) and
`02-provider.md` (step 2).

## What the user sees first

- A plain statement that this browser is not yet part of any cadre, and that reaching a record means
  being invited into one.
- Where an invitation comes from, in both directions:
  - **Your own record:** on a phone or computer that already holds it, ask for an invitation for a
    new device (Settings → Sereus Connections), then bring it here.
  - **Someone else's record:** its owner sends you an invitation.
- A field to paste an invitation, and — where this computer has a camera — a way to scan the code the
  phone shows. Getting an invitation from a phone to a desktop is the awkward step in this flow; see
  the open question in `STATUS.md`.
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

- [ ] A browser in no cadre shows only this screen, whatever address was opened.
- [ ] It explains where invitations come from, for one's own record and for someone else's.
- [ ] An invitation can be pasted, scanned where the computer has a camera, or arrive filled in from an
      invitation link.
- [ ] Before joining, the user is told whether the invitation is to their own cadre or to someone
      else's record as a guest, and for a guest whose record it is and what a guest may do.
- [ ] Joining one's own cadre offers keeping the record on this computer (default) or borrowing it.
- [ ] Nothing is joined until the user confirms.
- [ ] An expired, used, unrecognised or unanswerable invitation is refused with which of those it was.
- [ ] After a successful join the record opens at History.
