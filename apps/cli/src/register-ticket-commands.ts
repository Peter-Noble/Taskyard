import type { Ticket, TicketDetail, TicketProject } from '@taskyard/protocol';
import type { Command } from 'commander';
import { resolveProjectContext } from './project-file.js';
import { apiFetch, TaskCliError, writeError, writeOutput } from './task-cli.js';

export function registerTicketCommands(program: Command): void {
  const ticket = program.command('ticket').description('Read project tickets');

  ticket.command('list')
    .description('List tickets for the current project, or all accessible projects outside a checkout')
    .option('--project <id>', 'Project id')
    .option('--all-projects', 'List tickets in every accessible project')
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action(async (opts: { project?: string; allProjects?: boolean; pretty?: boolean }) => {
      try {
        if (opts.project && opts.allProjects) {
          throw new TaskCliError(1, { error: '--project and --all-projects cannot be used together' });
        }
        const projectId = opts.allProjects ? undefined : resolveProjectContext(opts.project).projectId;
        const params = new URLSearchParams(projectId ? { project_id: projectId } : { all_projects: '1' });
        const result = await apiFetch<{ tickets: Ticket[]; projects: TicketProject[]; project_id: string | null }>(`/api/tickets?${params}`);
        writeOutput(result, Boolean(opts.pretty));
      } catch (err) {
        writeError(err);
      }
    });

  ticket.command('get')
    .description('Get a ticket and its comments by ID, across projects')
    .argument('<id>', 'Ticket number (e.g. TKT-12) or UUID')
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action(async (id: string, opts: { pretty?: boolean }) => {
      try {
        const result = await apiFetch<{ ticket: TicketDetail }>(`/api/tickets/${encodeURIComponent(id.trim())}`);
        writeOutput(result, Boolean(opts.pretty));
      } catch (err) {
        writeError(err);
      }
    });
}
