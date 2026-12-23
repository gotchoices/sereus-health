# User Story: Catalog and Backup

## Story Overview
I want to share my catalog setup with others, quickly populate my catalog from external sources, and back up all my data.

Context: Bob has been [using the app daily](02-daily.md) and has built up a useful catalog of items. He wants to protect his data and help others get started faster.

## Sequence

### Catalog Export/Import

**Sharing Catalog with a Friend**
1. Bob's friend Alice is starting to use the app.
2. Bob finds an export option and exports his catalog.
3. The export includes his types, categories, items, bundles, and quantifiers—no personal log data.
4. He shares the file with Alice.
5. Alice imports it.
6. She now has all of Bob's items and bundles ready to use.
7. She imports it again by mistake—no duplicates are created.

**Power User: Bulk Import from External Source**
8. Bob wants to quickly add many food items to his catalog.
9. He searches the internet for a list of common foods.
10. He creates or downloads a simple YAML file describing items to add.
11. He imports the YAML file.
12. All the items are added to his catalog.
13. He repeats this for exercises, conditions, and outcomes he found online.

### Backup / Restore

**Backing up everything**
14. Bob finds the Backup function. He is offered a choice of what to include: his whole record, or just
    his log history.
15. He chooses his whole record. He has only a few small documents, so the backup simply runs.
16. It holds his catalog, his log history, and the documents attached to his entries. He is told how
    large it turned out.
17. He saves it somewhere safe (e.g., cloud storage).
18. Later, when he gets a new phone, he installs the app.
19. He imports his backup file.
20. His catalog, his history and his attached documents are all available again — on a phone that has
    never been part of his network and with nothing else of his reachable.

**Alternative Path: A record too heavy to back up from the phone**
15.1. A year on, Bob's record holds imaging reports and years of scanned paperwork, and most of those
      documents are not on his phone.
15.2. When he chooses to back up his whole record the app says so plainly: how much it would have to
      collect first, that collecting it here will be slow, and that one of his always-on cadrons can do
      the same backup far better.
15.3. It offers him three ways forward — go ahead anyway, back up just his log history instead, or stop.
      Nothing is decided for him.
15.4. He has time, so he goes ahead. He can watch it work through the documents, and stopping part-way
      leaves him with no file rather than a half-written one he might later mistake for a backup.
15.5. Another time he takes the advice and runs the whole-record backup from his cadron instead. It
      produces the same kind of file, and he restores from it the same way.

**Backing up the log history only**
21. Another time Bob wants a quick snapshot of just what he has logged, small enough to keep a lot of.
22. He chooses the log-history backup. It holds his entries and the catalog they refer to, so it can be
    restored on its own, but none of his documents. It never has to collect anything first, so it is
    quick wherever he runs it.
23. It is small, so he takes one every month and keeps them all.

**Sending logs to someone who doesn't use the app**
24. Bob's doctor wants to see his exercise entries in a spreadsheet, so Bob exports those entries as CSV
    (see [import/export](06-imp-exp.md)).
25. The CSV holds log entries only — dates, items, values and comments. It carries no documents and no
    catalog of its own, and it is not something the app reads back in.

## Acceptance Criteria
- [ ] User can export catalog to YAML
- [ ] User can import catalog from the canonical app format (YAML; idempotent)
- [ ] User can choose what a backup includes: the **whole record** (catalog + log history + attached
      documents) or the **log history only** (catalog + entries, no documents)
- [ ] A whole-record backup can be run from the phone; it is never refused there
- [ ] Before running one, if documents would have to be collected first, the user is told how much and
      that a cadron would do it better, and is offered: proceed, log history only, or stop
- [ ] A whole-record backup can be run from a cadron and produces a file the phone restores from
- [ ] A whole-record backup restores attached documents onto a phone that has never been part of the
      user's network, with nothing else of theirs reachable
- [ ] The user is told how large a whole-record backup turned out
- [ ] An interrupted backup leaves no file, rather than an incomplete one
- [ ] A log-history backup never has to collect documents first and is quick on any device
- [ ] User can import backup from the canonical app format (YAML; idempotent); optional
      clear-first to fully replace local data
- [ ] Import shows preview before committing
- [ ] CSV export covers log entries only, is export-only, and carries no documents
