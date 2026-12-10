export type Role = "super_admin" | "customer_admin" | "support_agent" | "customer_user";
export type Priority = "low" | "medium" | "high" | "critical";
export type TicketStatus =
  | "new"
  | "open"
  | "assigned"
  | "in_progress"
  | "pending_customer"
  | "escalated"
  | "resolved"
  | "closed"
  | "reopened";
export type SlaState = "within_sla" | "at_risk" | "breached";
export type MessageKind = "reply" | "internal_note";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  tenant_id: number | null;
  tenant_name: string | null;
  support_level_id: number | null;
  support_level_name: string | null;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface Tenant {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  user_count: number;
  ticket_count: number;
  open_ticket_count: number;
}

export interface SupportLevel {
  id: number;
  name: string;
  rank: number;
  description: string | null;
  is_active: boolean;
  agent_count: number;
}

export interface CatalogNode {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
  parent_id: number | null;
  tenant_id: number | null;
  is_shared: boolean;
  children: CatalogNode[];
}

export interface SlaPolicy {
  priority: Priority;
  first_response_minutes: number;
  resolution_minutes: number;
  source: "default" | "company";
  default_first_response_minutes: number;
  default_resolution_minutes: number;
}

export interface NamedRef {
  id: number;
  name: string;
}

export interface SlaInfo {
  state: SlaState;
  response_state: SlaState;
  resolution_state: SlaState;
  response_due_at: string;
  resolution_due_at: string;
  response_completed: boolean;
  resolution_completed: boolean;
  paused: boolean;
  response_minutes: number;
  resolution_minutes: number;
}

export interface TicketListItem {
  id: number;
  code: string;
  subject: string;
  status: TicketStatus;
  priority: Priority;
  module: NamedRef;
  category: NamedRef;
  created_by: NamedRef;
  assigned_to: NamedRef | null;
  support_level: NamedRef | null;
  escalation_count: number;
  created_at: string;
  updated_at: string;
  sla: SlaInfo;
}

export interface Attachment {
  id: number;
  message_id: number | null;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  is_internal: boolean;
  created_at: string;
  uploaded_by_name: string;
}

export interface Message {
  id: number;
  kind: MessageKind;
  body: string;
  author: NamedRef;
  author_role: Role;
  is_support: boolean;
  created_at: string;
  attachments: Attachment[];
}

export interface Activity {
  id: number;
  action: string;
  actor: NamedRef | null;
  details: Record<string, unknown>;
  is_internal: boolean;
  created_at: string;
}

export interface Escalation {
  id: number;
  ticket_id: number;
  ticket_code: string;
  ticket_subject: string;
  ticket_status: TicketStatus;
  reason: string;
  escalated_by: NamedRef;
  from_assignee: NamedRef | null;
  to_assignee: NamedRef | null;
  from_level: NamedRef | null;
  to_level: NamedRef | null;
  created_at: string;
}

export interface AllowedActions {
  status_transitions: TicketStatus[];
  can_reply: boolean;
  can_add_note: boolean;
  can_edit: boolean;
  can_assign: boolean;
  can_unassign: boolean;
  can_escalate: boolean;
}

export interface TicketDetail extends TicketListItem {
  description: string;
  submodule: NamedRef | null;
  subcategory: NamedRef | null;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  messages: Message[];
  attachments: Attachment[];
  activities: Activity[];
  escalations: Escalation[];
  actions: AllowedActions;
  server_time: string;
}

export interface AuditEntry {
  id: number;
  tenant_id: number | null;
  actor_name: string | null;
  entity_type: string;
  entity_id: number | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export type CountMap = Record<string, number>;
export interface DailyCount {
  date: string;
  count: number;
}

export interface PlatformDashboard {
  role: "super_admin";
  companies: { total: number; active: number; inactive: number };
  users: { total: number; by_role: CountMap };
  tickets: {
    total: number;
    active: number;
    created_last_30_days: number;
    by_status: CountMap;
    by_priority: CountMap;
    sla_active: CountMap;
  };
  volume_30_days: DailyCount[];
  company_stats: {
    id: number;
    name: string;
    code: string;
    is_active: boolean;
    users: number;
    tickets: number;
    active_tickets: number;
    breached_active: number;
  }[];
}

export interface CompanyDashboard {
  role: "customer_admin";
  users: { active: number; inactive: number; by_role: CountMap };
  tickets: {
    total: number;
    active: number;
    unassigned: number;
    escalated: number;
    created_last_7_days: number;
    created_last_30_days: number;
    by_status: CountMap;
    by_priority: CountMap;
    sla_active: CountMap;
  };
  volume_30_days: DailyCount[];
}

export interface AgentDashboard {
  role: "support_agent";
  assigned_active: number;
  pending_customer: number;
  queue_unassigned: number;
  resolved_last_30_days: number;
  by_status: CountMap;
  sla_active: CountMap;
  urgent: TicketListItem[];
}

export interface CustomerDashboard {
  role: "customer_user";
  total: number;
  active: number;
  awaiting_my_reply: number;
  by_status: CountMap;
  recent: TicketListItem[];
}

export type Dashboard = PlatformDashboard | CompanyDashboard | AgentDashboard | CustomerDashboard;

export interface SlaStats {
  total: number;
  response_met: number;
  response_breached: number;
  response_pending: number;
  resolution_met: number;
  resolution_breached: number;
  resolution_pending: number;
  response_compliance_pct: number | null;
  resolution_compliance_pct: number | null;
  avg_first_response_minutes: number | null;
  avg_resolution_minutes: number | null;
}

export interface Report {
  generated_at: string;
  total: number;
  by_status: CountMap;
  by_priority: CountMap;
  by_module: { id: number; name: string; count: number }[];
  by_agent: {
    id: number | null;
    name: string;
    assigned: number;
    active: number;
    resolved: number | null;
    avg_resolution_minutes: number | null;
    sla_breached: number | null;
  }[];
  sla: SlaStats & { by_priority: (SlaStats & { priority: Priority })[] };
  sla_current: CountMap;
}
