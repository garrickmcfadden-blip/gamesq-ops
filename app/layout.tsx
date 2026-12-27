import './globals.css';
import './workspace-design.css';
import './brief-design.css';
import './readiness.css';
import './history.css';
import './agenda-alerts.css';
import './desk.css';
import './calendar-pack.css';
import './communication-entry.css';
import './care-review.css';
import './matter-directory.css';
import './daily-work.css';
import './case-handoff.css';
import './records-aging.css';
import './note-drafts.css';
import './commitments.css';
import './call-plan.css';
import './contact-timeline.css';
import './review-reminders.css';
import './response-review.css';
import './art-direction.css';
import './team-commitments.css';
import './save-guard.css';
import './carrier-review.css';
import './case-facts.css';
import './sign-in.css';
import './matter-intake.css';
import './intake-next.css';
import './desk-search.css';
import './firm-economics.css';
import './task-plan.css';
import './file-check.css';
import './review-session.css';
import './identity-summary.css';
import './compare-files.css';
import type { Metadata } from 'next';
import { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'GAMESQ Mission Control',
  description: 'Operational cockpit for Garrick McFadden and GAMESQ, PLC',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
