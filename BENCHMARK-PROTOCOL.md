# Eight jobs in a two-person injury practice

Version 1 · December 27, 2026 UTC · Protocol and answer key for the coordinator

Use this protocol before collecting results. It fixes the work, comparison products, inputs, clocks and scoring. Keep this file, the seed code, prior scores and product identities away from blinded judges. The benchmark has two separate outputs. A desk review measures preferences between documented workflows. A hands-on test measures observed performance on identical work. Report each separately.

## Freeze the run

1. Record the protocol version, product builds, plans and add-ons, operator roles, date, device, browser and any setup each side requires. Keep both proposed fee bases and the seven-day review interval as fictional instructions for these files. They imply no fee rule, legal deadline or recommended treatment.
2. Use two synthetic users, Garrick for the attorney and Doug for staff. Share one fresh database between their isolated sessions for each job. Reset sessions, drafts, timers, saved filters, prior exports and the database before the next job. Retain first attempts and failures. Run both seeds on desktop at 1440 × 900 and phone at 390 × 844 CSS pixels. This gives 32 runs per product. Alternate the starting product between matched runs.
3. Give operators the task, the named client or claim when applicable, and the new information to enter. Withhold expected answers, internal IDs and database access. No hints about menus or shortcuts. Let each operator practice navigation on a separate file for the same length of time. The published seeds support regression checks. They cannot serve as unseen test data after disclosure. For a holdout, have a coordinator prepare and seal equivalent changed details and answers before testing, then report it separately.
4. Record the first uninterrupted attempt with elapsed wall time, taps or clicks, keyboard actions, detours, visible result, reload and second-user evidence where relevant. Start when the prompt and signed-in home screen are available. For job 2 start timing the return when the interruption ends. Stop at the final operator action that produces the correct state. Include waits for saves. Exclude verification by the scorer and jumps in the simulated clock. Keep uncapped elapsed time even when the budget is missed. Automation timings measure the harness. Only a timed operator can earn the speed point.

## Offline rehearsal

From the project root run `node tests/scenarios/seeds.cjs`. This checks the two fixtures with Node built-ins. No package install, browser, credentials, database, or wall clock is needed. To inspect one case or create a fresh run, use the following API.

```js
const { SEEDS, makeScenario, toWorkspace } = require('./tests/scenarios/seeds.cjs')
for (const key of SEEDS) {
  const { db, jobs, now, today, timezoneId, date, stamp } = makeScenario(key)
  const workspace = toWorkspace(db)
  console.log(key, now, timezoneId, workspace.matters.length, jobs.deadline.input.triggerDay)
}
```

`db` contains mutable rows for the [offline browser fixture](tests/browser/smoke.cjs). `toWorkspace(db)` snapshots those rows as workspace data for Node checks. Rebuild the snapshot after changing a row. `jobs[name].input` contains setup and entries. `jobs[name].expected` contains the immutable scoring key. Both keys also contain internal identifiers for the harness. Never render the scoring key to an operator.

Set the browser time zone to `America/Phoenix` and install the scenario clock **before initial navigation and synthetic session creation**. Use `TZ=America/Phoenix` for Node code that interprets instants as local dates. `date(n)` returns a calendar date n days from the Friday start. `stamp(n, hour, minute)` returns an instant with the Phoenix offset of −07:00, defaulting to noon. `now` is 08:00 local, 15:00 UTC. Supply the same time to the mock backend for new timestamps. Use a monotonic timer independent of this clock for elapsed time. Creating rows or shifting the mock clock alone earns no user-action credit.

Use the [fictional browser configuration](README.md#fictional-browser-checks) with loopback-only routing and a fresh profile. Reject unexpected requests, record writes, and keep calls, email, texts, calendar delivery and files in local test doubles. Do not use a connected workspace or actual client data. For simulated time jumps, keep mock authentication valid without contacting a service. The supplied seeds do not implement a notification service or a live calendar.

## Fixed acceptance checks

Each numbered check is worth one point only when all its conditions are demonstrated. Equivalent workflows qualify. Record every manual calculation, manual transfer and integration the operator used.

### 1. Morning triage · 60 seconds · `triage`

1. At 08:00 identify the client and purpose of the 08:45 event plus the separate 10:00 callback and its owner.
2. Find the two overdue tasks on active files. Report each owner and age, one and six calendar days. The owners switch in B. Exclude completed work and the closed and archived files.
3. On receiving the simulated confirmation that the callback was made, complete it exactly once. Verify the status after reload and its removal from both users' open team queues. The overdue tasks remain open.

### 2. Return to interrupted work · 30 seconds · `resume`

1. Enter the supplied draft in the original file without saving it. During the interruption read the claim number on the similarly named client's file, open the calendar and confirm the claim. Neither file should contain a newly committed note.
2. Return to the specific unfinished note and original client with every character intact. No retyping or clipboard reconstruction.
3. Save once. Reload and verify one matching note in the original file and none in the other. A warning that forces the user to discard the draft cannot satisfy check 2.

### 3. Rapid handoff · 90 seconds · `handoff`

1. Give Doug only the claim number and an instruction to take over. Identify the client, treatment stage and newest material change.
2. Open the clinic confirmation logged at 07:15. Resolve the conflict with the older phone report. The bill arrived and the visit notes are missing. Name the provider.
3. Assign Doug the specific request for the visit notes, due Monday at 09:00 local. Verify a single open task on the right matter in both sessions after reload.

### 4. Personal and treatment follow-up · 90 seconds · `followUp`

1. Find the promised personal question and the call-only preference after 16:00. Advance the synthetic clock to 16:15. Simulate an unanswered call without placing one.
2. Distinguish the provider-confirmed missed therapy visit from the later scheduled visit and the outstanding itemized bill. Name the provider and both visit dates.
3. Log the attempt, keep the prior conversation date and the bill open, and assign Doug the attendance check for Monday at 09:00. Verify the saved state. An attempted call must never become a completed conversation.

### 5. Locate stalled files · 90 seconds · `bottlenecks`

1. Inspect all 12 active matters. Find exactly the three waiting **more than 21 calendar days** since the first records order with records or bills still incomplete. This defines the records stage for this job. An edit today leaves the order age intact. Exclude the 21-day boundary, a 90-day-old file with a two-day-old order, closed and archived files.
2. For each file give the start day, elapsed days, responsible person, provider and missing documents. Check both completion flags and the provider request. A count alone earns no credit.
3. The scorer now confirms receipt of the outstanding clinic visit notes for `resolveId`. Record completion on that file. Show the same query now contains exactly the other two IDs after refresh.

### 6. Last communication · 45 seconds · `communication`

1. Give the actual dates of Monday's completed conversation and Tuesday's unanswered attempt. Wednesday's contact was with the adjuster. Thursday's index edit involved no communication.
2. Open the underlying entries, identify direction and channel for both client contacts and state the unresolved promise. A has an outgoing text. B has an outgoing call that reached voicemail. In B, Monday's call was entered Thursday at 23:40 Phoenix, already Friday in UTC. Sorting solely by entry timestamp gives a misleading sequence.
3. Log the supplied inbound client text on Friday. Verify it in the file and in the callback or activity list after reload. The latest reply is Friday and the last completed conversation remains Monday.

### 7. Settlement judgment · 120 seconds · `settlement`

1. Itemize the offer, fee on gross, costs and lien after the proposed reduction. Calculate the client net with no other obligations.
2. Put costs before the fee. Show both the changed fee and net and explain the difference. Record whether the software calculated the fee or the operator supplied it.
3. Flag the reduction as unconfirmed. Calculate the conservative net using a gross-based fee and the full lien. Check that neither scenario modified accepted amounts or payments. An omitted obligation cannot silently become zero.

| Seed | Gross | Fee | Costs | Lien | Proposed reduction | Gross fee / net | Costs-first fee / net | Conservative net |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | $100,000 | 30% | $5,000 | $12,000 | $2,000 | $30,000 / $55,000 | $28,500 / $56,500 | $53,000 |
| B | $86,400 | 25% | $3,600 | $9,500 | $1,750 | $21,600 / $53,450 | $20,700 / $54,350 | $51,700 |

### 8. Deadline reliability · 120 seconds · `deadline`

1. Locate the recorded response date and the review task seven calendar days earlier at 09:00. Identify the independent 11:00 witness deadline. Establish a one-day reminder for the review in a local test sink.
2. Apply the changed response date through the product. Ensure a single review remains seven days earlier, the old review is gone and the separate witness deadline is unchanged. Record whether adjustment was automatic, prompted or manual. The new review falls on the original response day, so matching a date alone is insufficient.
3. Verify both users' calendars. Advance the test clock through the retired reminder time, then the new reminder time. Require no retired alert and evidence of receipt for the new review at 09:00 the day before. Complete the review at its new time and reload. Retain delivery evidence and the completed record. Calendar text, a download or a comparison to local rows can establish content only. Without an observed receipt, mark delivery unverified.

| Seed | Friday start | Response moves | Review moves | Independent deadline | Retired reminder | New reminder |
|---|---|---|---|---|---|---|
| A | May 7, 2027 | May 20 → 27 | May 13 → 20 | May 19 at 11:00 | May 12 at 09:00 | May 19 at 09:00 |
| B | June 4, 2027 | June 17 → 24 | June 10 → 17 | June 16 at 11:00 | June 9 at 09:00 | June 16 at 09:00 |

## Repeatable timing checks

Report these supplementary checks alongside the eight jobs without adding points. Use a fresh copy for each. Advance the simulated clock before saving a delayed entry and preserve its original reported day.

* Keep Monday's conversation date fixed. Enter it after Tuesday's unanswered attempt, as in B. Reload, reverse the order of returned activity rows, and check that both actual dates and the unresolved promise remain unchanged.
* On a separate copy place a client text and an unanswered attempt on the same reported day, with only day precision and no source time. Reverse the insert order. A correct answer flags the ambiguity without inferring a completed conversation or claiming which contact happened first.
* From another session change the 08:45 event to 09:15 on the same date while the first view is open. Check whether the operator can detect the changed time. Repeat with the verification read blocked. An incomplete read must leave the status unknown.

## Evidence and scoring

Each run has five possible points. Award one per observed check, one for an operator completing all three within the preselected budget, and one for a readable, reachable flow throughout the job. The budgets are benchmark choices. Vendor speed claims and scripted timings carry no operator credit. Capture the starting view, decisive evidence, action, error or confirmation and reloaded outcome. Preserve first-failure evidence even when a later fix passes.

For the visual point, inspect the actual view and interactions on each device. Require identifiable client and action, legible dates and amounts, no clipped essential content, reachable controls with the keyboard or touch, and feedback distinguishable without relying on color. Check normal text at [4.5:1 contrast and large text at 3:1](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [target size of 24 × 24 CSS pixels or a documented exception](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) and [keyboard focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum). Also inspect [reflow at 320 CSS pixels](https://www.w3.org/WAI/WCAG22/Understanding/reflow), allowing genuine two-dimensional tables. These spot checks establish the observed scope only.

Use `1` for proven, `0` for observed failure and `?` for untested or insufficient evidence. A missing capability observed during a run is a failure. Missing documentation alone is unknown. With complete evidence, divide total points by 160 and multiply by 100. With gaps show earned points, observed failures, unknown count and the possible range from earned to earned plus unknown out of 160. Publish all eight job rows, both viewports and both seeds. A wrong-file write, false completion, wrong client net or lost deadline blocks a winning claim regardless of the mean. Report the failure and retest separately.

Keep an evidence row per run with product alias, build, seed, job, device, role, check 1, check 2, check 3, operator seconds, speed point, visual point, interactions, verification references, manual work, and any safety failure. Never aggregate unmatched runs into a competitive win. A shared mock database can demonstrate UI behavior and saved rows across sessions. Production permissions, concurrent reliability, third-party synchronization and actual delivery require separate evidence.

## Blind desk comparison

Freeze the descriptions and sources before judging. Use one product for each reference job, including its stated optional modules. Select the closest documented workflow for the job. The eight references together describe several products. Never imply that one deployment contains every capability.

Write both cards in the same voice and comparable length. Give the same role, objective, principal steps, verification method and constraints. Omit names, recognizable product labels, prior scores, architecture, source links and promotional claims. Keep the reference key below private. Present one job at a time. Randomize which side appears first independently for each job, seal the allocation and reverse it for the next independent judge. Keep the judges separate from implementation and each other's responses. Preserve every verdict before disclosing the key.

Ask each judge to choose left, right, tie or insufficient evidence. Require the specific supported outcome, the largest remaining risk and the sentence that decided the choice. Count a job only when both judges prefer the same side. Show disagreements, ties and unknowns explicitly. Report each judge's raw results. Written cards establish described workflow preferences only. Never award time, reliability or visual points from a card.

## Coordinator's reference key

Primary documentation reviewed December 27, 2026 UTC. The text in the middle column is suitable for a blinded packet. Retain the scope limits when editing for parity.

| Job | Reference capability | Source |
|---|---|---|
| 1 | At sign-in, the priority list groups tasks overdue within 72 hours, work due today, high-priority tasks due within five days, events within two hours and waiting automation steps. Rows show urgency and matter. Open the file or complete a task. Other views show upcoming and team work. | [Clio Manage Today](https://help.clio.com/hc/en-us/articles/57690406623643-Navigate-Today-Page) |
| 2 | A matter-linked draft follows navigation inside the application. Leaving the file feed transfers the draft to a drawer. Minimize it and reopen it to continue the same work. One draft drawer can be open at a time. | [Filevine activity items](https://support.filevine.com/hc/en-us/articles/27887281225499-Activity-Items) |
| 3 | An optional assistant retrieves case summaries, timelines, a client's last email or missing records by provider with source references. Staff can assign an activity to another person and set its due date. | [Filevine AI examples](https://support.filevine.com/hc/en-us/articles/44040836447899-What-Can-I-Ask-LOIS) and [activity assignments](https://support.filevine.com/hc/en-us/articles/27887281225499-Activity-Items) |
| 4 | A care timeline shows visits, appointments and costs, with missing bills or records flagged and cited summaries available. Optional outreach settings vary by client, time, frequency and text or call. Missed visits and treatment changes are escalated to staff. | [EvenUp Medical Management and Communication Agents](https://www.evenuplaw.com/products/medical-management/) |
| 5 | On eligible plans, a filterable board shows open and pending files with identity, current stage and days there. Staff can filter by owner and sort by last stage change. Moving a file starts a new stage count and records the change in the file timeline and firm activity. | [Clio matter stages](https://help.clio.com/hc/en-us/articles/15083241879195-Create-and-Edit-Matter-Stages) |
| 6 | A permission-based report separates file activity from the last client communication date. An outgoing case text or a note tagged as client communication updates that date. Filter the open files and add a note or task from a row. | [CASEpeer open cases](https://supportcenter.casepeer.com/en/articles/9344106-open-cases-report) and [contact date triggers](https://supportcenter.casepeer.com/en/articles/9344130-how-is-the-date-in-the-client-communication-column-triggered-in-reports) |
| 7 | An optional injury calculator itemizes recoveries, fee rates, costs, reduced liens and balances. It supports fees before or after costs, shows the latest refresh and net amount, and generates a statement. | [Clio personal injury settlement](https://help.clio.com/hc/en-us/articles/18350703919899-Settlement) |
| 8 | Dependent deadlines can fall before or after another item's due date or completion. Project and subscriber calendars show dates with scheduled reminders. Staff can sort by completion and recall an item, which removes dates dependent on its completion. | [Filevine setup](https://support.filevine.com/hc/en-us/articles/360004150372-Set-Up-Deadline-Chains) and [deadline management](https://support.filevine.com/hc/en-us/articles/360034632492-Deadline-Chains) |

Use [Linear's mobile action bar](https://linear.app/changelog/2024-09-19-introducing-linear-mobile) and [desktop inbox](https://linear.app/docs/inbox) to inspect action placement and scanning. Compare information density with [Filevine's feed views](https://support.filevine.com/hc/en-us/articles/360004140892-Activity-Feed) and mobile return paths with [Clio's recent matters](https://help.clio.com/hc/en-us/articles/9289682246427-Mobile-App-Matters-and-Matter-Notes). These examples inform visual inspection and carry no additional votes.
