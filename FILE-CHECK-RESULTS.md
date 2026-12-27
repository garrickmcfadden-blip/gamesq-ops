# Open-file review and fee comparison

December 27, 2026 UTC · [Operating guide](DAILY-BRIEF.md) · [Earlier benchmark](BENCHMARK-RESULTS.md)

The rehearsal started from production revision `2f428ee`. The code and test tree for the third round was `509ff185b1148a6e4acddd22da33a6b649e0345e`. The release adds this report, the guide and the comparison record to that tree. The rehearsal used a separate build with fictional credentials, temporary browser profiles and an intercepted in-memory backend. It used no customer records, external communications, permission changes, live accounts or bank connections.

## What changed during review

Three independent AI reviewers saw [anonymized task cards and screen pairs with varied side placement](tests/scenarios/file-check-comparison.json). The task cards compare specified jobs against documented capabilities. The screenshots compare Mission Control with the version deployed before this cycle. No reviewer was shown the product key or another review. No competitor was timed or tested hands-on. A preference on a selected job provides limited evidence about broader product quality.

| Round | Task preferences | Screen pairs | Changes prompted by the review |
|---|---|---|---|
| 1 | 8 of 8 preferred the candidate | 3 of 3 | Request the full crash date when years match. Distinguish Refresh tasks from File check. Make missing counts actionable. Clarify that only the lawyer can repair assignments. |
| 2 | 7 of 8, operations tied | 3 of 3 | Add a separate check for posted receipts and refunds. Hide Enter guidance while search awaits selection. Explain the flagged count on the phone. |
| 3 | 8 of 8 preferred the candidate | 3 of 3 | Deadline changes and operations won narrowly. Keep the limitations below visible to the team. |

## Evidence and limits

| Job | Reference | Rehearsal and remaining limits |
|---|---|---|
| Today | [Clio Today](https://help.clio.com/hc/en-us/articles/57690406623643-Navigate-Today-Page) | Meeting, separate callback and both late owners were visible. Only the callback was completed. The other team member must check for updates. |
| Find a case | [Clio search](https://help.clio.com/hc/en-us/articles/9290347515291-Global-Search) | Claim, incident dates, contact matches and tied selections were checked. Search excludes archived files, documents and notes. Verify identity even for an exact match. |
| Follow-up | [EvenUp treatment management](https://www.evenuplaw.com/products/medical-management/) | Calling restrictions and promises stayed visible. An attempt left both the last conversation and missing bill unchanged. Staff still verify the source and respect the calling time manually. |
| Readiness | [CASEpeer open cases](https://supportcenter.casepeer.com/en/articles/9344106-open-cases-report) and [statute report](https://supportcenter.casepeer.com/en/articles/9344113-statute-report) | File check found seven files with task gaps in the twelve-file fixture. An owner and date were added to the original task in one guarded update. Selected milestone conflicts prompt review. A first-order date can overstate an individual provider delay. |
| History | [CASEpeer communication tracking](https://supportcenter.casepeer.com/en/articles/9344130-how-is-the-date-in-the-client-communication-column-triggered-in-reports) | Event and entry dates, carrier contacts, replies, attempts and conversations remain distinct. Some same-day ordering needs confirmation. |
| Deadlines | [Filevine chains](https://support.filevine.com/hc/en-us/articles/360004150372-Set-Up-Deadline-Chains) | A moved response kept the 9 AM review interval and independent witness date. Separate writes can partially fail. Browser reminders require a signed-in open tab. Simulated display cannot prove human receipt. Check the official calendar. |
| Firm economics | [Clio reporting](https://help.clio.com/hc/en-150/articles/57057959562011-Custom-Reports-Available-Datasets) and [transaction review](https://help.clio.com/hc/en-us/articles/57052913010075-Review-Bank-Transactions) | Missing estimates stayed separate from zeros. Two lists each totaled $689.01, yet only $480 matched after a refund. Different references exposed the gap. A one-cent discrepancy also surfaced. The worksheet covers only supplied rows, requires independent extracts and clears on exit. Integrated accounting is stronger for repeatable reconciliation. |
| Mobile handoff | [Clio mobile tasks](https://help.clio.com/hc/en-150/articles/9289684213659-Mobile-App-Tasks) and [Filevine tasks](https://support.filevine.com/hc/en-us/articles/360004182271-Tasks-Page) | Garrick can fill missing fields and inspect the proposed change first. Doug keeps administrative work and can refresh assignments. Repairs preserve assigned team owners and recorded due dates. The title is compared before and after a write and stays out of the request URL. A concurrent title or matter change cannot be locked by these client-side checks. |
| Visual quality | [Prior production revision](https://github.com/garrickmcfadden-blip/gamesq-ops/commit/2f428ee69eefb3f8628ba678fea2b55d36aa6d22) | Small-screen caller identification and triage, plus desktop financial coverage, were preferred in all rounds. The phone tabs remain dense. Financial coverage moves part of the records list below the first screen. |

## Verification

Follow the [isolated build instructions](README.md) to reproduce the checks. The browser regression suite includes [file checks](tests/browser/file-check.cjs), [task repair](tests/browser/task-plan.cjs), [search](tests/browser/search-precision.cjs), [open amounts](tests/browser/firm-economics.cjs) and [fee comparison](tests/browser/fee-match.cjs). The existing benchmark exercises eight jobs on two case sets at two screen sizes. These reruns measure scripted correctness. They do not measure human speed.

- 238 offline tests and all 24 browser regression scripts passed. ESLint, TypeScript and the production build passed. First-load JavaScript was 278 kB, up from 268 kB before this cycle.
- All 32 benchmark runs passed with 242 screen observations, four simulated reminder receipts, no unexpected requests and no page errors. All 20 timing and stale-data runs passed. The [comparison and rehearsal record](tests/scenarios/file-check-comparison.json) includes the individual run counts.
- File checks and fee comparisons ran at 1440, 390 and 320 pixels. The fee comparison triggered no backend calls or application storage changes in those tests.
- 42 axe scans returned zero failing nodes and 45 contrast items for manual review. Additional keyboard, contrast and visibility checks covered the result rows, caller prompt, task instructions, decorative arrows and sign-in typography. The fee panel’s plus or minus symbol repeats its text control. These checks cannot establish full accessibility conformance.

## Next evidence worth collecting

Measure time to find and fix a missing next step with a human operator. Check multi-provider request aging and deadline reliability outside the active browser session. A provider-level request log, integrated accounting and dependable off-tab reminders would require separate design and verification.
