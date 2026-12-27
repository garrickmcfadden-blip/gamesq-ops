# Early Mission Control design comparisons

The tables below document the exploratory rounds. See [the later predeclared workflow tests](BENCHMARK-RESULTS.md) for the two-reader assessment, fictional browser runs, exceptions and current limits.

## The standard for this firm

Start with the person who needs to hear from Garrick. How much time and how many opportunities for error stand between opening the workspace and knowing what to do? Give an ordinary injury claim the same visibility as a large claim when the commitment is the same. Keep judgment with the lawyer. Measure a conversation separately from a call attempt, an offer separately from cash collected and a downloaded reminder separately from an alert that actually fired.

## Product research and design choices

| Job | Reference and useful behavior | GAMESQ response |
|---|---|---|
| First ten minutes | [Clio Today](https://help.clio.com/hc/en-us/articles/57690406623643-Navigate-Today-Page) puts near-term tasks, appointments and actions together. | Today groups work by matter. An old first offer prompts verification of its current terms. A recorded commitment stays visible even when a conversation is due too. |
| Interruptions | [Linear Inbox](https://linear.app/docs/inbox) supports rapid triage and keyboard control. | Command or Control K, a phone number or claim number and Enter get the caller's file on screen. Open-task results lead directly to the selected row. |
| Understanding a file | [Clio matter dashboards](https://help.clio.com/hc/en-au/articles/16681289917595-Navigate-and-Customise-Matter-Dashboards) keep essential contacts, recent activity and finances in view. | Keep the next commitment in sight. Separate History, Tasks, Dates & records, Details and Money from the initial overview. |
| Follow-up | [EvenUp medical management](https://www.evenuplaw.com/products/medical-management/) tracks treatment progress and gaps. | Show attempts, completed conversations, next week's check-ins, carrier updates and missing evidence separately. A possible inbound reply flags a callback for review. |
| Bottlenecks | [EvenUp](https://www.evenuplaw.com/products/medical-management/) emphasizes stalled care and missing information. | Firm review links to specific matters behind the counts. Keep records and bills separate. A failed load must never imply an empty queue. |
| Last contact | [Filevine Activity Feed](https://support.filevine.com/hc/en-us/articles/360004140892-Activity-Feed) combines communications and work. [Attio](https://attio.com/help/reference/attio-101/productivity/communications-intelligence) uses connected communications to keep relationship history current. | Search the timeline. Compare dates from selected email files with the matter log on the device. A matching date cannot establish which message was received. |
| Money | [Clio matter dashboards](https://help.clio.com/hc/en-au/articles/16681289917595-Navigate-and-Customise-Matter-Dashboards) make matter finances accessible. | Compare what two offers would leave the client, including fees, expenses and outstanding obligations. Require explicit deduction values and keep estimates separate from recorded payments. |
| Deadlines | [Filevine Deadlines](https://support.filevine.com/hc/en-us/articles/360004141012-Deadlines-Section) integrates calendar entries and reminders. | Compare the loaded agenda to saved team data. Detect changed times and missing days. Keep external calendar delivery unconfirmed. |
| Presentation | [Linear's redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) describes how hierarchy and quieter navigation can reduce distraction. | Use navy for orientation, orange for action and text labels alongside color. On a phone, make the person, reason and call control visible together. |

## How to read the scores

Separate agents worked on implementation, interface review and judging. Judges received anonymized written descriptions with A and B shuffled per job. The comparison side combines capabilities from different products. Descriptions were prepared from product documentation and the implementation. Judges had no brand key. The comparison measures preference for described workflows. It has no live competitor timings, usability study or proof of market leadership.

Early feedback led to a compact mobile layout, clearer dates, direct calls, a searchable timeline and drill-downs from aggregate figures. An early history description understated available depth. Later reviews used fuller descriptions. The panel and wording varied, so small score differences should not be treated as a trend.

| Comparison | GAMESQ job wins out of 8 | GAMESQ points out of 40 | Reference points out of 40 |
|---|---:|---:|---:|
| Dashboard redesign | 6 | 33 | 32 |
| Communication log and private downloads | 5 | 31.5 | 33.5 |
| Callback lists, email gaps and calendar exceptions | 5 | 32 | 32 |
| Team agenda comparison | 5 | 33 | 33.5 |
| Exact task and reply handoff | 5 | 32.5 | 33.5 |

In the team comparison, the judge preferred GAMESQ for morning triage, case state, engagement, bottlenecks and settlement judgment. The other side won resuming interrupted work, automatic communication capture and calendar delivery. That feedback led to exact task focus, a rapid keyboard regression check and a warning about possible replies before another call.

The last judge in this exploratory series favored GAMESQ for morning triage, returning to specific work, case state, bottlenecks and settlement judgment. Automated outreach, automatic message capture and synchronized calendar delivery remained stronger in the references. That is a majority of workflow preferences with a one-point deficit in summed scores. Both results matter. The handoff test now exercises the exact open-task row, routes a possible text reply to history, and compares a changed appointment time.

## What still needs proof

Use the [fictional browser setup](README.md) for the handoff test. Start with an unanswered call. Record an inbound text in the shared log. Load the file again and check the reply prompt before calling back. Change the time of today's event in the simulated team data. Check both times and ensure an incomplete read gives a warning. These are separate operations. The app cannot see an unlogged message, confirm receipt of an alert or replace the official deadline calendar.

The default is no outbound messages, no new vendor connection and no change in access. Shared labels and notes are visible under the firm's existing permissions. No AI model receives matter data. Rehearse the same work after each material change. Track missed steps and incorrect saves alongside the blind scores.
