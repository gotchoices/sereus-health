# User Story: A Provider Reads the Record and Adds to It

## Story Overview
I want a clinician I am seeing to read my record and write their own findings into it, so that what
they observe becomes part of my history rather than something kept in their system that I never see
again — and without giving them the power to change what I recorded.

Context: Bob is going to see Dr. Osei, who has no Sereus Health account and will not install
anything: they will open a browser. Bob is the owner of his record. Dr. Osei is a **guest** — a
member of Bob's private record who is not one of Bob's own machines, admitted by Bob and removable
by him.

Two things follow from how a shared record works, and the app should not pretend otherwise. A member
of a record **reads all of it**: that is what membership is, and nothing is hidden from a member.
What *can* be governed is writing, so that is where the record's rules do their work. The rules say a
guest may add entries of their own and may not alter anyone else's, and that is a statement about
what a **valid** entry is, not about what a screen offers — a write that breaks it is rejected by the
machines keeping the record, whatever software proposed it (`domain/logging.md` → Who may change an
entry).

## Sequence
1. In the appointment, Bob invites Dr. Osei to his record. He is told plainly what he is granting:
   Dr. Osei will be able to read his whole record, and to add entries of their own. He is told the
   invitation is good for a short while, and that he can end the access himself at any time.
2. Dr. Osei opens the invitation in a browser and accepts it. They are told whose record this is, that
   they are a guest in it, and what a guest may do.
3. They review Bob's history: what he has logged, the measurements he has recorded, and the documents
   he has kept — the lab report from last month, read at full size.
4. They look at a graph of the measurement they came to discuss, over the past year.
5. They add their own entry: their observations from the visit, and what they have asked Bob to do.
   The entry is plainly theirs — the record shows who made it, and Bob can see at a glance which parts
   of his history came from him and which from a provider.
6. They notice a value Bob typed in wrongly two weeks ago. They cannot correct it: it is Bob's entry,
   and altering another member's entry is not a valid write. They record what they believe the correct
   value to be in their own entry, and tell Bob, who corrects his own.
7. The visit ends. Bob ends Dr. Osei's access. Their machine can no longer reach the record.
8. What Dr. Osei wrote is still there. Ending access stops someone reading and writing from then on; it
   does not reach back and unsay what they already said. If Bob decides the visit note does not belong
   in his record, he deletes it himself — it is his record — but he cannot rewrite it and leave it
   attributed to Dr. Osei.

**Alternative Path A: The access simply expires**
7.1. Bob forgets to end the access.
7.2. It lapses on its own when the invitation's time is up, and Dr. Osei's machine stops being able to
     reach the record.

**Alternative Path B: A guest's software misbehaves**
6.1. Dr. Osei's software, through fault or design, tries to change one of Bob's entries.
6.2. The write is invalid, and the machines keeping Bob's record reject it. His history is unchanged.
6.3. Bob did not have to be watching for this, and it did not depend on the clinician's software being
     well behaved.

**Alternative Path C: The provider helps keep the record**
7.1. Dr. Osei's practice already runs an always-on machine for its Sereus-aware software, and Bob's
     record would be safer for being kept somewhere besides his phone and his one cadron.
7.2. Rather than ending the access after the visit, Bob leaves Dr. Osei a member, and their machine
     holds the record alongside his own machines.
7.3. Bob's record is now kept in more places, and is readable when his own machines are not. The terms
     have not changed: a guest that hosts the record still may not alter his entries, and he can still
     end the arrangement.
7.4. Bob can see which machines keep his record and who they belong to, so "where my record lives" is
     never a thing he has to take on trust.

**Alternative Path D: Bob would rather hand over a copy**
1.1. Bob is seeing someone once and does not want them in his record at all.
1.2. He gives them a backup of his record instead, which they keep and he does not have to revoke.
1.3. Nothing they do with it reaches his record, and nothing they learn later comes back to it either.

## Acceptance Criteria
- [ ] The owner can admit a guest, and before doing so is told that a guest reads the whole record and
      can add entries of their own.
- [ ] A guest can accept an invitation in a browser, with no account and nothing installed.
- [ ] A guest is told whose record it is, that they are a guest, and what a guest may do.
- [ ] A guest can read the record: entries, recorded measurements, documents and graphs.
- [ ] A guest can add entries of their own.
- [ ] Every entry shows who made it, and the owner can tell his own entries from a provider's.
- [ ] A guest cannot alter or delete another member's entries. This holds when the guest's own software
      attempts it: such a write is invalid and is rejected, rather than merely being absent from the
      guest's screen.
- [ ] The owner can end a guest's access at any time, and it also lapses on its own.
- [ ] Entries a guest made remain in the record after their access ends; the owner can delete them, and
      cannot alter them while leaving them attributed to the guest.
- [ ] A guest may remain a member and keep the record on their own machine; the owner can see which
      machines keep his record and whose they are, and can end the arrangement.

## Variants
- happy: A guest reviews the record and adds an entry of their own.
- empty: A record with no provider entries yet — the owner has never admitted a guest.
- error: A guest's attempt to change another member's entry is rejected.
