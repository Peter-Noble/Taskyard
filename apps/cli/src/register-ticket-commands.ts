import {
  TASK_PRIORITIES, TICKET_STATUSES, TICKET_TYPES,
  type TaskPriority, type Ticket, type TicketDetail, type TicketProject,
  type TicketStatus, type TicketType,
} from '@taskyard/protocol';
import { Option, type Command } from 'commander';
import { resolveProjectContext } from './project-file.js';
import { apiFetch, TaskCliError, writeError, writeOutput } from './task-cli.js';

function ticketPath(id: string): string {
  return `/api/tickets/${encodeURIComponent(id.trim())}`;
}

async function runTicketCommand(action: () => Promise<unknown>, pretty?: boolean): Promise<void> {
  try {
    writeOutput(await action(), Boolean(pretty));
  } catch (err) {
    writeError(err);
  }
}

export function registerTicketCommands(program: Command): void {
  const ticket = program.command('ticket').description('Read and update project tickets');

  ticket.command('list')
    .description('List tickets for the current project, or all accessible projects outside a checkout')
    .option('--project <id>', 'Project id')
    .option('--all-projects', 'List tickets in every accessible project')
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action((opts: { project?: string; allProjects?: boolean; pretty?: boolean }) =>
      runTicketCommand(async () => {
        if (opts.project && opts.allProjects) {
          throw new TaskCliError(1, { error: '--project and --all-projects cannot be used together' });
        }
        const projectId = opts.allProjects ? undefined : resolveProjectContext(opts.project).projectId;
        const params = new URLSearchParams(projectId ? { project_id: projectId } : { all_projects: '1' });
        return apiFetch<{ tickets: Ticket[]; projects: TicketProject[]; project_id: string | null }>(`/api/tickets?${params}`);
      }, opts.pretty),
    );

  ticket.command('get')
    .description('Get a ticket and its comments by ID, across projects')
    .argument('<id>', 'Ticket number (e.g. TKT-12) or UUID')
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action((id: string, opts: { pretty?: boolean }) =>
      runTicketCommand(() => apiFetch<{ ticket: TicketDetail }>(ticketPath(id)), opts.pretty),
    );

  ticket.command('comment')
    .description('Add a comment to a ticket discussion')
    .argument('<id>', 'Ticket number or UUID')
    .argument('<text>', 'Comment text')
    .option('--user', 'Record the action as the signed-in user')
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action((id: string, text: string, opts: { pretty?: boolean; user?: boolean }) =>
      runTicketCommand(() => apiFetch<{ ticket: TicketDetail }>(`${ticketPath(id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text, as_user: opts.user || undefined }),
      }), opts.pretty),
    );

  ticket.command('update')
    .description('Change a ticket’s type, status, or priority')
    .argument('<id>', 'Ticket number or UUID')
    .addOption(new Option('--type <type>', 'Ticket type').choices([...TICKET_TYPES]))
    .addOption(new Option('--status <status>', 'Ticket status').choices([...TICKET_STATUSES]))
    .addOption(new Option('--priority <priority>', 'Ticket priority').choices([...TASK_PRIORITIES]))
    .addOption(new Option('--clear-priority', 'Unset the ticket priority').conflicts('priority'))
    .option('--pretty', 'Human-readable output instead of compact JSON')
    .action((id: string, opts: {
      type?: TicketType;
      status?: TicketStatus;
      priority?: TaskPriority;
      clearPriority?: boolean;
      pretty?: boolean;
    }) =>
      runTicketCommand(() => {
        const priority = opts.clearPriority ? null : opts.priority;
        if (opts.type === undefined && opts.status === undefined && priority === undefined) {
          throw new TaskCliError(1, {
            error: 'Specify at least one of --type, --status, --priority, or --clear-priority.',
          });
        }
        return apiFetch<{ ticket: TicketDetail }>(ticketPath(id), {
          method: 'PATCH',
          body: JSON.stringify({ type: opts.type, status: opts.status, priority }),
        });
      }, opts.pretty),
    );
}
