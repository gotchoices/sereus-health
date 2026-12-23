# User Story: Networking the Data

## Story Overview
I want to be able to network my data with my healthcare professionals and several other trusted parties.  This will give me better safety for my data and will allow real-time access to my data.

Context: Bob has already been [using the app daily](02-daily.md) for some time.  He now wants to use his data for his benefit.

He learns that Sereus Health is built on [sereus fabric](sereus.org).  This means he can share his database with other peers/nodes in order to get safer data storage and share data in real time with providers.

## Sequence
1. Bob has already logged into a sereus node provider and stood up a node which he controls.  In that context, he has generated a QR code for the node ID.
2. He scans the QR with his phone camera.
3. The deep link launches Sereus Health and offers to **claim** the scanned machine for him. In plain
   words it says what that means: the machines that keep his record are his **cadre**, and each one —
   this phone included — is a **cadron**. He confirms with OK.
4. The app returns to normal operation.
5. Bob wants to confirm the node was added so he goes to his settings page.  He sees a section for Sereus.
6. Entering the page, he sees his cadre consists of two cadrons: his phone and the one he just claimed.
   The words are simply used now, not explained again.

**Alternative Path A: Adding Guest Nodes
7.1. On his next visit to his doctor, Bob finds out that his doctor also has sereus-aware software.
7.2. The receptionist generates a QR for Bob to scan.  Just like adding his own cadrons, the app prompts
     Bob to add this new node.  This time it is a **guest** — the app's word for another party sharing
     his record, rather than a machine he controls.
7.3. He confirms addition of the node.
7.4. Now in his settings page, he can see the whole **cohort** — every machine serving this shared
     record: his two cadrons and the several that make up his doctor's cadre. Again the word is
     explained the first time he meets it.
7.5. Now his data is stored distributed across many systems.  He feels more secure that it won't be lost.  Also, his doctor can review his progress more easily.
7.6. Any time Bob wants, he can remove this doctor's cadre and/or add other guest nodes to his network.

**Alternative Path B: Somewhere for his documents**
8.1. Bob attaches a lab report to an entry (see [documents](11-documents.md)). The app shows that report
     as still only on this phone.
8.2. Shortly after, with his own always-on cadron reachable, the same report shows as kept in more than
     one place.
8.3. Bob realises his network is doing something he had thought of only as "safer storage in general":
     documents are large, and they need a cadron with room for them before a second copy exists anywhere.
8.4. Had he never claimed a cadron, his record would still work and he could still attach documents, but
     each would exist in one place only, and losing his phone would lose them.

## Acceptance Criteria
- [ ] The user can add machines to strengthen his network
- [ ] These can be his own cadrons or guests (another party's machines)
- [ ] For an attached document the user can tell whether a copy exists beyond this phone, and the app
      never shows "only here" as though it were "kept elsewhere too"
- [ ] The app makes clear that attaching documents is a reason to have a cadron besides the phone
- [ ] Sereus's own words for the things the user is handling — cadre, cadron, cohort, claim, guest —
      are explained in plain language the first time the user meets each one, and then simply used
