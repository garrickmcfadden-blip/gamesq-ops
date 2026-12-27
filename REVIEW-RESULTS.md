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
