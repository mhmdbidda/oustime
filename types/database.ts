export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          name_ar: string | null;
          slug: string;
          logo_url: string | null;
          primary_locale: string;
          timezone: string;
          settings: Json;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          name_ar?: string | null;
          slug: string;
          logo_url?: string | null;
          primary_locale?: string;
          timezone?: string;
          settings?: Json;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          name_ar?: string | null;
          slug?: string;
          logo_url?: string | null;
          primary_locale?: string;
          timezone?: string;
          settings?: Json;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          avatar_url: string | null;
          locale: string;
          theme: string;
          active_organization_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          avatar_url?: string | null;
          locale?: string;
          theme?: string;
          active_organization_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          locale?: string;
          theme?: string;
          active_organization_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      memberships: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role: Database['public']['Enums']['member_role'];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          role?: Database['public']['Enums']['member_role'];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          role?: Database['public']['Enums']['member_role'];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      invitations: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          role: Database['public']['Enums']['member_role'];
          token: string;
          invited_by: string | null;
          status: Database['public']['Enums']['invitation_status'];
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          role?: Database['public']['Enums']['member_role'];
          token?: string;
          invited_by?: string | null;
          status?: Database['public']['Enums']['invitation_status'];
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          role?: Database['public']['Enums']['member_role'];
          token?: string;
          invited_by?: string | null;
          status?: Database['public']['Enums']['invitation_status'];
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      buildings: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          name_ar: string | null;
          code: string;
          campus: string | null;
          latitude: number | null;
          longitude: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          name_ar?: string | null;
          code: string;
          campus?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          name_ar?: string | null;
          code?: string;
          campus?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      rooms: {
        Row: {
          id: string;
          organization_id: string;
          building_id: string | null;
          name: string;
          name_ar: string | null;
          code: string;
          capacity: number;
          type: Database['public']['Enums']['room_type'];
          floor: number | null;
          equipment: string[];
          notes: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          building_id?: string | null;
          name: string;
          name_ar?: string | null;
          code: string;
          capacity: number;
          type?: Database['public']['Enums']['room_type'];
          floor?: number | null;
          equipment?: string[];
          notes?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          building_id?: string | null;
          name?: string;
          name_ar?: string | null;
          code?: string;
          capacity?: number;
          type?: Database['public']['Enums']['room_type'];
          floor?: number | null;
          equipment?: string[];
          notes?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      room_unavailability: {
        Row: {
          id: string;
          organization_id: string;
          room_id: string;
          weekday: number | null;
          specific_date: string | null;
          period_start: number | null;
          period_end: number | null;
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          room_id: string;
          weekday?: number | null;
          specific_date?: string | null;
          period_start?: number | null;
          period_end?: number | null;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          room_id?: string;
          weekday?: number | null;
          specific_date?: string | null;
          period_start?: number | null;
          period_end?: number | null;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      doctors: {
        Row: {
          id: string;
          organization_id: string;
          full_name: string;
          full_name_ar: string | null;
          email: string | null;
          phone: string | null;
          department: string | null;
          max_hours_per_day: number;
          max_sessions_per_day: number;
          preferred_days: number[];
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          full_name: string;
          full_name_ar?: string | null;
          email?: string | null;
          phone?: string | null;
          department?: string | null;
          max_hours_per_day?: number;
          max_sessions_per_day?: number;
          preferred_days?: number[];
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          full_name?: string;
          full_name_ar?: string | null;
          email?: string | null;
          phone?: string | null;
          department?: string | null;
          max_hours_per_day?: number;
          max_sessions_per_day?: number;
          preferred_days?: number[];
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      doctor_unavailability: {
        Row: {
          id: string;
          organization_id: string;
          doctor_id: string;
          weekday: number | null;
          specific_date: string | null;
          period_start: number | null;
          period_end: number | null;
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          doctor_id: string;
          weekday?: number | null;
          specific_date?: string | null;
          period_start?: number | null;
          period_end?: number | null;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          doctor_id?: string;
          weekday?: number | null;
          specific_date?: string | null;
          period_start?: number | null;
          period_end?: number | null;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      doctor_preferences: {
        Row: {
          id: string;
          organization_id: string;
          doctor_id: string;
          preference_type: string;
          params: Json;
          weight: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          doctor_id: string;
          preference_type: string;
          params?: Json;
          weight?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          doctor_id?: string;
          preference_type?: string;
          params?: Json;
          weight?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      student_groups: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          name_ar: string | null;
          code: string;
          level: number;
          size: number;
          department: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          name_ar?: string | null;
          code: string;
          level: number;
          size: number;
          department?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          name_ar?: string | null;
          code?: string;
          level?: number;
          size?: number;
          department?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      students: {
        Row: {
          id: string;
          organization_id: string;
          full_name: string;
          student_number: string;
          email: string | null;
          group_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          full_name: string;
          student_number: string;
          email?: string | null;
          group_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          full_name?: string;
          student_number?: string;
          email?: string | null;
          group_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      courses: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string;
          name_ar: string | null;
          type: Database['public']['Enums']['course_type'];
          hours: number;
          level: number | null;
          department: string | null;
          requires_lab: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          name: string;
          name_ar?: string | null;
          type?: Database['public']['Enums']['course_type'];
          hours?: number;
          level?: number | null;
          department?: string | null;
          requires_lab?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          name?: string;
          name_ar?: string | null;
          type?: Database['public']['Enums']['course_type'];
          hours?: number;
          level?: number | null;
          department?: string | null;
          requires_lab?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      enrollments: {
        Row: {
          id: string;
          organization_id: string;
          course_id: string;
          student_id: string | null;
          group_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          course_id: string;
          student_id?: string | null;
          group_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          course_id?: string;
          student_id?: string | null;
          group_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      sessions: {
        Row: {
          id: string;
          organization_id: string;
          course_id: string;
          doctor_id: string | null;
          kind: Database['public']['Enums']['session_kind'];
          duration_periods: number;
          locked: boolean;
          fixed_day: number | null;
          fixed_period: number | null;
          required_room_type: Database['public']['Enums']['room_type'] | null;
          expected_students: number | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          course_id: string;
          doctor_id?: string | null;
          kind?: Database['public']['Enums']['session_kind'];
          duration_periods?: number;
          locked?: boolean;
          fixed_day?: number | null;
          fixed_period?: number | null;
          required_room_type?: Database['public']['Enums']['room_type'] | null;
          expected_students?: number | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          course_id?: string;
          doctor_id?: string | null;
          kind?: Database['public']['Enums']['session_kind'];
          duration_periods?: number;
          locked?: boolean;
          fixed_day?: number | null;
          fixed_period?: number | null;
          required_room_type?: Database['public']['Enums']['room_type'] | null;
          expected_students?: number | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      session_groups: {
        Row: {
          session_id: string;
          group_id: string;
          organization_id: string;
        };
        Insert: {
          session_id: string;
          group_id: string;
          organization_id: string;
        };
        Update: {
          session_id?: string;
          group_id?: string;
          organization_id?: string;
        };
        Relationships: [];
      };
      time_config: {
        Row: {
          id: string;
          organization_id: string;
          days: number[];
          periods_per_day: number;
          period_length_minutes: number;
          day_start_time: string;
          breaks: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          days?: number[];
          periods_per_day?: number;
          period_length_minutes?: number;
          day_start_time?: string;
          breaks?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          days?: number[];
          periods_per_day?: number;
          period_length_minutes?: number;
          day_start_time?: string;
          breaks?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      exam_config: {
        Row: {
          id: string;
          organization_id: string;
          start_date: string;
          end_date: string;
          slots_per_day: number;
          min_gap_minutes: number;
          max_exams_per_day: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          start_date: string;
          end_date: string;
          slots_per_day?: number;
          min_gap_minutes?: number;
          max_exams_per_day?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          start_date?: string;
          end_date?: string;
          slots_per_day?: number;
          min_gap_minutes?: number;
          max_exams_per_day?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      constraints: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          constraint_type: string;
          scope: string;
          nature: Database['public']['Enums']['constraint_nature'];
          weight: number;
          params: Json;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          constraint_type: string;
          scope?: string;
          nature?: Database['public']['Enums']['constraint_nature'];
          weight?: number;
          params?: Json;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          constraint_type?: string;
          scope?: string;
          nature?: Database['public']['Enums']['constraint_nature'];
          weight?: number;
          params?: Json;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      schedules: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          mode: Database['public']['Enums']['schedule_mode'];
          status: Database['public']['Enums']['schedule_status'];
          version: number;
          parent_id: string | null;
          share_token: string | null;
          published_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          mode: Database['public']['Enums']['schedule_mode'];
          status?: Database['public']['Enums']['schedule_status'];
          version?: number;
          parent_id?: string | null;
          share_token?: string | null;
          published_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          mode?: Database['public']['Enums']['schedule_mode'];
          status?: Database['public']['Enums']['schedule_status'];
          version?: number;
          parent_id?: string | null;
          share_token?: string | null;
          published_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      schedule_entries: {
        Row: {
          id: string;
          organization_id: string;
          schedule_id: string;
          session_id: string;
          day: number;
          period: number;
          room_id: string | null;
          locked: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          schedule_id: string;
          session_id: string;
          day: number;
          period: number;
          room_id?: string | null;
          locked?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          schedule_id?: string;
          session_id?: string;
          day?: number;
          period?: number;
          room_id?: string | null;
          locked?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      scheduler_runs: {
        Row: {
          id: string;
          organization_id: string;
          schedule_id: string;
          algorithm: Database['public']['Enums']['scheduler_algorithm'];
          seed: number | null;
          status: string;
          stats: Json;
          score: number | null;
          started_at: string;
          finished_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          schedule_id: string;
          algorithm: Database['public']['Enums']['scheduler_algorithm'];
          seed?: number | null;
          status?: string;
          stats?: Json;
          score?: number | null;
          started_at?: string;
          finished_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          schedule_id?: string;
          algorithm?: Database['public']['Enums']['scheduler_algorithm'];
          seed?: number | null;
          status?: string;
          stats?: Json;
          score?: number | null;
          started_at?: string;
          finished_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: string;
          organization_id: string | null;
          actor_id: string | null;
          action: string;
          entity: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string | null;
          actor_id?: string | null;
          action: string;
          entity: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string | null;
          actor_id?: string | null;
          action?: string;
          entity?: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_org_member: {
        Args: { p_organization_id: string };
        Returns: boolean;
      };
      has_org_role: {
        Args: {
          p_organization_id: string;
          p_roles: Database['public']['Enums']['member_role'][];
        };
        Returns: boolean;
      };
      shares_organization_with: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      create_organization: {
        Args: {
          p_name: string;
          p_name_ar: string | null;
          p_slug: string;
          p_locale: string;
        };
        Returns: string;
      };
      accept_invitation: {
        Args: { p_token: string };
        Returns: string;
      };
      save_session: {
        Args: {
          p_session_id: string | null;
          p_organization_id: string;
          p_course_id: string;
          p_doctor_id: string | null;
          p_kind: Database['public']['Enums']['session_kind'];
          p_duration_periods: number;
          p_locked: boolean;
          p_fixed_day: number | null;
          p_fixed_period: number | null;
          p_required_room_type: Database['public']['Enums']['room_type'] | null;
          p_expected_students: number | null;
          p_notes: string | null;
          p_group_ids: string[];
        };
        Returns: string;
      };
      seed_demo_data: {
        Args: {
          p_organization_id: string;
          p_dataset: Json;
        };
        Returns: Json;
      };
      seed_demo_exam_data: {
        Args: {
          p_organization_id: string;
        };
        Returns: Json;
      };
      replace_schedule_entries: {
        Args: {
          p_schedule_id: string;
          p_entries: Json;
        };
        Returns: undefined;
      };
      create_schedule_version: {
        Args: {
          p_schedule_id: string;
          p_name?: string | null;
        };
        Returns: string;
      };
      publish_schedule: {
        Args: {
          p_schedule_id: string;
          p_publish?: boolean;
        };
        Returns: string | null;
      };
      get_public_schedule: {
        Args: { p_token: string };
        Returns: Json | null;
      };
      log_ai_call: {
        Args: {
          p_organization_id: string;
          p_feature: string;
          p_status: string;
          p_model: string | null;
          p_latency_ms: number;
          p_metadata?: Json;
        };
        Returns: undefined;
      };
    };
    Enums: {
      member_role: 'admin' | 'scheduler' | 'viewer';
      room_type: 'hall' | 'lab' | 'seminar' | 'online';
      course_type: 'lecture' | 'lab' | 'seminar';
      session_kind: 'lecture' | 'lab' | 'section' | 'exam';
      schedule_mode: 'timetable' | 'exam';
      schedule_status: 'draft' | 'published' | 'archived';
      constraint_nature: 'hard' | 'soft';
      invitation_status: 'pending' | 'accepted' | 'revoked' | 'expired';
      scheduler_algorithm: 'greedy' | 'dsatur' | 'backtracking' | 'auto';
    };
    CompositeTypes: Record<string, never>;
  };
};

export type Organization = Database['public']['Tables']['organizations']['Row'];
export type Profile = Database['public']['Tables']['profiles']['Row'];
export type Membership = Database['public']['Tables']['memberships']['Row'];
export type Invitation = Database['public']['Tables']['invitations']['Row'];
export type Schedule = Database['public']['Tables']['schedules']['Row'];
export type MemberRole = Database['public']['Enums']['member_role'];
