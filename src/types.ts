export type UserRole = 'customer' | 'staff' | 'owner';
export type ThemePreference = 'dark' | 'light' | 'system';
export type ProjectStatus =
  | 'New Request'
  | 'Reviewing'
  | 'In Progress'
  | 'Waiting for Customer'
  | 'Testing'
  | 'Ready to Publish'
  | 'Published'
  | 'Completed'
  | 'Cancelled';

export interface UserProfileData {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  email_verified: number;
  google_id?: string | null;
  created_at: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  company: string;
  theme_preference: ThemePreference;
  notify_progress: number;
  notify_messages: number;
  notify_published: number;
  notify_billing: number;
  privacy_public_profile: number;
  disable_watermark: number;
  pending_email: string;
  credit_balance: number;
  credit_is_infinite: number;
  subscription_plan: 'free' | 'pro' | 'business';
  subscription_status: 'active' | 'canceled' | 'past_due' | 'trialing';
  current_period_end: string;
  cancel_at_period_end: number;
  unread_notifications: number;
}

export interface BootstrapInfo {
  hasOwner: boolean;
  ownerSetupKeyRequired: boolean;
  googleOAuthConfigured: boolean;
  stripeConfigured: boolean;
  smtpConfigured: boolean;
  branding: {
    appName: string;
    tagline: string;
    supportEmail: string;
    watermarkText: string;
    watermarkEnabledGlobally: boolean;
  };
  pricing: {
    starterCredits: number;
    creditCosts: {
      small: number;
      medium: number;
      large: number;
      custom: number;
    };
    plans: {
      free: { price: number; credits: number; maxActive: number };
      pro: { price: number; credits: number; maxActive: number };
      business: { price: number; credits: number; maxActive: number };
    };
    creditPacks: {
      small: { credits: number; price: number };
      medium: { credits: number; price: number };
      large: { credits: number; price: number };
    };
  };
}

export interface ProjectSummary {
  id: string;
  project_code: string;
  customer_id: string;
  assigned_staff_id: string | null;
  name: string;
  prompt: string;
  tier_key: 'small' | 'medium' | 'large' | 'custom';
  credit_cost: number;
  credit_status: 'paid' | 'refunded' | 'quoted' | 'waived';
  status: ProjectStatus;
  is_actively_working: number;
  latest_progress_message: string;
  preview_url: string;
  published_url: string;
  zip_url: string;
  apk_url: string;
  delivery_notes: string;
  watermark_enabled: number;
  colors_branding: string;
  requested_pages: string;
  mobile_friendly: number;
  created_at: string;
  updated_at: string;
  published_at: string;
  progress_percent: number;
  completed_steps: number;
  total_steps: number;
  unread_by_customer?: number;
  unread_by_owner?: number;
  customer_username?: string;
  customer_email?: string;
  customer_display_name?: string;
  customer_plan?: string;
  customer_disable_watermark?: number;
}

export interface ChecklistItem {
  id: string;
  project_id: string;
  sort_order: number;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
  updated_at: string;
}

export interface ProjectMessage {
  id: string;
  project_id: string;
  sender_id: string;
  sender_role: UserRole;
  sender_username: string;
  sender_display_name?: string;
  sender_avatar?: string;
  content: string;
  attachment_url: string;
  attachment_name: string;
  read_by_customer: number;
  read_by_owner: number;
  created_at: string;
}

export interface ProjectFile {
  id: string;
  project_id: string;
  uploader_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  category: 'attachment' | 'deliverable';
  url: string;
  created_at: string;
}

export interface ProjectDelivery {
  id: string;
  project_id: string;
  published_by: string;
  website_name: string;
  final_url: string;
  preview_url: string;
  zip_url: string;
  apk_url: string;
  delivery_notes: string;
  watermark_applied: number;
  published_at: string;
}

export interface CreditTransaction {
  id: string;
  user_id: string;
  project_id: string | null;
  type: string;
  amount: number;
  balance_after: number;
  description: string;
  created_at: string;
  email?: string;
  username?: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link_path: string;
  is_read: number;
  created_at: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  severity: 'info' | 'feature' | 'maintenance';
  is_published: number;
  created_at: string;
  updated_at: string;
}

export interface SupportTicket {
  id: string;
  user_id: string;
  subject: string;
  category: string;
  status: 'open' | 'answered' | 'closed';
  created_at: string;
  updated_at: string;
  customer_email?: string;
  customer_username?: string;
  messages: Array<{
    id: string;
    ticket_id: string;
    sender_id: string;
    sender_role: UserRole;
    sender_username: string;
    content: string;
    created_at: string;
  }>;
}
