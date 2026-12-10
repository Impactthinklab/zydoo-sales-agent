export type ProspectStatus =
  | 'new'
  | 'contacted'
  | 'replied'
  | 'question'
  | 'interested'
  | 'not_interested'
  | 'purchased'
  | 'unsubscribed'
  | 'bounced'
  | 'no_reply'
  | 'escalated';

export const STATUSES: { key: ProspectStatus; label: string }[] = [
  { key: 'new', label: 'New' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'question', label: 'Question' },
  { key: 'interested', label: 'Interested' },
  { key: 'escalated', label: 'Needs you' },
  { key: 'purchased', label: 'Purchased' },
  { key: 'no_reply', label: 'No reply' },
  { key: 'not_interested', label: 'Not interested' },
  { key: 'unsubscribed', label: 'Unsubscribed' },
  { key: 'bounced', label: 'Bounced' },
  { key: 'replied', label: 'Replied' },
];

export type Prospect = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  title: string | null;
  country: string | null;
  timezone: string | null;
  segment: 'individual' | 'company';
  source: string | null;
  consent: 'cold' | 'opted_in';
  status: ProspectStatus;
  sequence_step: number;
  next_send_at: string | null;
  last_contacted_at: string | null;
  last_reply_at: string | null;
  gmail_thread_id: string | null;
  notes: string | null;
  revenue: number;
  created_at: string;
};

export type Settings = {
  agent_enabled: boolean;
  daily_cap: number;
  send_days: number[];
  window_start_hour: number;
  window_end_hour: number;
  default_timezone: string;
  followup_days: number[];
  approve_first_emails: boolean;
  persona_name: string;
  sender_title: string;
  physical_address: string;
  discount_code: string;
  website_url: string;
  booking_url: string | null;
  brand_rules: string;
  product_brief: string;
  auto_pause_bounce_rate: number;
  auto_pause_unsub_rate: number;
  paused_reason: string | null;
  adv_label: boolean;
};

export type EmailRow = {
  id: string;
  prospect_id: string;
  direction: 'outbound' | 'inbound';
  kind: 'sequence' | 'reply' | 'inbound';
  step: number | null;
  subject: string | null;
  body_text: string | null;
  status: 'pending_approval' | 'approved' | 'sent' | 'failed' | 'rejected' | 'received';
  classification: string | null;
  ai_summary: string | null;
  in_reply_to: string | null;
  gmail_message_id: string | null;
  gmail_thread_id: string | null;
  rfc_message_id: string | null;
  error: string | null;
  sent_at: string | null;
  received_at: string | null;
  created_at: string;
};
