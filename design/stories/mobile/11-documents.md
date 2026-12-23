# User Story: Documents in the Record

## Story Overview
I want the documents my health record actually consists of — lab results, imaging reports, letters from
my doctors — kept alongside the things I log myself, on the same timeline, so that my whole record is
in one place and I own it.

Context: Bob has been [using the app daily](02-daily.md) for some time and has
[networked his data](10-networking.md). Until now the app holds only what he typed in. But most of his
actual medical history arrives as paper and PDFs: a lab report after a blood draw, a radiologist's
reading, a specialist's letter. Those live scattered across patient portals he can't rely on and a
drawer at home. He wants them in his record.

## Sequence
1. Bob gets an email that his lab results are ready. He signs in to the lab's portal and downloads the
   report as a PDF to his phone.
2. In the app he starts a new entry and chooses the type he uses for medical records, then the category
   for lab work.
3. He selects the items for the tests that were run. It's the same panel he's had before, so it is
   already a bundle, and selecting it brings in each test.
4. He enters the value for each test from the report. For most of them he can see the normal range he
   set up when he created the item, so he can tell at a glance which results are out of range.
5. He sees a place on the entry to attach the report itself, and attaches the PDF he just downloaded.
   The entry now shows the report by name.
6. He sets the date back to the morning of the blood draw rather than today, because that is when the
   sample was taken.
7. He commits the entry. Alongside the attached report he can see whether it has been copied somewhere
   other than his phone yet. It hasn't — it only just arrived — so the app shows it as still only on
   this phone, and he knows it will be copied once one of his always-on cadrons is reachable.
8. A few minutes later the report shows as kept in more than one place. His numbers and the document
   they came from are now both part of his record.
9. Weeks later his doctor asks about that draw. Bob finds the entry in his history, taps the report,
   and reads the lab's own comments — the part the numbers alone don't say.

**Alternative Path A: A report on paper**
4.1. Bob's specialist hands him a two-page printed summary at the end of the visit.
4.2. He creates an entry for the visit and chooses to attach a document by photographing it.
4.3. He takes a picture of each page and both are attached to the entry.
4.4. Back to step 6.

**Alternative Path B: Letting the assistant read it**
3.1. Rather than typing each result, Bob opens the assistant, attaches the lab PDF and asks it to enter
     the results.
3.2. The assistant proposes an entry with each test and its value filled in, creating catalog items for
     the two tests he has never had before.
3.3. The proposal also includes keeping the report itself with the entry, so the document he showed the
     assistant becomes part of the record rather than being forgotten when he clears the conversation.
3.4. He corrects one value the assistant misread, approves the proposal, and the entry is created with
     the report attached.

**Alternative Path C: A document that isn't an event**
1.1. Bob wants his advance directive and his insurance card in the record too. Neither is something that
     happened on a date.
1.2. He creates an entry with no items at all — just the document, a comment saying what it is, and the
     date he signed it.
1.3. They appear in his history like anything else, and he can find them by filtering.

**Alternative Path D: Something too large**
5.1. After a CT scan Bob is given a disc and a download link holding the whole image series.
5.2. He tries to attach the full series and the app tells him it is too large to keep on his phone, and
     what the limit is.
5.3. He attaches the radiologist's written reading instead, which is what he and his doctors actually
     read, and notes in the comment where the full series can be obtained.

**Alternative Path E: Removing a document**
9.1. Bob attached the wrong file to an entry and wants it gone.
9.2. He removes the document from the entry. The app explains that it will be removed everywhere his
     record is kept, but that anyone he already shared a copy with keeps theirs.
9.3. He confirms, and the entry keeps its numbers and comment without the document.
9.4. Separately, deleting a whole entry takes its documents with it, on the same terms.

## Acceptance Criteria
- [ ] The user can attach one or more documents (PDFs, photographs of paper) to a log entry, either
      while creating it or later.
- [ ] A document can be captured from a file already on the device or taken with the camera.
- [ ] The user can open an attached document to read it.
- [ ] For each attached document the user can tell whether it is kept in more than one place or is still
      only on this phone, and the app never presents the second state as if it were the first.
- [ ] A document too large to keep is refused before it is attached, and the user is told the limit.
- [ ] Removing a document, or deleting its entry, removes it from the record; the user is told plainly
      that copies already shared elsewhere are not reached.
- [ ] A document attached in the assistant can become part of the record, rather than being lost when
      the conversation is cleared.
- [ ] An entry may consist of a document, a date and a comment with no items at all.
