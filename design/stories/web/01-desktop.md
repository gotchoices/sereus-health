# User Story: The Record on a Desktop

## Story Overview
I want to reach the same health record from a computer, with a full screen and a keyboard, so that the
work that is awkward on a phone — reading a report, writing more than a sentence, looking at a long
stretch of history — is comfortable, without my record living anywhere new.

Context: Bob has been [using the app daily](../mobile/02-daily.md) on his phone and has
[networked his data](../mobile/10-networking.md), so his cadre is his phone and an always-on cadron.
Nothing here is a second copy of his record or an export of it: the browser becomes one more cadron in
the same cadre, holding the record the way his phone does.

## Sequence
1. Bob opens Sereus Health in the browser on his desktop. It tells him this browser is not yet part of
   any cadre, and that to reach his record it has to be invited into one.
2. On his phone, which already holds his record, he asks for an invitation for a new device. The phone
   explains what the invitation does — it admits one more machine to his cadre and grants nothing else
   — and gives him the invitation to carry: text he can copy, or a code to scan.
3. He gives the invitation to the browser. The browser redeems it and joins his cadre.
4. His record is there — the same catalog, the same history, the same documents. He imported nothing,
   and he was never asked to.
5. He reviews the last few months of history. The larger screen shows far more of it at once than his
   phone does, and he can read a lab report at a size he can actually read.
6. He adds an entry he had been putting off because it needed a long comment, and types it properly.
7. He looks at a graph alongside the history it came from, rather than one after the other.
8. The entry he just made appears on his phone. He changed one record from two places, not two records.

**Alternative Path A: Nothing else is reachable**
4.1. Bob's phone is off and his always-on cadron is down.
4.2. The browser shows him the record as it last knew it — it is a cadron and holds the record itself,
     not a view of somebody else's — and says plainly that it is not in touch with his other machines.
4.3. He can read, and anything he writes is kept and sent on once something is reachable again.

**Alternative Path B: The invitation will not work**
3.1. Bob pastes an invitation that has already been used, or that has expired.
3.2. The browser tells him which of the two it is, and that he can ask his phone for another.

**Alternative Path C: A computer that is not his**
1.1. Bob is at a library machine and wants to look something up in his record, briefly.
1.2. When joining, he says this is a computer he is only borrowing. The browser joins as a machine
     that **keeps none of his record**: it reads and writes through his other machines instead of
     holding a copy, so there is no record on it to leave behind.
1.3. Because it holds nothing itself, it works only while one of his machines that does is reachable.
     His always-on cadron is, so he looks up what he needed.
1.4. A machine like this is never one his other machines wait on, so closing the tab without ceremony
     does not slow or stall anything they write.
1.5. When he is done he tells the browser he is finished with this computer, and it forgets what little
     it did keep — its identity in his cadre. From his phone he then removes the machine from his
     cadre, because forgetting on the library computer does not by itself tell his other machines it
     is gone.

## Acceptance Criteria
- [ ] A browser that is not part of a cadre explains so, and says what it needs in order to reach the
      record.
- [ ] The owner can create a device invitation from a machine that already holds the record, and is
      told what the invitation admits.
- [ ] A browser redeems an invitation and becomes a cadron of that cadre.
- [ ] Once admitted, the record is present without any import, export or file being moved by the user.
- [ ] The record shown is the same record: an entry made in the browser appears on the phone, and one
      made on the phone appears in the browser.
- [ ] An invitation that is expired or already used is refused with which of the two it was.
- [ ] When no other machine of the cadre is reachable, the browser says so plainly, still shows the
      record it holds, and keeps anything written until it can be sent.
- [ ] On a computer the user is only borrowing, the browser can join as a machine that keeps none of the
      record, and says that it needs another of the user's machines to be reachable to work.
- [ ] Such a machine never holds up writes made by the user's other machines.
- [ ] The user can make a browser forget its place in the cadre; the user is told that removing the
      machine from the cadre is a separate act done from another of their machines.

## Variants
- happy: A browser redeems an invitation and shows the record.
- empty: A browser that belongs to no cadre.
- error: No other machine of the cadre is reachable; a spent or expired invitation.
