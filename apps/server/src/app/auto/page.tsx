import { AppShell } from '@/components/app-shell';

export const dynamic = 'force-dynamic';

export default function AutoPage() {
  return (
    <AppShell>
      <div className="main-padded">
        <p className="empty-state">No automation rules yet.</p>
      </div>
    </AppShell>
  );
}
