## Sereus Health – General (Web)

What holds across the web app. Where the phone's rule applies unchanged it is cited, not repeated;
`design/specs/mobile/global/general.md` is authoritative for those.

### Carried over from the phone, unchanged

- **Time and timestamps** — instants stored in UTC, shown in the zone where the entry was made.
- **Filters** — search toggles, including *With documents*.
- **Documents** — attaching, opening, removing, and the two words for where a document is kept
  ("Kept on another cadron too" / "Only on this device"), never presenting the second as the first.
- **Teaching Sereus's vocabulary** — cadre, cadron, guest, used plainly once explained.
- **Inline creation** — wherever the user picks a catalog entity they can also create one.

### Who is looking

The same screen reads differently depending on whose record it is and how this browser belongs to
it (`navigation.md` → Who is using it):

- **Whose record** is always visible. A clinician may open several patients' records in one day.
- **A guest** sees a plain statement of what a guest may do: read everything in the record, add
  entries of their own, and not change anyone else's.
- **A borrowed computer** says that it keeps none of the record, and that it works only while another
  of the owner's machines can be reached.

### Who made an entry

A record can have more than one author once a guest has written to it (`domain/logging.md` →
Attribution).

- An entry made by someone other than the viewer shows who made it, in History and on the entry.
  The owner's own entries carry no label: the common case stays uncluttered.
- An entry the viewer may not alter opens **read-only**, with a line saying whose it is, rather than
  as a form whose save will be refused.
- The owner viewing a guest's entry may **delete** it but not edit it, and is told why: editing would
  leave words in the guest's name that the guest did not write.

### A wide window

The point of a desktop is seeing more at once (story 01). On a wide window:

- **History and the open entry sit side by side.** Opening an entry does not hide the list.
- **A graph can be kept open beside History**, so a measurement can be read against the entries that
  produced it.
- **Documents open at a readable size**: in a new browser tab where the browser can display them,
  otherwise as a download.
- On a narrow window everything still works, one pane at a time.

### The keyboard

A desktop user should not need the mouse for the common work:

- Every control is reachable with Tab, in reading order, with visible focus.
- Esc closes a dialog or cancels an edit; Enter submits a single-line field; Ctrl+Enter (⌘+Enter on a
  Mac) saves the entry being edited.
- A comment field takes as much as the user types — long notes are the reason to be at a keyboard.

### Files in a browser

- **Backups download** as a file, and a restore starts by choosing one. The phone's Downloads folder
  and storage permission have no equivalent here.
- **Documents attach** by choosing a file, or by dropping one onto the entry. There is no photographing
  a document on the web; the phone remains the camera.

### Out of touch

When no other machine of the cadre can be reached, a banner says so plainly and stays until that
changes (story 01, alternative A).

- On a machine that **keeps the record**, everything still works; anything written is kept and sent
  once something is reachable.
- On a **borrowed computer**, which keeps none of the record, the banner says it cannot show the record
  until one of the owner's machines is reachable, rather than showing an empty one.

### Not on the web, for now

The assistant and its setup, reminders, and photographing documents. None appears in the web stories.
