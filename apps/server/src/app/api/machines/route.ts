import { getDb, listMachines } from '@taskyard/core';
import { jsonOk } from '@/lib/api-response';
import { requireFullSession } from '@/lib/people-api';

export async function GET(req: Request) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  const db = getDb();
  const machines = listMachines(db).map((machine) => ({
    ...machine,
    allowed_project_ids: machine.allowed_project_ids?.filter((id) => gate.projectIds.includes(id)) ?? null,
  }));
  return jsonOk({ machines });
}
