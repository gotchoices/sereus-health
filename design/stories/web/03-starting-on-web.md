# User Story: Starting a Record on the Web

## Story Overview
I want to start my health record from a browser, without first installing anything on a phone, so that
I can try Sereus Health — or keep my record — from wherever I am.

Context: Ana has heard about Sereus Health and wants to try it on her laptop. She has never installed
the phone app, and has no cadre. Everything she would do on a phone she can do here; this story covers
only how a record begins in a browser. What she does after that is the same as on the phone
([exploring](../mobile/01-exploring.md), [daily use](../mobile/02-daily.md)).

## Sequence
1. Ana opens Sereus Health in her browser. It tells her this browser has no record yet, and offers two
   ways forward: start a new record here, or join one she already has elsewhere.
2. She chooses to start a new record. The browser becomes the first cadron of a new cadre — hers — and
   the record is kept on this computer.
3. She is offered the same start as on the phone: import a starter catalog from sereus.org, import a
   catalog file, or start from scratch. She imports a small starter catalog.
4. She logs her first entry.
5. A week later she installs the app on her phone and joins it to the record she started on the
   laptop, the way [01-desktop](01-desktop.md) joins a browser to a phone's record but in the other
   direction. Both now hold one record.

**Alternative Path A: Only this browser holds it**
5.1. Ana keeps using only the laptop.
5.2. Her record is kept in this browser and nowhere else. The app tells her so in plain words, and that
     a second machine — her phone, or an always-on cadron — is what protects it if this computer, or
     this browser's stored data, is lost.

## Acceptance Criteria
- [ ] A browser with no record offers both starting a new record and joining an existing one.
- [ ] Starting a record makes this browser the first cadron of a new cadre, keeping the record here.
- [ ] A new record gets the same first-run choice as on the phone.
- [ ] A record started in a browser can later be joined by a phone, after which both hold one record.
- [ ] While the browser is the record's only machine, the app says so, and what a second machine would
      protect against.

## Variants
- happy: A new record started in a browser.
- empty: A browser with no record.
