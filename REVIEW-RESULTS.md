# One-file review and provider follow-up

December 27, 2026 UTC · [Operating guide](DAILY-BRIEF.md) · [Previous release](FILE-CHECK-RESULTS.md)

The previous production revision was `531a4c1`. The isolated release build used Git tree `ed2ab6a6524497158f3d0e6909a4f3ae669d7d11`. The guide, report, optional volume test and [comparison record](tests/scenarios/review-comparisons.json) accompany the release. All files, dates, people and payments in the rehearsal were fictional.

## What we compared

The [CASEpeer review report](https://supportcenter.casepeer.com/en/articles/9344077-case-review-report) and [open cases report](https://supportcenter.casepeer.com/en/articles/9344106-open-cases-report) illustrate shared review history and the ability to act from a filtered report. The [communication date guidance](https://supportcenter.casepeer.com/en/articles/9344130-how-is-the-date-in-the-client-communication-column-triggered-in-reports) shows why the definition matters. GAMESQ separates a completed conversation from other activity and its log date.

The [CASEpeer medical requests report](https://supportcenter.casepeer.com/en/articles/9344101-medical-requests-report) and [provider records status](https://supportcenter.casepeer.com/en/articles/9343827-update-the-records-status) show the value of per-provider tracking. GAMESQ can now distinguish two different request dates on the same file. A file completion mark cannot verify which response arrived.

Three separate AI reviewers received anonymized descriptions of two jobs. For each screen comparison they saw two Mission Control builds with varied side placement. Each verdict reflects those examples. Competitor accounts were not exercised. The screen pairs compare against our previous release. These checks do not establish product-wide superiority or human time savings.

| Round | Written jobs preferred | Screen pairs preferred | Follow-through |
|---|---|---|---|
| 1 | 2 of 2 | 4 of 5, phone inconclusive | Keep controls visible and support an optional private bookmark. |
| 2 | 2 of 2 | 5 of 5 | Show the size of the selected group, distinguish log date from conversation date and expose existing matching tasks. |
| 3 | 2 of 2 | 5 of 5 | Keep receipt uncertainty visible. Preserve provider filters on a return from the file. Test corrections that move a request to another group. |

The third round showed the selected task-gap group on the phone. Earlier rounds showed the full list. The return shortcut was added after the third comparison and tested separately.

## Release checks

Follow the [isolated rehearsal instructions](README.md#fictional-browser-checks). The build uses a loopback address and dummy credentials. The browser intercepts backend calls and rejects unmapped requests.

- 264 offline tests, lint, TypeScript and the production build passed. The application reports 289 kB of first-load JavaScript, up from 278 kB.
- All 28 browser regression scripts passed on the full rerun. An earlier run stopped when a local Comet process failed to load its browser framework. The release build stayed unchanged for the rerun.
- The eight-job benchmark passed 32 of 32 runs with 242 screen observations. All 20 timing and change-detection exercises passed.
- 48 automated axe scans reported zero failing nodes and 51 contrast items requiring review. The [additional checks](tests/browser/contrast.cjs) sampled the labels and controls, sign-in image, search results and arrows. Review instructions and actions measured at least 5.98 to 1 on the tested desktop and phone. Keyboard checks covered seven viewport sizes. These samples cannot establish accessibility for every state or device.
- [Review tests](tests/browser/file-review.cjs) exercise seven selected files out of twelve, a changed task owner, a changed contact entry, denied and canceled reads, a repair that clears the filter and an explicit two-edit sequence. Checking progress alone writes no case rows.
- [Bookmark tests](tests/browser/review-bookmark.cjs) cover reload, changed facts, sign-out, day rollover, unavailable storage, clearing and the staff view. The [request tests](tests/browser/request-ages.cjs) cover missing dates, old labels, multiple dates, task matching, navigation, wrong drafts, race conditions and lost receipts.
- The [volume test](tests/browser/review-volume.cjs) selected 600 files on a phone, checked one and set one aside. A 601st matching file arrived, the data reordered and the tab reloaded. The review resumed on the original third file with one checked, one aside and 598 to check. It made 68 intercepted reads and zero writes. Reproduce this with `node tests/browser/review-volume.cjs` in the isolated build.
- New screens were exercised at 320, 390, 768, 1024 and 1440 CSS pixels. The phone tests also checked whether the review actions were visible and reachable.

## Limits to keep visible

A check compares four sets of records at the time the user asks. They are separate reads. Later changes, other activity and the official calendar still need independent attention. The same-day bookmark stores fingerprints and positions in session storage only when selected. It is a convenience for one attorney in one tab. It cannot transfer reviews to staff, preserve edits or establish an audit trail. A closed or unavailable file remains separate.

The request date is an explicitly tagged day in the existing waiting item age field. Old text is preserved. The application verifies the saved row before editing and uses its existing version field for the conditional update. A concurrent writer that bypasses version changes can still race this operation. Provider matching uses the same file and a normalized full name. Suggested task titles may repeat or be edited. A waiting item alone cannot prove nonreceipt. Check the response before following up.

No database migration, permission change, external reminder, automated client contact or live matter operation was part of this release. Hiding attorney tools in the staff interface does not restrict existing database access.

## Choosing the correct file and task

The follow-up to production revision `71b3c07` uses isolated application tree `319099f3e3a10747775f15fbb303229ec1520c02`. The test fixture includes two crashes with the same client name and title, a different client sharing a claim, a closed file and an archived file. The task rehearsal repeats the same appointment name across two crashes and two due dates. A separate test deliberately duplicates every task detail except its internal identifier.

### What informed the design

[Clio’s matter numbering options](https://help.clio.com/hc/en-us/articles/9286019831707-Matter-Numbering-Scheme) allow distinct matter numbers and configurable names. [Clio’s task guidance](https://help.clio.com/hc/en-150/articles/9204917906971-Create-and-Edit-Tasks) describes creating tasks globally and from a matter. In Mission Control, a short reference helps distinguish otherwise similar choices. The saved-task shortcut uses the full identifier returned after the system verifies the save. It never looks a task up by its wording.

[CASEpeer’s search guidance](https://supportcenter.casepeer.com/en/articles/9343416-standard-case-search) distinguishes an open-file search from a search across statuses. [Its linking workflow](https://supportcenter.casepeer.com/en/articles/9343723-link-a-case-with-an-existing-case) helps a team see related cases. In GAMESQ’s review, comparison shows direct name or claim matches across loaded statuses. It cannot link, merge, reactivate or clear conflicts. Only open cases enter the active file review.

Five independent AI reviewers assessed the [blind comparisons](tests/scenarios/identity-comparisons.json). The written jobs used anonymized descriptions based on the vendor materials above. The images compared GAMESQ versions. The first three rounds each favored the proposed approach on both written jobs. The last two focused on staff handoff. No competitor production account or live client file was used. The tasks, screenshot positions and framing affect these results.

| Round | GAMESQ version preferred in visual pairs | What the review changed |
|---|---|---|
| 1 | 6 of 6 | Keep the selected file visible on a phone when the screen has room. |
| 2 | 7 of 7 | Lead matching choices with a short reference. Provide a way back to the file after saving. |
| 3 | 7 of 7 | Carry the identifying details through handoff. Test long names and claims. |
| 4 | 7 of 7 | Repeat the owner and exact due time. Use the verified task ID to open the new task. |
| 5 | 5 of 5 | Exercise save, completion and undo directly. Screenshots alone cannot verify those actions. |

Only the last phone comparison in rounds 2 and 3 used the first design as its baseline. In round 5, four comparisons used the preceding handoff design. The other screen pairs used the previous production version. An earlier phone directory comparison showed different scroll positions. The keyboard and status markup corrections came after the visual comparisons.

### Verification of the handoff

- 272 offline tests passed, along with ESLint, TypeScript and the optimized production build. The application reports 292 kB first load. The 15 file identity and task plan tests also passed with Phoenix, New York and Auckland time settings.
- All 34 browser scripts passed in the full release run, with 100 synthetic browser sessions. The 58 screen scans and nine targeted receipt scans covered 67 states and viewport combinations.
- The eight-workflow rehearsal passed 32 of 32 runs with 242 screenshot observations. All 20 timing scenarios passed. The [600-file exercise](tests/browser/review-volume.cjs) preserved a paused review with no writes.
- [Compare files](tests/browser/compare-files.cjs) made zero changes during comparison. A deliberate assignment wrote one task to the intended matter. [The queue exercise](tests/browser/task-identity.cjs) completed and undid three tasks at each of 320, 390 and 1440 CSS pixels. The other crash stayed untouched. Calendar downloads omitted names, claim numbers, file IDs and task wording.
- [Receipt checks](tests/browser/receipt-choice.cjs) opened the newly created row when another task had identical details. A deliberately incorrect response produced no shortcut and blocked another save. The controller provides a task for use by the interface only after the existing save, readback and identity checks have passed.
- [The comparison stress test](tests/browser/identity-volume.cjs) exercised 27 related files, long names, long claims, missing dates and five viewport sizes. An earlier attempt found horizontal overflow in Assigned work. The corrected layout fits the tested widths. The short reference stays above the list only when there is sufficient height.
- A fast keyboard selection exposed a delayed focus change. [The repeatable test](tests/browser/navigation-focus.cjs) holds a navigation frame until a row has focus. It reproduced the issue and passed after the correction in both roles at three screen sizes. A separate Comet launch failed to load its browser framework during the focused checks. The same checks passed on the unchanged build when rerun.
- The main audit ran 58 axe scans with zero failing nodes and 57 contrast items requiring review. An additional scan found a conflicting landmark role on the completion notice. After correction, nine checks across save, completion and recovery reported zero failing nodes. Five items needed contrast verification in that run. The completion notice’s text and controls measured at least 9.61 to 1 at the three tested widths. Labels, buttons and keyboard focus were sampled. This is not an accessibility certification.

**Scope.** The comparison only covers loaded direct matches. Different spellings and absent or placeholder values can leave a match undiscovered. Claim punctuation can differ. A file reference may change as the loaded set changes. Never use one for a permanent matter number. A matching name or claim does not establish identity, a conflict, or duplicate status. Confirm the source file before changing anything. The staff interface shows identifying details for the task at hand. Database permissions are unchanged. The tests used fictional records exclusively.
