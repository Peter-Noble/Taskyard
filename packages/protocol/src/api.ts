import type { AgentEvent, MachineStatus, ThreadState } from './events.js';
import type { TicketStatus } from './tickets.js';
import type { MachineSpecs } from './websocket.js';

export type ProjectTaskCounts = {
  open: number;
  backlog: number;
  ready: number;
  in_progress: number;
  review: number;
  merge: number;
  waiting: number;
};

export type ProjectRole = 'owner' | 'member' | 'guest';

export type Project = {
  role?: Exclude<ProjectRole, 'guest'>;
  id: string;
  name: string;
  repo_url: string | null;
  default_branch: string;
  archived: boolean;
  archived_at: string | null;
  created_at: string;
  sort_order?: number;
  active_threads?: number;
  task_counts?: ProjectTaskCounts;
  origin_idea_id?: string | null;
  origin_idea_short_id?: string | null;
};

export type ReorderProjectsRequest = {
  ids: string[];
};

export type CreateProjectRequest = {
  name: string;
  repo_url?: string | null;
  default_branch?: string;
};

export type UpdateProjectRequest = {
  name?: string;
  repo_url?: string | null;
  default_branch?: string;
  archived?: boolean;
};

export type SchedulingMode = 'auto' | 'manual_only' | 'disabled';

export type PlacementMode = 'auto' | 'machine' | 'pool' | 'local';

export type ThreadPlacement = {
  mode: PlacementMode;
  machine_id?: string;
  pool?: string;
};

export type Machine = {
  id: string;
  name: string;
  ip_address: string | null;
  port_range_start: number;
  port_range_end: number;
  cpu_cores: number | null;
  ram_gb: number | null;
  gpu_info: string | null;
  status: MachineStatus;
  last_heartbeat: string | null;
  cpu_percent?: number;
  ram_used_gb?: number;
  active_threads?: number;
  scheduling_mode: SchedulingMode;
  pool: string;
  is_local: boolean;
  max_concurrent_threads: number | null;
  allowed_agent_types: string[] | null;
  allowed_project_ids: string[] | null;
  priority: number;
};

export type TaskStatus =
  | 'open'
  | 'backlog'
  | 'ready'
  | 'in_progress'
  | 'review'
  | 'merge'
  | 'waiting'
  | 'completed'
  | 'cancelled';

export const TASK_TYPES = ['feature', 'bug', 'documentation', 'thought', 'design'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type DecisionStatus = 'accepted' | 'rejected';

export type TaskLink = {
  id: string;
  short_id: string;
  title: string;
  status: TaskStatus;
};

export type Task = {
  id: string;
  short_id: string;
  project_id: string;
  parent_id: string | null;
  parent_short_id: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  task_type: TaskType;
  priority: TaskPriority;
  /** Free-text theme; grouping UX is TA-27. */
  category: string | null;
  assignee: string | null;
  /** True when a dependency is still open. */
  blocked: boolean;
  created_at: string;
  updated_at: string;
};

export type TaskDecision = {
  id: string;
  task_id: string;
  task_short_id: string;
  project_id: string;
  choice: string;
  why: string;
  status: DecisionStatus;
  exported_at: string | null;
  created_at: string;
};

export const MAX_COMMENT_IMAGES = 6;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const COMMENT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export type CommentImage = {
  id: string;
  width: number;
  height: number;
  bytes: number;
};

export type TaskQuestion = { id: string; label: string; title: string; options: string[] };

export type TaskAnswer = {
  request_id: string;
  question_id: string;
  outcome: 'answered' | 'skipped';
  text: string;
  actor: string;
  created_at: string;
  images?: CommentImage[];
};

export type QuestionSet = {
  type: 'question_set';
  request_id: string;
  thread_id?: string;
  actor: string;
  created_at: string;
  title: string;
  questions: TaskQuestion[];
  answers?: TaskAnswer[];
};

export type TaskActivity =
  | QuestionSet
  | {
      type: 'comment';
      request_id?: string;
      question_id?: string;
      outcome?: TaskAnswer['outcome'];
      images?: CommentImage[];
      actor: string;
      text: string;
      created_at: string;
    }
  | {
      type: 'status_change';
      actor: string;
      from: TaskStatus;
      to: TaskStatus;
      created_at: string;
    }
  | {
      type: 'change';
      actor: string;
      summary: string;
      detail?: string;
      created_at: string;
    };

export type TaskChildSummary = {
  id: string;
  short_id: string;
  title: string;
  status: TaskStatus;
};

export type TaskDetail = Task & {
  activity: TaskActivity[];
  open_questions?: QuestionSet[];
  review_version?: number;
  children: TaskChildSummary[];
  blocked_by: TaskLink[];
  blocks: TaskLink[];
  decisions: TaskDecision[];
};

export type ListTasksQuery = {
  project_id?: string;
  status?: TaskStatus;
  parent_id?: string;
};

export type CreateTaskRequest = {
  as_user?: boolean;
  title: string;
  project_id: string;
  parent_id?: string | null;
  description?: string;
  status?: TaskStatus;
  task_type?: TaskType;
  priority?: TaskPriority;
  category?: string | null;
};

export type UpdateTaskRequest = {
  as_user?: boolean;
  title?: string;
  description?: string;
  status?: TaskStatus;
  task_type?: TaskType;
  priority?: TaskPriority;
  category?: string | null;
  assignee?: string | null;
  /** Required when moving a task to `waiting`. Stored as a comment. */
  wait_reason?: string;
  actor?: string;
};

export type ClaimTaskRequest = {
  as_user?: boolean;
  assignee: string;
  actor?: string;
};

export type AddTaskDependencyRequest = {
  depends_on: string;
};

export type AddTaskDecisionRequest = {
  choice: string;
  why?: string;
  status?: DecisionStatus;
  actor?: string;
};

export type UpdateTaskDecisionRequest = Pick<Partial<AddTaskDecisionRequest>, 'choice' | 'why'>;

export type MarkDecisionsExportedRequest = {
  project_id: string;
  ids: string[];
};

export type AddTaskCommentRequest = {
  text: string;
  actor?: string;
  as_user?: boolean;
};

export type SearchType = 'task' | 'idea' | 'ticket' | 'all';
export type SearchResultType = Exclude<SearchType, 'all'>;

export type SearchSnippetPart = {
  text: string;
  match: boolean;
};

export type TaskSearchResult = {
  type: 'task';
  id: string;
  short_id: string;
  title: string;
  status: TaskStatus;
  project_id: string;
  project_name: string;
  updated_at: string;
  snippet: SearchSnippetPart[];
};

export type IdeaSearchResult = {
  type: 'idea';
  id: string;
  short_id: string;
  title: string;
  status: IdeaStatus;
  promoted_project_id: string | null;
  updated_at: string;
  snippet: SearchSnippetPart[];
};

export type TicketSearchResult = {
  type: 'ticket';
  id: string;
  short_id: string;
  title: string;
  status: TicketStatus;
  project_id: string;
  project_name: string;
  updated_at: string;
  snippet: SearchSnippetPart[];
};

export type SearchResult = TaskSearchResult | IdeaSearchResult | TicketSearchResult;
export type SearchResponse = { results: SearchResult[] };

export type IdeaStatus = 'active' | 'archived' | 'promoted';

export type IdeaCollection = {
  id: string;
  name: string;
};

export type Idea = {
  id: string;
  short_id: string;
  owner_id: string;
  title: string;
  description: string;
  status: IdeaStatus;
  archived_at: string | null;
  promoted_project_id: string | null;
  collections: IdeaCollection[];
  can_write: boolean;
  created_at: string;
  updated_at: string;
};

export type IdeaActivity =
  | {
      type: 'comment';
      actor: string;
      text: string;
      created_at: string;
    }
  | {
      type: 'change';
      actor: string;
      summary: string;
      detail?: string;
      created_at: string;
    };

export type IdeaDetail = Idea & {
  activity: IdeaActivity[];
};

export type CreateIdeaRequest = {
  as_user?: boolean;
  title: string;
  description?: string;
  collection_ids?: string[];
};

export type UpdateIdeaRequest = {
  as_user?: boolean;
  title?: string;
  description?: string;
  collection_ids?: string[];
  archived?: boolean;
  actor?: string;
};

export type AddIdeaCommentRequest = {
  as_user?: boolean;
  text: string;
  actor?: string;
};

export type PromoteIdeaRequest = {
  as_user?: boolean;
  name?: string;
  repo_url?: string | null;
  default_branch?: string;
  actor?: string;
};

export type PromoteIdeaResponse = {
  idea: IdeaDetail;
  project: Project;
};

export type Thread = {
  id: string;
  project_id: string | null;
  project_name?: string;
  task_id: string | null;
  idea_id: string | null;
  idea_short_id?: string;
  machine_id: string | null;
  machine_name?: string;
  agent_type: string;
  branch: string | null;
  prompt: string;
  status: ThreadState;
  worktree_path: string | null;
  container_id: string | null;
  web_port: number | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  closed_at: string | null;
};

export type ThreadEvent = {
  id: number;
  thread_id: string;
  event_type: string;
  payload: AgentEvent;
  timestamp: string;
};

export type ThreadDetail = Thread & {
  events: ThreadEvent[];
};

export type AgentRuntime = 'process' | 'acp';

export type AgentManifest = {
  name: string;
  description: string;
  version: string;
  entrypoint: string;
  language: 'python' | 'typescript' | 'javascript';
  env_vars: string[];
  /** Default `process` (stub script). ACP agents use `acp`. */
  runtime?: AgentRuntime;
  /** argv for ACP runtime, e.g. `["agent", "acp"]` */
  command?: string[];
  /** ACP authenticate methodId, e.g. `cursor_login` */
  auth_method?: string;
};

export type CreateThreadRequest = {
  project_id?: string;
  idea_id?: string;
  agent_type: string;
  branch?: string;
  /** Required unless `task_id` or `idea_id` is set. */
  prompt?: string;
  task_id?: string;
  /** @deprecated Use `placement.mode: "machine"` */
  machine_id?: string;
  placement?: ThreadPlacement;
};

export type CreateThreadResponse = {
  thread: Thread;
};

export type ListThreadsQuery = {
  status?: ThreadState;
};

export type UpdateMachineRequest = {
  scheduling_mode?: SchedulingMode;
  pool?: string;
  max_concurrent_threads?: number | null;
  allowed_agent_types?: string[] | null;
  allowed_project_ids?: string[] | null;
  priority?: number;
};

export type MachineRegisterPayload = {
  id: string;
  name: string;
  hostname: string;
  specs: MachineSpecs;
  port_range: { start: number; end: number };
};
