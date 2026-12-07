import { AppShell } from '@/components/app-shell';

export const dynamic = 'force-dynamic';

export default function OverviewPage() {
  return (
    <AppShell>
      <div className="main-padded">
        <div className="overview-page">
          <div className="overview-grid">
            <section className="overview-section" aria-labelledby="needs-you-heading">
              <h2 id="needs-you-heading" className="overview-section-label">Needs your input</h2>
              <p className="empty-state">Nothing waiting on you. Paused threads and open tasks will appear here.</p>
            </section>
            <section className="overview-section" aria-labelledby="finished-heading">
              <h2 id="finished-heading" className="overview-section-label">Finished</h2>
              <p className="empty-state">Recently completed threads and tasks will appear here.</p>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
