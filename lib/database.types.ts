export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      hub_inbound_emails: {
        Row: {
          attachments: Json
          body: string
          created_at: string
          files_pending: boolean
          files_tries: number
          from_email: string | null
          from_name: string | null
          full_text: string | null
          handled_at: string | null
          handled_by: string | null
          id: number
          known_as: string | null
          message_id: string | null
          quote_id: number | null
          received_at: string
          state: string
          subject: string
          suggested_quote_id: number | null
          user_id: string | null
          warning: string | null
          zoho_id: string
        }
        Insert: {
          attachments?: Json
          body?: string
          created_at?: string
          files_pending?: boolean
          files_tries?: number
          from_email?: string | null
          from_name?: string | null
          full_text?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          known_as?: string | null
          message_id?: string | null
          quote_id?: number | null
          received_at: string
          state?: string
          subject?: string
          suggested_quote_id?: number | null
          user_id?: string | null
          warning?: string | null
          zoho_id: string
        }
        Update: {
          attachments?: Json
          body?: string
          created_at?: string
          files_pending?: boolean
          files_tries?: number
          from_email?: string | null
          from_name?: string | null
          full_text?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          known_as?: string | null
          message_id?: string | null
          quote_id?: number | null
          received_at?: string
          state?: string
          subject?: string
          suggested_quote_id?: number | null
          user_id?: string | null
          warning?: string | null
          zoho_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_inbound_emails_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_suggested_quote_id_fkey"
            columns: ["suggested_quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_suggested_quote_id_fkey"
            columns: ["suggested_quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_inbound_emails_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_mailbox_state: {
        Row: {
          claimed_at: string | null
          id: boolean
          last_error: string | null
          last_ok_at: string | null
          started_at: string
        }
        Insert: {
          claimed_at?: string | null
          id?: boolean
          last_error?: string | null
          last_ok_at?: string | null
          started_at?: string
        }
        Update: {
          claimed_at?: string | null
          id?: boolean
          last_error?: string | null
          last_ok_at?: string | null
          started_at?: string
        }
        Relationships: []
      }
      hub_quote_files: {
        Row: {
          created_at: string
          id: number
          inbound_id: number | null
          message_id: number | null
          name: string
          path: string
          quote_id: number
          size: number
        }
        Insert: {
          created_at?: string
          id?: number
          inbound_id?: number | null
          message_id?: number | null
          name: string
          path: string
          quote_id: number
          size: number
        }
        Update: {
          created_at?: string
          id?: number
          inbound_id?: number | null
          message_id?: number | null
          name?: string
          path?: string
          quote_id?: number
          size?: number
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_files_inbound_id_fkey"
            columns: ["inbound_id"]
            isOneToOne: false
            referencedRelation: "hub_inbound_emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_files_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_files_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_files_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_events: {
        Row: {
          agent_id: string
          amount: number | null
          created_at: string
          customer_name: string
          description: string
          id: number
        }
        Insert: {
          agent_id: string
          amount?: number | null
          created_at?: string
          customer_name: string
          description: string
          id?: number
        }
        Update: {
          agent_id?: string
          amount?: number | null
          created_at?: string
          customer_name?: string
          description?: string
          id?: number
        }
        Relationships: [
          {
            foreignKeyName: "activity_events_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_events_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_verifications: {
        Row: {
          answers: Json
          completed_via: string | null
          created_at: string
          crm_checked_at: string | null
          crm_note_added: boolean
          crm_sync_attempts: number
          crm_sync_claimed_at: string | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          current_step: number
          logo_path: string | null
          review_note: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at: string | null
          updated_at: string
          staff_created_at: string | null
          staff_created_by: string | null
          staff_verified_by: string | null
          user_id: string
          zoho_account_id: string | null
          zoho_contact_id: string | null
          zoho_module: string | null
          zoho_owner_id: string | null
          zoho_record_id: string | null
        }
        Insert: {
          answers?: Json
          completed_via?: string | null
          created_at?: string
          crm_checked_at?: string | null
          crm_note_added?: boolean
          crm_sync_attempts?: number
          crm_sync_claimed_at?: string | null
          crm_sync_error?: string | null
          crm_synced_at?: string | null
          current_step?: number
          logo_path?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at?: string | null
          updated_at?: string
          staff_created_at?: string | null
          staff_created_by?: string | null
          staff_verified_by?: string | null
          user_id: string
          zoho_account_id?: string | null
          zoho_contact_id?: string | null
          zoho_module?: string | null
          zoho_owner_id?: string | null
          zoho_record_id?: string | null
        }
        Update: {
          answers?: Json
          completed_via?: string | null
          created_at?: string
          crm_checked_at?: string | null
          crm_note_added?: boolean
          crm_sync_attempts?: number
          crm_sync_claimed_at?: string | null
          crm_sync_error?: string | null
          crm_synced_at?: string | null
          current_step?: number
          logo_path?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at?: string | null
          updated_at?: string
          staff_created_at?: string | null
          staff_created_by?: string | null
          staff_verified_by?: string | null
          user_id?: string
          zoho_account_id?: string | null
          zoho_contact_id?: string | null
          zoho_module?: string | null
          zoho_owner_id?: string | null
          zoho_record_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          agent_id: string
          booked_at: string
          commission_rate: number
          created_at: string
          customer_id: number
          end_date: string
          id: number
          notes: string | null
          package_id: number | null
          quote_id: number | null
          start_date: string
          status: Database["public"]["Enums"]["booking_status"]
          total_amount: number
          travelers: number
          updated_at: string
          variant_id: number | null
        }
        Insert: {
          agent_id?: string
          booked_at?: string
          commission_rate: number
          created_at?: string
          customer_id: number
          end_date: string
          id?: number
          notes?: string | null
          package_id?: number | null
          quote_id?: number | null
          start_date: string
          status?: Database["public"]["Enums"]["booking_status"]
          total_amount: number
          travelers: number
          updated_at?: string
          variant_id?: number | null
        }
        Update: {
          agent_id?: string
          booked_at?: string
          commission_rate?: number
          created_at?: string
          customer_id?: number
          end_date?: string
          id?: number
          notes?: string | null
          package_id?: number | null
          quote_id?: number | null
          start_date?: string
          status?: Database["public"]["Enums"]["booking_status"]
          total_amount?: number
          travelers?: number
          updated_at?: string
          variant_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_stats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "quote_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_destination: boolean
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_destination?: boolean
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_destination?: boolean
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      certificates: {
        Row: {
          code: string
          course_id: string
          course_title: string
          id: string
          issued_at: string
          recipient_name: string
          user_id: string
        }
        Insert: {
          code: string
          course_id: string
          course_title: string
          id?: string
          issued_at?: string
          recipient_name: string
          user_id: string
        }
        Update: {
          code?: string
          course_id?: string
          course_title?: string
          id?: string
          issued_at?: string
          recipient_name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificates_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commissions: {
        Row: {
          agent_id: string
          amount: number
          booking_id: number
          created_at: string
          earned_at: string
          id: number
          status: Database["public"]["Enums"]["commission_status"]
        }
        Insert: {
          agent_id: string
          amount: number
          booking_id: number
          created_at?: string
          earned_at?: string
          id?: number
          status?: Database["public"]["Enums"]["commission_status"]
        }
        Update: {
          agent_id?: string
          amount?: number
          booking_id?: number
          created_at?: string
          earned_at?: string
          id?: number
          status?: Database["public"]["Enums"]["commission_status"]
        }
        Relationships: [
          {
            foreignKeyName: "commissions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commissions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commissions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "booking_details"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commissions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      course_groups: {
        Row: {
          course_id: string
          group_id: string
        }
        Insert: {
          course_id: string
          group_id: string
        }
        Update: {
          course_id?: string
          group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_groups_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          category_id: string | null
          certificate_enabled: boolean
          cover_key: string | null
          created_at: string
          created_by: string | null
          description: string | null
          estimated_minutes: number | null
          featured: boolean
          id: string
          level: Database["public"]["Enums"]["course_level"]
          published_at: string | null
          slug: string
          sort_order: number
          status: Database["public"]["Enums"]["course_status"]
          subtitle: string | null
          title: string
          updated_at: string
          visibility: Database["public"]["Enums"]["course_visibility"]
        }
        Insert: {
          category_id?: string | null
          certificate_enabled?: boolean
          cover_key?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          estimated_minutes?: number | null
          featured?: boolean
          id?: string
          level?: Database["public"]["Enums"]["course_level"]
          published_at?: string | null
          slug: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          subtitle?: string | null
          title: string
          updated_at?: string
          visibility?: Database["public"]["Enums"]["course_visibility"]
        }
        Update: {
          category_id?: string | null
          certificate_enabled?: boolean
          cover_key?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          estimated_minutes?: number | null
          featured?: boolean
          id?: string
          level?: Database["public"]["Enums"]["course_level"]
          published_at?: string | null
          slug?: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          subtitle?: string | null
          title?: string
          updated_at?: string
          visibility?: Database["public"]["Enums"]["course_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "courses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_sync_records: {
        Row: {
          agent_id: string
          crm_id: string
          entity_type: Database["public"]["Enums"]["crm_entity"]
          id: number
          last_synced_at: string
          portal_id: number
          sync_status: Database["public"]["Enums"]["crm_sync_status"]
        }
        Insert: {
          agent_id: string
          crm_id?: string
          entity_type: Database["public"]["Enums"]["crm_entity"]
          id?: number
          last_synced_at?: string
          portal_id: number
          sync_status?: Database["public"]["Enums"]["crm_sync_status"]
        }
        Update: {
          agent_id?: string
          crm_id?: string
          entity_type?: Database["public"]["Enums"]["crm_entity"]
          id?: number
          last_synced_at?: string
          portal_id?: number
          sync_status?: Database["public"]["Enums"]["crm_sync_status"]
        }
        Relationships: [
          {
            foreignKeyName: "crm_sync_records_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_sync_records_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          agent_id: string
          country: string | null
          created_at: string
          email: string
          first_name: string
          id: number
          last_name: string
          notes: string | null
          phone: string | null
          stage: Database["public"]["Enums"]["customer_stage"]
          updated_at: string
        }
        Insert: {
          address?: string | null
          agent_id?: string
          country?: string | null
          created_at?: string
          email: string
          first_name: string
          id?: number
          last_name: string
          notes?: string | null
          phone?: string | null
          stage?: Database["public"]["Enums"]["customer_stage"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          agent_id?: string
          country?: string | null
          created_at?: string
          email?: string
          first_name?: string
          id?: number
          last_name?: string
          notes?: string | null
          phone?: string | null
          stage?: Database["public"]["Enums"]["customer_stage"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          completed_at: string | null
          course_id: string
          enrolled_at: string
          id: string
          last_activity_at: string | null
          last_lesson_id: string | null
          progress_pct: number
          started_at: string | null
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          course_id: string
          enrolled_at?: string
          id?: string
          last_activity_at?: string | null
          last_lesson_id?: string | null
          progress_pct?: number
          started_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          course_id?: string
          enrolled_at?: string
          id?: string
          last_activity_at?: string | null
          last_lesson_id?: string | null
          progress_pct?: number
          started_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_last_lesson_id_fkey"
            columns: ["last_lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          added_by: string | null
          created_at: string
          group_id: string
          joined_via: string
          user_id: string
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          group_id: string
          joined_via?: string
          user_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          group_id?: string
          joined_via?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          join_code: string
          join_enabled: boolean
          name: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          join_code?: string
          join_enabled?: boolean
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          join_code?: string
          join_enabled?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_book_progress: {
        Row: {
          book_id: string
          page: number
          updated_at: string
          user_id: string
        }
        Insert: {
          book_id: string
          page?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          book_id?: string
          page?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_book_progress_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "hub_books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_book_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_book_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_books: {
        Row: {
          author: string | null
          cover_key: string | null
          created_at: string
          description: string | null
          file_key: string | null
          file_name: string | null
          file_size: number | null
          file_version: number
          id: string
          page_aspect: number | null
          page_count: number | null
          slug: string
          sort_order: number
          status: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at: string
        }
        Insert: {
          author?: string | null
          cover_key?: string | null
          created_at?: string
          description?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          file_version?: number
          id?: string
          page_aspect?: number | null
          page_count?: number | null
          slug: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at?: string
        }
        Update: {
          author?: string | null
          cover_key?: string | null
          created_at?: string
          description?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          file_version?: number
          id?: string
          page_aspect?: number | null
          page_count?: number | null
          slug?: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      hub_broadcasts: {
        Row: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          email_count: number
          group_ids: string[]
          href: string | null
          id: string
          recipient_count: number
          send_email: boolean
          title: string
        }
        Insert: {
          audience: string
          body: string
          created_at?: string
          created_by?: string | null
          email_count?: number
          group_ids?: string[]
          href?: string | null
          id?: string
          recipient_count?: number
          send_email?: boolean
          title: string
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          created_by?: string | null
          email_count?: number
          group_ids?: string[]
          href?: string | null
          id?: string
          recipient_count?: number
          send_email?: boolean
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_campaign_claims: {
        Row: {
          campaign: string
          channel: string
          company: string | null
          confirmed_at: string | null
          created_at: string
          email: string
          fam_opened_at: string | null
          first_name: string | null
          hub_invite_error: string | null
          hub_invited_at: string | null
          hub_member_emailed_at: string | null
          id: string
          is_independent: boolean
          kit_downloaded_at: string | null
          known: boolean
          last_error: string | null
          last_name: string | null
          phone: string | null
          sync_attempts: number
          sync_claimed_at: string | null
          synced_at: string | null
          synced_version: number
          updated_at: string
          version: number
          zoho_module: string | null
          zoho_record_id: string | null
        }
        Insert: {
          campaign: string
          channel?: string
          company?: string | null
          confirmed_at?: string | null
          created_at?: string
          email: string
          fam_opened_at?: string | null
          first_name?: string | null
          hub_invite_error?: string | null
          hub_invited_at?: string | null
          hub_member_emailed_at?: string | null
          id?: string
          is_independent?: boolean
          kit_downloaded_at?: string | null
          known?: boolean
          last_error?: string | null
          last_name?: string | null
          phone?: string | null
          sync_attempts?: number
          sync_claimed_at?: string | null
          synced_at?: string | null
          synced_version?: number
          updated_at?: string
          version?: number
          zoho_module?: string | null
          zoho_record_id?: string | null
        }
        Update: {
          campaign?: string
          channel?: string
          company?: string | null
          confirmed_at?: string | null
          created_at?: string
          email?: string
          fam_opened_at?: string | null
          first_name?: string | null
          hub_invite_error?: string | null
          hub_invited_at?: string | null
          hub_member_emailed_at?: string | null
          id?: string
          is_independent?: boolean
          kit_downloaded_at?: string | null
          known?: boolean
          last_error?: string | null
          last_name?: string | null
          phone?: string | null
          sync_attempts?: number
          sync_claimed_at?: string | null
          synced_at?: string | null
          synced_version?: number
          updated_at?: string
          version?: number
          zoho_module?: string | null
          zoho_record_id?: string | null
        }
        Relationships: []
      }
      hub_crm_leads: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          last_error: string | null
          payload: Json | null
          sent_at: string | null
          user_id: string
          zoho_record_id: string | null
        }
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          last_error?: string | null
          payload?: Json | null
          sent_at?: string | null
          user_id: string
          zoho_record_id?: string | null
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          last_error?: string | null
          payload?: Json | null
          sent_at?: string | null
          user_id?: string
          zoho_record_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_crm_leads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_crm_leads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_email_outbox: {
        Row: {
          attempts: number
          broadcast_id: string | null
          claimed_at: string | null
          created_at: string
          id: number
          kind: string
          last_error: string | null
          not_before: string | null
          payload: Json
          sent_at: string | null
          status: string
          subject: string
          dedupe_key: string | null
          to_email: string
          user_id: string | null
        }
        Insert: {
          attempts?: number
          broadcast_id?: string | null
          claimed_at?: string | null
          created_at?: string
          id?: number
          kind: string
          last_error?: string | null
          not_before?: string | null
          payload?: Json
          sent_at?: string | null
          status?: string
          subject: string
          dedupe_key?: string | null
          to_email: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          broadcast_id?: string | null
          claimed_at?: string | null
          created_at?: string
          id?: number
          kind?: string
          last_error?: string | null
          not_before?: string | null
          payload?: Json
          sent_at?: string | null
          status?: string
          subject?: string
          dedupe_key?: string | null
          to_email?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_email_outbox_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "hub_broadcast_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_email_outbox_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "hub_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_email_outbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_email_outbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_essentials: {
        Row: {
          amazon_url: string | null
          created_at: string
          description: string | null
          guide: Json
          id: string
          image_alt: string | null
          image_key: string | null
          intro: string | null
          layer: string
          slug: string
          sort_order: number
          status: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at: string
        }
        Insert: {
          amazon_url?: string | null
          created_at?: string
          description?: string | null
          guide?: Json
          id?: string
          image_alt?: string | null
          image_key?: string | null
          intro?: string | null
          layer?: string
          slug: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at?: string
        }
        Update: {
          amazon_url?: string | null
          created_at?: string
          description?: string | null
          guide?: Json
          id?: string
          image_alt?: string | null
          image_key?: string | null
          intro?: string | null
          layer?: string
          slug?: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      hub_saved_replies: {
        Row: { body: string; created_at: string; id: string; sort_order: number; title: string }
        Insert: { body: string; created_at?: string; id?: string; sort_order?: number; title: string }
        Update: { body?: string; created_at?: string; id?: string; sort_order?: number; title?: string }
        Relationships: []
      }
      hub_staff_prefs: {
        Row: { menu: string; quotes_scope: string; quotes_view: string; user_id: string }
        Insert: { menu?: string; quotes_scope?: string; quotes_view?: string; user_id: string }
        Update: { menu?: string; quotes_scope?: string; quotes_view?: string; user_id?: string }
        Relationships: []
      }
      hub_tours: {
        Row: { last_step: string | null; status: string; tour: string; user_id: string; version: number }
        Insert: { last_step?: string | null; status?: string; tour: string; user_id: string; version?: number }
        Update: { last_step?: string | null; status?: string; tour?: string; user_id?: string; version?: number }
        Relationships: []
      }
      hub_faq_categories: {
        Row: {
          created_at: string
          id: string
          name: string
          note: string | null
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          note?: string | null
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          note?: string | null
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      hub_advisor_intake: {
        Row: { books_through_host: string | null; client_alert_at: string | null; created_at: string; first_run: boolean; has_client_now: boolean | null; host_agency: string | null; questions_answered_at: string | null; questions_dismissed_at: string | null; sold_costa_rica: string | null; updated_at: string; user_id: string }
        Insert: { books_through_host?: string | null; client_alert_at?: string | null; first_run?: boolean; has_client_now?: boolean | null; host_agency?: string | null; questions_dismissed_at?: string | null; sold_costa_rica?: string | null; user_id: string }
        Update: { books_through_host?: string | null; client_alert_at?: string | null; first_run?: boolean; has_client_now?: boolean | null; host_agency?: string | null; questions_dismissed_at?: string | null; sold_costa_rica?: string | null; user_id?: string }
        Relationships: []
      }
      hub_host_agencies: {
        Row: { name: string; synced_at: string; zoho_account_id: string }
        Insert: { name: string; synced_at?: string; zoho_account_id: string }
        Update: { name?: string; synced_at?: string; zoho_account_id?: string }
        Relationships: []
      }
      hub_faqs: {
        Row: {
          answer: string
          category_id: string
          created_at: string
          id: string
          question: string
          sort_order: number
          status: Database["public"]["Enums"]["course_status"]
          updated_at: string
        }
        Insert: {
          answer: string
          category_id: string
          created_at?: string
          id?: string
          question: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          updated_at?: string
        }
        Update: {
          answer?: string
          category_id?: string
          created_at?: string
          id?: string
          question?: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_faqs_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "hub_faq_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_fam_interest_opens: {
        Row: {
          fam_trip_id: string
          id: number
          opened_at: string
          opened_on: string
          user_id: string
        }
        Insert: {
          fam_trip_id: string
          id?: number
          opened_at?: string
          opened_on?: string
          user_id: string
        }
        Update: {
          fam_trip_id?: string
          id?: number
          opened_at?: string
          opened_on?: string
          user_id?: string
        }
        Relationships: []
      }
      hub_fam_trip_groups: {
        Row: {
          fam_trip_id: string
          group_id: string
        }
        Insert: {
          fam_trip_id: string
          group_id: string
        }
        Update: {
          fam_trip_id?: string
          group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_fam_trip_groups_fam_trip_id_fkey"
            columns: ["fam_trip_id"]
            isOneToOne: false
            referencedRelation: "hub_fam_trips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_fam_trip_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_fam_trips: {
        Row: {
          advisor_cost: string | null
          apply_deadline: string | null
          apply_note: string | null
          spots: number | null
          spots_left_note: string | null
          audience: string
          body: Json | null
          created_at: string
          cta_label: string
          cta_url: string | null
          expect: string | null
          file_key: string | null
          file_name: string | null
          file_size: number | null
          id: string
          image_alt: string | null
          image_key: string | null
          nights: number
          regions: string[]
          segments: string[]
          slug: string
          sort_order: number
          starts_on: string | null
          status: Database["public"]["Enums"]["course_status"]
          summary: string
          timing_label: string | null
          title: string
          updated_at: string
        }
        Insert: {
          advisor_cost?: string | null
          apply_deadline?: string | null
          apply_note?: string | null
          spots?: number | null
          spots_left_note?: string | null
          audience?: string
          body?: Json | null
          created_at?: string
          cta_label?: string
          cta_url?: string | null
          expect?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          image_alt?: string | null
          image_key?: string | null
          nights: number
          regions?: string[]
          segments?: string[]
          slug: string
          sort_order?: number
          starts_on?: string | null
          status?: Database["public"]["Enums"]["course_status"]
          summary: string
          timing_label?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          advisor_cost?: string | null
          apply_deadline?: string | null
          apply_note?: string | null
          spots?: number | null
          spots_left_note?: string | null
          audience?: string
          body?: Json | null
          created_at?: string
          cta_label?: string
          cta_url?: string | null
          expect?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          image_alt?: string | null
          image_key?: string | null
          nights?: number
          regions?: string[]
          segments?: string[]
          slug?: string
          sort_order?: number
          starts_on?: string | null
          status?: Database["public"]["Enums"]["course_status"]
          summary?: string
          timing_label?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      hub_home_banner_clicks: {
        Row: {
          clicked_at: string
          id: number
          image_key: string
          link: string
          slot: string
          user_id: string | null
        }
        Insert: {
          clicked_at?: string
          id?: never
          image_key: string
          link: string
          slot: string
          user_id?: string | null
        }
        Update: {
          clicked_at?: string
          id?: never
          image_key?: string
          link?: string
          slot?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_home_banner_clicks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_home_settings: {
        Row: {
          commission_note: string | null
          id: boolean
          layout: Json
          right_banner: Json
          top_banner: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          commission_note?: string | null
          id?: boolean
          layout?: Json
          right_banner?: Json
          top_banner?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          commission_note?: string | null
          id?: boolean
          layout?: Json
          right_banner?: Json
          top_banner?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_home_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_links: {
        Row: {
          created_at: string
          description: string | null
          group_key: string
          id: string
          sort_order: number
          title: string
          url: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          group_key: string
          id?: string
          sort_order?: number
          title: string
          url: string
        }
        Update: {
          created_at?: string
          description?: string | null
          group_key?: string
          id?: string
          sort_order?: number
          title?: string
          url?: string
        }
        Relationships: []
      }
      hub_notification_prefs: {
        Row: {
          announcement_emails: boolean
          unsubscribe_token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          announcement_emails?: boolean
          unsubscribe_token?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          announcement_emails?: boolean
          unsubscribe_token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_notification_prefs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_notification_prefs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_notifications: {
        Row: {
          body: string | null
          broadcast_id: string | null
          created_at: string
          href: string | null
          id: number
          kind: string
          read_at: string | null
          title: string
          updates: number
          user_id: string
        }
        Insert: {
          body?: string | null
          broadcast_id?: string | null
          created_at?: string
          href?: string | null
          id?: number
          kind: string
          read_at?: string | null
          title: string
          updates?: number
          user_id: string
        }
        Update: {
          body?: string | null
          broadcast_id?: string | null
          created_at?: string
          href?: string | null
          id?: number
          kind?: string
          read_at?: string | null
          title?: string
          updates?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_notifications_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "hub_broadcast_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_notifications_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "hub_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_offers: {
        Row: {
          course_id: string | null
          ideal_client: string | null
          included: string[]
          nights: number | null
          not_included: string[]
          places: string[]
          body: Json | null
          created_at: string
          cta_label: string | null
          cta_url: string | null
          excerpt: string | null
          file_key: string | null
          file_name: string | null
          file_size: number | null
          id: string
          image_key: string | null
          link_url: string | null
          slug: string
          sort_order: number
          status: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at: string
          valid_from: string | null
          valid_until: string | null
        }
        Insert: {
          course_id?: string | null
          ideal_client?: string | null
          included?: string[]
          nights?: number | null
          not_included?: string[]
          places?: string[]
          body?: Json | null
          created_at?: string
          cta_label?: string | null
          cta_url?: string | null
          excerpt?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          image_key?: string | null
          link_url?: string | null
          slug: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
        }
        Update: {
          course_id?: string | null
          ideal_client?: string | null
          included?: string[]
          nights?: number | null
          not_included?: string[]
          places?: string[]
          body?: Json | null
          created_at?: string
          cta_label?: string | null
          cta_url?: string | null
          excerpt?: string | null
          file_key?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          image_key?: string | null
          link_url?: string | null
          slug?: string
          sort_order?: number
          status?: Database["public"]["Enums"]["course_status"]
          title?: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
        }
        Relationships: []
      }
      hub_quote_messages: {
        Row: {
          body: string
          created_at: string
          crm_note_added: boolean
          from_staff: boolean
          id: number
          inbound_id: number | null
          sender_name: string | null
          via_email: boolean
          kind: string
          quote_id: number
          sender_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          crm_note_added?: boolean
          from_staff?: boolean
          id?: number
          inbound_id?: number | null
          sender_name?: string | null
          via_email?: boolean
          kind?: string
          quote_id: number
          sender_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          crm_note_added?: boolean
          from_staff?: boolean
          id?: number
          inbound_id?: number | null
          sender_name?: string | null
          via_email?: boolean
          kind?: string
          quote_id?: number
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_profile_emails: {
        Row: { created_at: string; created_by: string | null; email: string; id: number; user_id: string }
        Insert: { created_at?: string; created_by?: string | null; email: string; id?: number; user_id: string }
        Update: { created_at?: string; created_by?: string | null; email?: string; id?: number; user_id?: string }
        Relationships: []
      }
      hub_quote_colleagues: {
        Row: { added_by: string | null; added_by_staff: boolean; created_at: string; email: string; id: number; name: string | null; quote_id: number; removed_at: string | null; removed_by: string | null; stop_token: string }
        Insert: { added_by?: string | null; added_by_staff?: boolean; email: string; name?: string | null; quote_id: number }
        Update: { name?: string | null; removed_at?: string | null; removed_by?: string | null }
        Relationships: []
      }
      hub_quote_access_tokens: {
        Row: {
          colleague_id: number | null
          created_at: string
          expires_at: string
          first_used_at: string | null
          id: number
          last_used_at: string | null
          outbox_id: number | null
          quote_id: number
          revoked_at: string | null
          revoked_reason: string | null
          token_hash: string
          use_count: number
          user_id: string
        }
        Insert: { expires_at: string; quote_id: number; token_hash: string; user_id: string; outbox_id?: number | null; revoked_at?: string | null; revoked_reason?: string | null }
        Update: { expires_at?: string; revoked_at?: string | null; revoked_reason?: string | null; last_used_at?: string | null }
        Relationships: []
      }
      hub_quote_desk_settings: {
        Row: {
          digest_enabled: boolean
          digest_hour: number
          hold_minutes: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          digest_enabled?: boolean
          digest_hour?: number
          hold_minutes?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          digest_enabled?: boolean
          digest_hour?: number
          hold_minutes?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_desk_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_held: {
        Row: {
          args: Json
          base_status: Database["public"]["Enums"]["hub_quote_status"]
          created_at: string
          created_by: string | null
          done_at: string | null
          done_by: string | null
          id: number
          kind: string
          next_status: Database["public"]["Enums"]["hub_quote_status"]
          problem: string | null
          quote_id: number
          release_at: string
          scheduled: boolean
          state: string
          tells: boolean
        }
        Insert: {
          args?: Json
          base_status: Database["public"]["Enums"]["hub_quote_status"]
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          id?: never
          kind: string
          next_status: Database["public"]["Enums"]["hub_quote_status"]
          problem?: string | null
          quote_id: number
          release_at: string
          scheduled?: boolean
          state?: string
          tells?: boolean
        }
        Update: {
          args?: Json
          base_status?: Database["public"]["Enums"]["hub_quote_status"]
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          id?: never
          kind?: string
          next_status?: Database["public"]["Enums"]["hub_quote_status"]
          problem?: string | null
          quote_id?: number
          release_at?: string
          scheduled?: boolean
          state?: string
          tells?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_held_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_held_done_by_fkey"
            columns: ["done_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_held_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_digest_runs: {
        Row: {
          counts: Json
          created_at: string
          day: string
          outcome: string
          recipients: number
          total: number
        }
        Insert: {
          counts?: Json
          created_at?: string
          day: string
          outcome: string
          recipients?: number
          total?: number
        }
        Update: {
          counts?: Json
          created_at?: string
          day?: string
          outcome?: string
          recipients?: number
          total?: number
        }
        Relationships: [
        ]
      }
      hub_quote_working: {
        Row: { by_id: string | null; note: string | null; quote_id: number; started_at: string; updated_at: string }
        Insert: { by_id?: string | null; note?: string | null; quote_id: number; started_at?: string; updated_at?: string }
        Update: { by_id?: string | null; note?: string | null; quote_id?: number; started_at?: string; updated_at?: string }
        Relationships: [
          {
            foreignKeyName: "hub_quote_working_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_working_by_id_fkey"
            columns: ["by_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_owners: {
        Row: {
          how: string
          owner_id: string
          quote_id: number
          set_at: string
          set_by: string | null
        }
        Insert: {
          how?: string
          owner_id: string
          quote_id: number
          set_at?: string
          set_by?: string | null
        }
        Update: {
          how?: string
          owner_id?: string
          quote_id?: number
          set_at?: string
          set_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_owners_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_owners_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_owners_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_closing: {
        Row: {
          close_note: string | null
          close_reason: string | null
          follow_up_on: string | null
          quote_id: number
        }
        Insert: {
          close_note?: string | null
          close_reason?: string | null
          follow_up_on?: string | null
          quote_id: number
        }
        Update: {
          close_note?: string | null
          close_reason?: string | null
          follow_up_on?: string | null
          quote_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_closing_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_staff_notes: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: number
          kind: string
          quote_id: number
        }
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: number
          kind?: string
          quote_id: number
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: number
          kind?: string
          quote_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_staff_notes_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_staff_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_after: {
        Row: {
          balance_amount: number | null
          balance_due: string | null
          balance_received_on: string | null
          booking_number: string | null
          created_at: string
          deposit_amount: number | null
          deposit_due: string | null
          deposit_received_on: string | null
          note: string | null
          notified_at: string | null
          quote_id: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          balance_amount?: number | null
          balance_due?: string | null
          balance_received_on?: string | null
          booking_number?: string | null
          created_at?: string
          deposit_amount?: number | null
          deposit_due?: string | null
          deposit_received_on?: string | null
          note?: string | null
          notified_at?: string | null
          quote_id: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          balance_amount?: number | null
          balance_due?: string | null
          balance_received_on?: string | null
          booking_number?: string | null
          created_at?: string
          deposit_amount?: number | null
          deposit_due?: string | null
          deposit_received_on?: string | null
          note?: string | null
          notified_at?: string | null
          quote_id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      hub_quote_crm_notes: {
        Row: {
          added: boolean
          body: string
          created_at: string
          id: number
          note_key: string | null
          quote_id: number
          title: string
        }
        Insert: {
          added?: boolean
          body: string
          created_at?: string
          id?: number
          note_key?: string | null
          quote_id: number
          title: string
        }
        Update: {
          added?: boolean
          body?: string
          created_at?: string
          id?: number
          note_key?: string | null
          quote_id?: number
          title?: string
        }
        Relationships: []
      }
      hub_quote_proposal_options: {
        Row: {
          created_at: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: number
          name: string
          note: string | null
          position: number
          proposal_id: number
          total_price: number | null
          url: string | null
        }
        Insert: {
          created_at?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: number
          name: string
          note?: string | null
          position: number
          proposal_id: number
          total_price?: number | null
          url?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: number
          name?: string
          note?: string | null
          position?: number
          proposal_id?: number
          total_price?: number | null
          url?: string | null
        }
        Relationships: []
      }
      hub_quote_proposals: {
        Row: {
          created_at: string
          created_by: string | null
          external_id: string | null
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: number
          note: string | null
          provider: string
          quote_id: number
          total_price: number | null
          url: string | null
          valid_until: string | null
          version: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: number
          note?: string | null
          provider?: string
          quote_id: number
          total_price?: number | null
          url?: string | null
          valid_until?: string | null
          version: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          external_id?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: number
          note?: string | null
          provider?: string
          quote_id?: number
          total_price?: number | null
          url?: string | null
          valid_until?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_proposals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_proposals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_proposals_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_proposals_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "hub_quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_requests: {
        Row: {
          adults: number
          agent_id: string
          agent_unread: boolean
          budget_per_person: number | null
          children: number
          client_key: string
          course_id: string | null
          created_at: string
          crm_attempts: number
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_mobile: string | null
          updated_at: string
          staff_created: boolean
          created_by: string | null
          origin: string
          trip_kind: string | null
          nights: number | null
          arrival_airport: string | null
          arrival_airport_other: string | null
          children_ages: number[] | null
          rooming: string | null
          activity_level: string | null
          budget_includes_flights: string | null
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }
        Insert: {
          course_id?: string | null
          adults: number
          agent_id: string
          agent_unread?: boolean
          budget_per_person?: number | null
          children?: number
          client_key: string
          created_at?: string
          crm_attempts?: number
          crm_claimed_at?: string | null
          crm_notice?: string | null
          crm_request_note_added?: boolean
          crm_sync_error?: string | null
          crm_synced_at?: string | null
          crm_tagged?: boolean
          departure_city?: string | null
          destination?: string
          email_mark?: string
          email_reply_to?: string | null
          email_subject?: string | null
          end_date?: string | null
          flexible_dates?: boolean
          id?: number
          interests?: string | null
          last_activity_at?: string
          notes?: string | null
          purpose?: string | null
          rooms?: number | null
          source_kind?: string | null
          source_slug?: string | null
          source_title?: string | null
          staff_unread?: boolean
          accepted_proposal_id?: number | null
          accepted_option_id?: number | null
          close_kind?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_from_status?: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at?: string | null
          crm_last_attempt_at?: string | null
          first_answered_at?: string | null
          stage_push_attempts?: number
          waiting_since?: string | null
          zoho_gone_at?: string | null
          zoho_missing_checks?: number
          stage_push_pending?: boolean
          start_date?: string | null
          status?: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at?: string
          title: string
          trip_mobile?: string | null
          updated_at?: string
          staff_created?: boolean
          created_by?: string | null
          origin?: string
          trip_kind?: string | null
          nights?: number | null
          arrival_airport?: string | null
          arrival_airport_other?: string | null
          children_ages?: number[] | null
          rooming?: string | null
          activity_level?: string | null
          budget_includes_flights?: string | null
          zoho_checked_at?: string | null
          zoho_deal_id?: string | null
          zoho_deal_name?: string | null
          zoho_deal_number?: string | null
        }
        Update: {
          course_id?: string | null
          adults?: number
          agent_id?: string
          agent_unread?: boolean
          budget_per_person?: number | null
          children?: number
          client_key?: string
          created_at?: string
          crm_attempts?: number
          crm_claimed_at?: string | null
          crm_notice?: string | null
          crm_request_note_added?: boolean
          crm_sync_error?: string | null
          crm_synced_at?: string | null
          crm_tagged?: boolean
          departure_city?: string | null
          destination?: string
          email_mark?: string
          email_reply_to?: string | null
          email_subject?: string | null
          end_date?: string | null
          flexible_dates?: boolean
          id?: number
          interests?: string | null
          last_activity_at?: string
          notes?: string | null
          purpose?: string | null
          rooms?: number | null
          source_kind?: string | null
          source_slug?: string | null
          source_title?: string | null
          staff_unread?: boolean
          accepted_proposal_id?: number | null
          accepted_option_id?: number | null
          close_kind?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_from_status?: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at?: string | null
          crm_last_attempt_at?: string | null
          first_answered_at?: string | null
          stage_push_attempts?: number
          waiting_since?: string | null
          zoho_gone_at?: string | null
          zoho_missing_checks?: number
          stage_push_pending?: boolean
          start_date?: string | null
          status?: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at?: string
          title?: string
          trip_mobile?: string | null
          updated_at?: string
          staff_created?: boolean
          created_by?: string | null
          origin?: string
          trip_kind?: string | null
          nights?: number | null
          arrival_airport?: string | null
          arrival_airport_other?: string | null
          children_ages?: number[] | null
          rooming?: string | null
          activity_level?: string | null
          budget_includes_flights?: string | null
          zoho_checked_at?: string | null
          zoho_deal_id?: string | null
          zoho_deal_name?: string | null
          zoho_deal_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_rate_hits: {
        Row: {
          at: string
          bucket: string
          key: string
        }
        Insert: {
          at?: string
          bucket: string
          key: string
        }
        Update: {
          at?: string
          bucket?: string
          key?: string
        }
        Relationships: []
      }
      hub_report_runs: {
        Row: {
          attempts: number
          created_at: string
          download_token_hash: string | null
          error: string | null
          finished_at: string | null
          id: string
          period_end: string
          period_start: string
          recipients: string[]
          schedule_id: string
          sent_by: string | null
          stats: Json
          status: string
          subject: string | null
          trigger: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          download_token_hash?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          period_end: string
          period_start: string
          recipients: string[]
          schedule_id: string
          sent_by?: string | null
          stats?: Json
          status?: string
          subject?: string | null
          trigger: string
        }
        Update: {
          attempts?: number
          created_at?: string
          download_token_hash?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          period_end?: string
          period_start?: string
          recipients?: string[]
          schedule_id?: string
          sent_by?: string | null
          stats?: Json
          status?: string
          subject?: string | null
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_report_runs_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "hub_report_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_report_runs_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_report_runs_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_report_schedules: {
        Row: {
          active_since: string | null
          category_id: string | null
          created_at: string
          created_by: string | null
          enabled: boolean
          everything_next: boolean
          frequency: string
          id: string
          name: string
          note: string | null
          recipients: string[]
          sections: string[]
          updated_at: string
          weekday: number
        }
        Insert: {
          active_since?: string | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          everything_next?: boolean
          frequency?: string
          id?: string
          name: string
          note?: string | null
          recipients: string[]
          sections?: string[]
          updated_at?: string
          weekday?: number
        }
        Update: {
          active_since?: string | null
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          everything_next?: boolean
          frequency?: string
          id?: string
          name?: string
          note?: string | null
          recipients?: string[]
          sections?: string[]
          updated_at?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "hub_report_schedules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_report_schedules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_report_schedules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_roles: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          permissions: Json
          system_key: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          permissions?: Json
          system_key?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          permissions?: Json
          system_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_roles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_roles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_events: {
        Row: {
          course_id: string | null
          created_at: string
          event: string
          id: number
          lesson_id: string | null
          payload: Json
          user_id: string | null
        }
        Insert: {
          course_id?: string | null
          created_at?: string
          event: string
          id?: never
          lesson_id?: string | null
          payload?: Json
          user_id?: string | null
        }
        Update: {
          course_id?: string | null
          created_at?: string
          event?: string
          id?: never
          lesson_id?: string | null
          payload?: Json
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "learning_events_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_events_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_time_daily: {
        Row: {
          course_id: string
          day: string
          seconds: number
          user_id: string
        }
        Insert: {
          course_id: string
          day?: string
          seconds?: number
          user_id: string
        }
        Update: {
          course_id?: string
          day?: string
          seconds?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_time_daily_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_time_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_time_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_progress: {
        Row: {
          completed_at: string | null
          course_id: string
          last_position_seconds: number
          lesson_id: string
          seconds_spent: number
          started_at: string
          status: Database["public"]["Enums"]["progress_status"]
          updated_at: string
          user_id: string
          watch_pct: number
        }
        Insert: {
          completed_at?: string | null
          course_id: string
          last_position_seconds?: number
          lesson_id: string
          seconds_spent?: number
          started_at?: string
          status?: Database["public"]["Enums"]["progress_status"]
          updated_at?: string
          user_id: string
          watch_pct?: number
        }
        Update: {
          completed_at?: string | null
          course_id?: string
          last_position_seconds?: number
          lesson_id?: string
          seconds_spent?: number
          started_at?: string
          status?: Database["public"]["Enums"]["progress_status"]
          updated_at?: string
          user_id?: string
          watch_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "lesson_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          body: Json | null
          course_id: string
          created_at: string
          duration_seconds: number | null
          external_url: string | null
          file_key: string | null
          file_mime: string | null
          file_name: string | null
          file_size: number | null
          id: string
          is_required: boolean
          module_id: string
          poster_key: string | null
          required_completion_pct: number
          sort_order: number
          summary: string | null
          title: string
          type: Database["public"]["Enums"]["lesson_type"]
          updated_at: string
          video_key: string | null
        }
        Insert: {
          body?: Json | null
          course_id: string
          created_at?: string
          duration_seconds?: number | null
          external_url?: string | null
          file_key?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          is_required?: boolean
          module_id: string
          poster_key?: string | null
          required_completion_pct?: number
          sort_order?: number
          summary?: string | null
          title: string
          type?: Database["public"]["Enums"]["lesson_type"]
          updated_at?: string
          video_key?: string | null
        }
        Update: {
          body?: Json | null
          course_id?: string
          created_at?: string
          duration_seconds?: number | null
          external_url?: string | null
          file_key?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          is_required?: boolean
          module_id?: string
          poster_key?: string | null
          required_completion_pct?: number
          sort_order?: number
          summary?: string | null
          title?: string
          type?: Database["public"]["Enums"]["lesson_type"]
          updated_at?: string
          video_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
        ]
      }
      module_requirements: {
        Row: {
          module_id: string
          required_module_id: string
        }
        Insert: {
          module_id: string
          required_module_id: string
        }
        Update: {
          module_id?: string
          required_module_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "module_requirements_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "module_requirements_required_module_id_fkey"
            columns: ["required_module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
        ]
      }
      modules: {
        Row: {
          course_id: string
          cover_key: string | null
          created_at: string
          description: string | null
          id: string
          sort_order: number
          title: string
          updated_at: string
        }
        Insert: {
          course_id: string
          cover_key?: string | null
          created_at?: string
          description?: string | null
          id?: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          course_id?: string
          cover_key?: string | null
          created_at?: string
          description?: string | null
          id?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "modules_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          agent_id: string
          body: string | null
          created_at: string
          href: string | null
          id: number
          read_at: string | null
          title: string
        }
        Insert: {
          agent_id: string
          body?: string | null
          created_at?: string
          href?: string | null
          id?: number
          read_at?: string | null
          title: string
        }
        Update: {
          agent_id?: string
          body?: string | null
          created_at?: string
          href?: string | null
          id?: number
          read_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      package_reviews: {
        Row: {
          author_location: string | null
          author_name: string
          body: string
          created_at: string
          id: number
          package_id: number
          rating: number
          title: string
          traveled_on: string | null
          traveler_type: string | null
        }
        Insert: {
          author_location?: string | null
          author_name: string
          body: string
          created_at?: string
          id?: number
          package_id: number
          rating: number
          title: string
          traveled_on?: string | null
          traveler_type?: string | null
        }
        Update: {
          author_location?: string | null
          author_name?: string
          body?: string
          created_at?: string
          id?: number
          package_id?: number
          rating?: number
          title?: string
          traveled_on?: string | null
          traveler_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "package_reviews_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["id"]
          },
        ]
      }
      packages: {
        Row: {
          commission_rate: number
          created_at: string
          description: string
          destination: string
          duration_days: number
          embedding: string | null
          featured_rank: number | null
          gallery: string[]
          highlights: string[]
          id: number
          image_url: string
          inclusions: string[]
          is_active: boolean
          is_featured: boolean
          itinerary: Json
          kid_friendly: boolean
          min_age: number | null
          name: string
          price_per_person: number
          rating: number
          review_count: number
          schedule: Json
          settings: Database["public"]["Enums"]["destination_setting"][]
          trip_types: Database["public"]["Enums"]["trip_type"][]
          updated_at: string
          what_to_bring: string[]
        }
        Insert: {
          commission_rate: number
          created_at?: string
          description: string
          destination: string
          duration_days: number
          embedding?: string | null
          featured_rank?: number | null
          gallery?: string[]
          highlights?: string[]
          id?: number
          image_url: string
          inclusions?: string[]
          is_active?: boolean
          is_featured?: boolean
          itinerary?: Json
          kid_friendly?: boolean
          min_age?: number | null
          name: string
          price_per_person: number
          rating?: number
          review_count?: number
          schedule?: Json
          settings?: Database["public"]["Enums"]["destination_setting"][]
          trip_types?: Database["public"]["Enums"]["trip_type"][]
          updated_at?: string
          what_to_bring?: string[]
        }
        Update: {
          commission_rate?: number
          created_at?: string
          description?: string
          destination?: string
          duration_days?: number
          embedding?: string | null
          featured_rank?: number | null
          gallery?: string[]
          highlights?: string[]
          id?: number
          image_url?: string
          inclusions?: string[]
          is_active?: boolean
          is_featured?: boolean
          itinerary?: Json
          kid_friendly?: boolean
          min_age?: number | null
          name?: string
          price_per_person?: number
          rating?: number
          review_count?: number
          schedule?: Json
          settings?: Database["public"]["Enums"]["destination_setting"][]
          trip_types?: Database["public"]["Enums"]["trip_type"][]
          updated_at?: string
          what_to_bring?: string[]
        }
        Relationships: []
      }
      payment_transactions: {
        Row: {
          agent_id: string
          amount_cents: number
          booking_id: number | null
          created_at: string
          currency: string
          customer_email: string
          description: string
          id: string
          payment_url: string | null
          status: Database["public"]["Enums"]["payment_status"]
        }
        Insert: {
          agent_id?: string
          amount_cents: number
          booking_id?: number | null
          created_at?: string
          currency?: string
          customer_email: string
          description: string
          id?: string
          payment_url?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Update: {
          agent_id?: string
          amount_cents?: number
          booking_id?: number | null
          created_at?: string
          currency?: string
          customer_email?: string
          description?: string
          id?: string
          payment_url?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
        }
        Relationships: [
          {
            foreignKeyName: "payment_transactions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_transactions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_transactions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "booking_details"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_transactions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          company: string | null
          country: string | null
          created_at: string
          email: string
          first_name: string | null
          full_name: string | null
          hub_onboarded_at: string | null
          hub_role_id: string | null
          id: string
          is_independent: boolean
          job_title: string | null
          last_name: string | null
          last_seen_at: string | null
          onboarded_at: string | null
          phone: string | null
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          company?: string | null
          country?: string | null
          created_at?: string
          email: string
          first_name?: string | null
          full_name?: string | null
          hub_onboarded_at?: string | null
          hub_role_id?: string | null
          id: string
          is_independent?: boolean
          job_title?: string | null
          last_name?: string | null
          last_seen_at?: string | null
          onboarded_at?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          company?: string | null
          country?: string | null
          created_at?: string
          email?: string
          first_name?: string | null
          full_name?: string | null
          hub_onboarded_at?: string | null
          hub_role_id?: string | null
          id?: string
          is_independent?: boolean
          job_title?: string | null
          last_name?: string | null
          last_seen_at?: string | null
          onboarded_at?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_hub_role_id_fkey"
            columns: ["hub_role_id"]
            isOneToOne: false
            referencedRelation: "hub_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          answers: Json
          created_at: string
          id: string
          passed: boolean
          quiz_id: string
          score: number
          user_id: string
        }
        Insert: {
          answers: Json
          created_at?: string
          id?: string
          passed: boolean
          quiz_id: string
          score: number
          user_id: string
        }
        Update: {
          answers?: Json
          created_at?: string
          id?: string
          passed?: boolean
          quiz_id?: string
          score?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_questions: {
        Row: {
          correct: Json
          explanation: string | null
          id: string
          options: Json
          prompt: string
          quiz_id: string
          sort_order: number
          type: Database["public"]["Enums"]["question_type"]
        }
        Insert: {
          correct?: Json
          explanation?: string | null
          id?: string
          options?: Json
          prompt: string
          quiz_id: string
          sort_order?: number
          type?: Database["public"]["Enums"]["question_type"]
        }
        Update: {
          correct?: Json
          explanation?: string | null
          id?: string
          options?: Json
          prompt?: string
          quiz_id?: string
          sort_order?: number
          type?: Database["public"]["Enums"]["question_type"]
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          created_at: string
          id: string
          lesson_id: string
          max_attempts: number | null
          passing_score: number
          shuffle_questions: boolean
        }
        Insert: {
          created_at?: string
          id?: string
          lesson_id: string
          max_attempts?: number | null
          passing_score?: number
          shuffle_questions?: boolean
        }
        Update: {
          created_at?: string
          id?: string
          lesson_id?: string
          max_attempts?: number | null
          passing_score?: number
          shuffle_questions?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: true
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_messages: {
        Row: {
          body: string
          created_at: string
          from_staff: boolean
          id: number
          kind: string
          quote_id: number
          sender_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          from_staff?: boolean
          id?: number
          kind?: string
          quote_id: number
          sender_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          from_staff?: boolean
          id?: number
          kind?: string
          quote_id?: number
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_proposals: {
        Row: {
          created_at: string
          id: number
          published_at: string | null
          quote_id: number
          status: Database["public"]["Enums"]["proposal_status"]
          updated_at: string
          version: number
        }
        Insert: {
          created_at?: string
          id?: number
          published_at?: string | null
          quote_id: number
          status?: Database["public"]["Enums"]["proposal_status"]
          updated_at?: string
          version: number
        }
        Update: {
          created_at?: string
          id?: number
          published_at?: string | null
          quote_id?: number
          status?: Database["public"]["Enums"]["proposal_status"]
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_versions_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_requests: {
        Row: {
          agent_id: string
          budget: number | null
          created_at: string
          customer_id: number
          destination: string | null
          end_date: string
          id: number
          notes: string | null
          package_id: number | null
          start_date: string
          status: Database["public"]["Enums"]["quote_status"]
          travelers: number
          updated_at: string
        }
        Insert: {
          agent_id?: string
          budget?: number | null
          created_at?: string
          customer_id: number
          destination?: string | null
          end_date: string
          id?: number
          notes?: string | null
          package_id?: number | null
          start_date: string
          status?: Database["public"]["Enums"]["quote_status"]
          travelers: number
          updated_at?: string
        }
        Update: {
          agent_id?: string
          budget?: number | null
          created_at?: string
          customer_id?: number
          destination?: string | null
          end_date?: string
          id?: number
          notes?: string | null
          package_id?: number | null
          start_date?: string
          status?: Database["public"]["Enums"]["quote_status"]
          travelers?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_stats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_requests_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_requests_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_share_links: {
        Row: {
          created_at: string
          quote_id: number
          revoked_at: string | null
          show_price: boolean
          token_hash: string
        }
        Insert: {
          created_at?: string
          quote_id: number
          revoked_at?: string | null
          show_price?: boolean
          token_hash: string
        }
        Update: {
          created_at?: string
          quote_id?: number
          revoked_at?: string | null
          show_price?: boolean
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_share_links_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quote_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_variant_files: {
        Row: {
          content_type: string
          created_at: string
          id: number
          name: string
          path: string
          position: number
          size_bytes: number | null
          variant_id: number
        }
        Insert: {
          content_type: string
          created_at?: string
          id?: number
          name: string
          path: string
          position?: number
          size_bytes?: number | null
          variant_id: number
        }
        Update: {
          content_type?: string
          created_at?: string
          id?: number
          name?: string
          path?: string
          position?: number
          size_bytes?: number | null
          variant_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_variant_files_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "quote_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_variants: {
        Row: {
          accepted_at: string | null
          commission_rate: number | null
          created_at: string
          end_date: string | null
          id: number
          position: number
          proposal_id: number
          start_date: string | null
          summary: string | null
          title: string | null
          total_price: number | null
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          accepted_at?: string | null
          commission_rate?: number | null
          created_at?: string
          end_date?: string | null
          id?: number
          position?: number
          proposal_id: number
          start_date?: string | null
          summary?: string | null
          title?: string | null
          total_price?: number | null
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          accepted_at?: string | null
          commission_rate?: number | null
          created_at?: string
          end_date?: string | null
          id?: number
          position?: number
          proposal_id?: number
          start_date?: string | null
          summary?: string | null
          title?: string | null
          total_price?: number | null
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_variants_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "quote_proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      resources: {
        Row: {
          course_id: string
          created_at: string
          description: string | null
          external_url: string | null
          file_key: string | null
          file_mime: string | null
          file_name: string | null
          file_size: number | null
          id: string
          lesson_id: string | null
          sort_order: number
          title: string
        }
        Insert: {
          course_id: string
          created_at?: string
          description?: string | null
          external_url?: string | null
          file_key?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          lesson_id?: string | null
          sort_order?: number
          title: string
        }
        Update: {
          course_id?: string
          created_at?: string
          description?: string | null
          external_url?: string | null
          file_key?: string | null
          file_mime?: string | null
          file_name?: string | null
          file_size?: number | null
          id?: string
          lesson_id?: string | null
          sort_order?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "resources_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resources_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          agent_id: string
          category: Database["public"]["Enums"]["ticket_category"]
          created_at: string
          id: number
          message: string
          priority: Database["public"]["Enums"]["ticket_priority"]
          status: Database["public"]["Enums"]["ticket_status"]
          subject: string
          updated_at: string
        }
        Insert: {
          agent_id?: string
          category?: Database["public"]["Enums"]["ticket_category"]
          created_at?: string
          id?: number
          message: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["ticket_status"]
          subject: string
          updated_at?: string
        }
        Update: {
          agent_id?: string
          category?: Database["public"]["Enums"]["ticket_category"]
          created_at?: string
          id?: number
          message?: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["ticket_status"]
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      agent_summary: {
        Row: {
          avg_progress: number | null
          certificates: number | null
          company: string | null
          completed_courses: number | null
          country: string | null
          created_at: string | null
          email: string | null
          enrollments: number | null
          full_name: string | null
          id: string | null
          last_activity_at: string | null
          last_seen_at: string | null
          learning_seconds: number | null
          onboarded_at: string | null
          role: Database["public"]["Enums"]["app_role"] | null
          unconfirmed_signup: boolean | null
          has_client_now: boolean | null
          sold_before: boolean | null
          signup_owed: boolean | null
          profile_owed: boolean | null
        }
        Insert: {
          avg_progress?: never
          certificates?: never
          company?: string | null
          completed_courses?: never
          country?: string | null
          created_at?: string | null
          email?: string | null
          enrollments?: never
          full_name?: string | null
          id?: string | null
          last_activity_at?: never
          last_seen_at?: string | null
          learning_seconds?: never
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
        }
        Update: {
          avg_progress?: never
          certificates?: never
          company?: string | null
          completed_courses?: never
          country?: string | null
          created_at?: string | null
          email?: string | null
          enrollments?: never
          full_name?: string | null
          id?: string | null
          last_activity_at?: never
          last_seen_at?: string | null
          learning_seconds?: never
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
        }
        Relationships: []
      }
      booking_details: {
        Row: {
          agent_company: string | null
          agent_email: string | null
          agent_id: string | null
          agent_name: string | null
          booked_at: string | null
          commission_rate: number | null
          created_at: string | null
          customer_email: string | null
          customer_id: number | null
          customer_name: string | null
          destination: string | null
          end_date: string | null
          id: number | null
          notes: string | null
          package_id: number | null
          package_name: string | null
          quote_id: number | null
          start_date: string | null
          status: Database["public"]["Enums"]["booking_status"] | null
          total_amount: number | null
          travelers: number | null
          updated_at: string | null
          variant_id: number | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_stats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quote_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "quote_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_stats: {
        Row: {
          address: string | null
          agent_id: string | null
          country: string | null
          created_at: string | null
          email: string | null
          first_name: string | null
          id: number | null
          last_name: string | null
          notes: string | null
          phone: string | null
          stage: Database["public"]["Enums"]["customer_stage"] | null
          total_bookings: number | null
          total_spent: number | null
          updated_at: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_broadcast_list: {
        Row: {
          audience: string | null
          body: string | null
          created_at: string | null
          created_by: string | null
          email_count: number | null
          group_ids: string[] | null
          href: string | null
          id: string | null
          read_count: number | null
          recipient_count: number | null
          send_email: boolean | null
          sender_name: string | null
          title: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_quote_list: {
        Row: {
          adults: number | null
          owner_id: string | null
          owner_name: string | null
          quote_valid_until: string | null
          payment_due_on: string | null
          held_count: number | null
          held_status: Database["public"]["Enums"]["hub_quote_status"] | null
          held_until: string | null
          scheduled_for: string | null
          quoting_by: string | null
          quoting_note: string | null
          quoting_since: string | null
          advisor_company: string | null
          advisor_email: string | null
          advisor_name: string | null
          agent_id: string | null
          agent_unread: boolean | null
          budget_per_person: number | null
          children: number | null
          client_key: string | null
          created_at: string | null
          crm_attempts: number | null
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean | null
          departure_city: string | null
          destination: string | null
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean | null
          id: number | null
          interests: string | null
          last_activity_at: string | null
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean | null
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          close_reason: string | null
          close_note: string | null
          follow_up_on: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number | null
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number | null
          stage_push_pending: boolean | null
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"] | null
          status_changed_at: string | null
          title: string | null
          updated_at: string | null
          staff_created: boolean | null
          created_by: string | null
          origin: string | null
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agent_summary"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hub_quote_requests_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      hub_inbound_clean: { Args: never; Returns: undefined }
      hub_inbound_dismiss: {
        Args: { p_email: number; p_undo?: boolean }
        Returns: undefined
      }
      hub_inbound_place: {
        Args: { p_email: number; p_quote: number }
        Returns: string
      }
      hub_inbound_start_request: {
        Args: { p_email: number; p_quote: number }
        Returns: undefined
      }
      hub_mailbox_claim: {
        Args: never
        Returns: {
          claimed_at: string | null
          id: boolean
          last_error: string | null
          last_ok_at: string | null
          started_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "hub_mailbox_state"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      hub_quote_email_thread: {
        Args: { p_quote: number; p_wait?: boolean }
        Returns: {
          mark: string
          reply_to: string
          subject: string
        }[]
      }
      hub_quote_sender: {
        Args: { p_email: string; p_quote: number }
        Returns: {
          name: string
          role: string
        }[]
      }
      admin_delete_booking: { Args: { p_id: number }; Returns: undefined }
      admin_delete_quote: { Args: { p_id: number }; Returns: undefined }
      admin_overview: { Args: { p_from: string; p_to: string }; Returns: Json }
      admin_tour_results: { Args: never; Returns: Json }
      admin_save_booking: {
        Args: { p_fields: Json; p_id: number }
        Returns: number
      }
      admin_save_quote: {
        Args: { p_fields: Json; p_id: number }
        Returns: number
      }
      apply_verification_review: {
        Args: {
          p_email?: string
          p_note?: string
          p_status: Database["public"]["Enums"]["agent_verification_status"]
          p_zoho_module?: string
          p_zoho_record_id?: string
        }
        Returns: string
      }
      assert_lesson_available: {
        Args: { p_lesson: string }
        Returns: {
          body: Json | null
          course_id: string
          created_at: string
          duration_seconds: number | null
          external_url: string | null
          file_key: string | null
          file_mime: string | null
          file_name: string | null
          file_size: number | null
          id: string
          is_required: boolean
          module_id: string
          poster_key: string | null
          required_completion_pct: number
          sort_order: number
          summary: string | null
          title: string
          type: Database["public"]["Enums"]["lesson_type"]
          updated_at: string
          video_key: string | null
        }
        SetofOptions: {
          from: "*"
          to: "lessons"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      assert_staff: { Args: never; Returns: undefined }
      can_access_course: { Args: { p_course: string }; Returns: boolean }
      can_view_people: { Args: never; Returns: boolean }
      can_view_progress: { Args: never; Returns: boolean }
      claim_crm_retries: {
        Args: { p_leads?: boolean; p_limit?: number; p_profiles?: boolean }
        Returns: { kind: string; user_id: string }[]
      }
      claim_hub_campaign_sync: { Args: { p_id: string }; Returns: number }
      claim_hub_crm_lead: {
        Args: { p_payload: Json; p_user: string }
        Returns: boolean
      }
      claim_hub_email_outbox: {
        Args: { p_daily_cap?: number; p_kind?: string; p_limit: number }
        Returns: {
          attempts: number
          broadcast_id: string | null
          claimed_at: string | null
          created_at: string
          id: number
          kind: string
          last_error: string | null
          payload: Json
          sent_at: string | null
          status: string
          subject: string
          dedupe_key: string | null
          to_email: string
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "hub_email_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_hub_quote_sync: {
        Args: { p_quote: number }
        Returns: {
          adults: number
          agent_id: string
          agent_unread: boolean
          budget_per_person: number | null
          children: number
          client_key: string
          course_id: string | null
          created_at: string
          crm_attempts: number
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
          trip_kind: string | null
          nights: number | null
          arrival_airport: string | null
          arrival_airport_other: string | null
          children_ages: number[] | null
          rooming: string | null
          activity_level: string | null
          budget_includes_flights: string | null
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_mobile: string | null
          updated_at: string
          staff_created: boolean
          created_by: string | null
          origin: string
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "hub_quote_requests"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_profile_crm_check: { Args: { p_user: string }; Returns: boolean }
      claim_profile_crm_sync: {
        Args: { p_user: string }
        Returns: {
          answers: Json
          completed_via: string | null
          created_at: string
          crm_checked_at: string | null
          crm_note_added: boolean
          crm_sync_attempts: number
          crm_sync_claimed_at: string | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          current_step: number
          logo_path: string | null
          review_note: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at: string | null
          updated_at: string
          user_id: string
          zoho_account_id: string | null
          zoho_contact_id: string | null
          zoho_module: string | null
          zoho_owner_id: string | null
          zoho_record_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "agent_verifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      complete_agent_profile: {
        Args: {
          p_answers: Json
          p_logo_path?: string
          p_user: string
          p_via: string
          p_zoho_module?: string
          p_zoho_record_id?: string
        }
        Returns: {
          answers: Json
          completed_via: string | null
          created_at: string
          crm_checked_at: string | null
          crm_note_added: boolean
          crm_sync_attempts: number
          crm_sync_claimed_at: string | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          current_step: number
          logo_path: string | null
          review_note: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at: string | null
          updated_at: string
          user_id: string
          zoho_account_id: string | null
          zoho_contact_id: string | null
          zoho_module: string | null
          zoho_owner_id: string | null
          zoho_record_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "agent_verifications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      complete_lesson: {
        Args: { p_lesson: string }
        Returns: {
          completed_at: string | null
          course_id: string
          last_position_seconds: number
          lesson_id: string
          seconds_spent: number
          started_at: string
          status: Database["public"]["Enums"]["progress_status"]
          updated_at: string
          user_id: string
          watch_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "lesson_progress"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      count_hub_broadcast_recipients: {
        Args: { p_audience: string; p_group_ids: string[] }
        Returns: number
      }
      course_funnel: { Args: { p_course: string }; Returns: Json }
      course_outline: {
        Args: { p_course: string }
        Returns: {
          completed: boolean
          missing_module_ids: string[]
          module_id: string
          unlocked: boolean
        }[]
      }
      create_hub_quote: {
        Args: { p: Json; p_client_key: string }
        Returns: {
          adults: number
          agent_id: string
          agent_unread: boolean
          budget_per_person: number | null
          children: number
          client_key: string
          course_id: string | null
          created_at: string
          crm_attempts: number
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
          trip_kind: string | null
          nights: number | null
          arrival_airport: string | null
          arrival_airport_other: string | null
          children_ages: number[] | null
          rooming: string | null
          activity_level: string | null
          budget_includes_flights: string | null
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_mobile: string | null
          updated_at: string
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_app_role: {
        Args: never
        Returns: Database["public"]["Enums"]["app_role"]
      }
      enroll: {
        Args: { p_course: string }
        Returns: {
          completed_at: string | null
          course_id: string
          enrolled_at: string
          id: string
          last_activity_at: string | null
          last_lesson_id: string | null
          progress_pct: number
          started_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "enrollments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ensure_enrollment: {
        Args: { p_course: string; p_user: string }
        Returns: undefined
      }
      fam_trip_access: {
        Args: { p_trip: string }
        Returns: {
          can_apply: boolean
          group_names: string[]
          group_only: boolean
        }[]
      }
      hub_offer_is_current: {
        Args: { p_from: string | null; p_until: string | null; p_today?: string }
        Returns: boolean
      }
      hub_reorder: { Args: { p_ids: string[]; p_table: string }; Returns: undefined }
      hub_files_in_use: { Args: { p_keys: string[] }; Returns: string[] }
      hub_set_fam_trip_audience: {
        Args: { p_audience: string; p_groups: string[]; p_trip: string }
        Returns: undefined
      }
      hub_fam_interest_list: {
        Args: { p_trip: string }
        Returns: { user_id: string; full_name: string; email: string; company: string | null; days: number; last_opened_at: string }[]
      }
      hub_fam_interest_opened: { Args: { p_trip: string }; Returns: undefined }
      hub_home_banner_click_counts: {
        Args: never
        Returns: {
          clicks: number
          image_key: string
          slot: string
        }[]
      }
      hub_today: { Args: never; Returns: string }
      fill_profile_from_answers: {
        Args: { p_answers: Json; p_user: string }
        Returns: undefined
      }
      gen_certificate_code: { Args: never; Returns: string }
      gen_join_code: { Args: never; Returns: string }
      get_quiz: { Args: { p_lesson: string }; Returns: Json }
      get_shared_trip: { Args: { p_token: string }; Returns: Json }
      has_any_permission: {
        Args: { p_actions: string[]; p_module: string }
        Returns: boolean
      }
      has_permission: {
        Args: { p_action: string; p_module: string }
        Returns: boolean
      }
      hub_broadcast_read_count: {
        Args: { p_broadcast: string }
        Returns: number
      }
      hub_notify: {
        Args: {
          p_body: string
          p_broadcast?: string
          p_email?: boolean
          p_href: string
          p_kind: string
          p_payload?: Json
          p_subject?: string
          p_title: string
          p_user: string
        }
        Returns: number
      }
      hub_quote_advisor_action: {
        Args: { p_action: string; p_message?: string; p_quote: number }
        Returns: {
          adults: number
          agent_id: string
          agent_unread: boolean
          budget_per_person: number | null
          children: number
          client_key: string
          course_id: string | null
          created_at: string
          crm_attempts: number
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
          trip_kind: string | null
          nights: number | null
          arrival_airport: string | null
          arrival_airport_other: string | null
          children_ages: number[] | null
          rooming: string | null
          activity_level: string | null
          budget_includes_flights: string | null
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_mobile: string | null
          updated_at: string
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hub_quote_apply_crm_stage: {
        Args: {
          p_quote: number
          p_status: Database["public"]["Enums"]["hub_quote_status"]
        }
        Returns: boolean
      }
      hub_quote_event: {
        Args: { p_body: string; p_from_staff: boolean; p_quote: number }
        Returns: undefined
      }
      hub_quote_label: {
        Args: { p_status: Database["public"]["Enums"]["hub_quote_status"] }
        Returns: string
      }
      hub_quote_mark_read: { Args: { p_quote: number }; Returns: undefined }
      hub_quote_notify_agent: {
        Args: {
          p_body: string
          p_title: string
          q: Database["public"]["Tables"]["hub_quote_requests"]["Row"]
        }
        Returns: undefined
      }
      hub_quote_notify_staff: {
        Args: {
          p_body: string
          p_title: string
          q: Database["public"]["Tables"]["hub_quote_requests"]["Row"]
        }
        Returns: undefined
      }
      hub_quote_post_message: {
        Args: { p_body: string; p_quote: number }
        Returns: {
          body: string
          created_at: string
          crm_note_added: boolean
          from_staff: boolean
          id: number
          inbound_id: number | null
          sender_name: string | null
          via_email: boolean
          kind: string
          quote_id: number
          sender_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hub_quote_ref: {
        Args: { q: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
        Returns: string
      }
      hub_profile_email_add: { Args: { p_email: string; p_user: string }; Returns: Database["public"]["Tables"]["hub_profile_emails"]["Row"] }
      hub_profile_email_remove: { Args: { p_id: number }; Returns: undefined }
      hub_find_account_by_email: { Args: { p_email: string }; Returns: { matched: string; user_id: string }[] }
      hub_staff_verify_agent: { Args: { p_user: string }; Returns: Database["public"]["Tables"]["agent_verifications"]["Row"] }
      hub_quote_create_for_advisor: { Args: { p: Json; p_agent: string; p_client_key: string; p_proposal?: Json }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_issue_access: { Args: { p_days?: number; p_hash: string; p_outbox?: number; p_quote: number }; Returns: string | null }
      hub_quote_use_access: {
        Args: { p_hash: string; p_touch?: boolean }
        Returns: { expires_at: string; quote_id: number; state: string; token_id: number; user_id: string }[]
      }
      hub_quote_access_code_new: { Args: { p_hash: string; p_token: number }; Returns: undefined }
      hub_quote_access_code_check: { Args: { p_hash: string; p_token: number }; Returns: string }
      hub_quote_resend_access: { Args: { p_quote: number }; Returns: number | null }
      hub_quote_revoke_access: { Args: { p_quote: number }; Returns: number }
      hub_quote_colleague_add: { Args: { p_email: string; p_name?: string; p_quote: number }; Returns: number }
      hub_quote_colleague_remove: { Args: { p_id: number }; Returns: boolean }
      hub_quote_colleague_stop: { Args: { p_token: string }; Returns: boolean }
      hub_quote_issue_colleague_access: { Args: { p_colleague: number; p_days?: number; p_hash: string; p_outbox?: number }; Returns: string | null }
      hub_quote_colleague_fresh_access: { Args: { p_colleague: number; p_email: string }; Returns: number | null }
      hub_quote_fresh_access: { Args: { p_quote?: number; p_user: string }; Returns: number | null }
      hub_crm_retry: { Args: { p_kind: string; p_user: string }; Returns: undefined }
      hub_quote_retry_crm: { Args: { p_quote: number }; Returns: undefined }
      hub_quote_set_trip_mobile: {
        Args: { p_mobile: string; p_quote: number }
        Returns: {
          accepted_option_id: number | null
          accepted_proposal_id: number | null
          activity_level: string | null
          adults: number
          agent_id: string
          agent_unread: boolean
          arrival_airport: string | null
          arrival_airport_other: string | null
          budget_includes_flights: string | null
          budget_per_person: number | null
          children: number
          children_ages: number[] | null
          client_key: string
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status:
            | Database["public"]["Enums"]["hub_quote_status"]
            | null
          course_id: string | null
          created_at: string
          created_by: string | null
          crm_attempts: number
          crm_claimed_at: string | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          first_answered_at: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          nights: number | null
          notes: string | null
          origin: string
          purpose: string | null
          rooming: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_created: boolean
          staff_unread: boolean
          stage_push_attempts: number
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_kind: string | null
          trip_mobile: string | null
          updated_at: string
          waiting_since: string | null
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hub_quote_set_valid_until: {
        Args: { p_quote: number; p_valid_until: string }
        Returns: Database["public"]["Tables"]["hub_quote_proposals"]["Row"]
      }
      hub_quote_send_options: { Args: { p_note?: string; p_options: Json; p_quote: number; p_shared?: Json; p_valid_until?: string }; Returns: Database["public"]["Tables"]["hub_quote_proposals"]["Row"] }
      hub_quote_accept: { Args: { p_message?: string; p_option?: number; p_proposal: number; p_quote: number }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_set_after: { Args: { p: Json; p_quote: number }; Returns: Database["public"]["Tables"]["hub_quote_after"]["Row"] }
      hub_quote_staff_close: { Args: { p_follow_up?: string; p_kind: string; p_note?: string; p_quote: number; p_reason?: string; p_tell?: boolean }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_advisor_close: { Args: { p_note?: string; p_quote: number; p_reason: string }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_reopen: { Args: { p_message?: string; p_quote: number }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_desk_lines: {
        Args: { p_days?: number }
        Returns: { advisor_email: string | null; advisor_name: string | null; amount: number | null; due_on: string | null; owner_id: string | null; owner_name: string | null; quote_id: number; ref: string; section: string; since: string | null; status: Database["public"]["Enums"]["hub_quote_status"]; title: string }[]
      }
      hub_quote_team: { Args: never; Returns: { can_own: boolean; first_name: string; full_name: string; id: string }[] }
      hub_quote_set_working: { Args: { p_note?: string; p_on: boolean; p_quote: number }; Returns: undefined }
      hub_quote_set_owner: { Args: { p_owner: string | null; p_quote: number }; Returns: string | null }
      hub_quote_staff_note_add: { Args: { p_body: string; p_quote: number }; Returns: Database["public"]["Tables"]["hub_quote_staff_notes"]["Row"] }
      hub_quote_staff_note_delete: { Args: { p_id: number }; Returns: undefined }
      hub_quote_desk_save_hold: { Args: { p_minutes: number }; Returns: number }
      hub_quote_hold: { Args: { p_args?: Json; p_kind: string; p_quote: number; p_send_at?: string }; Returns: Database["public"]["Tables"]["hub_quote_held"]["Row"] }
      hub_quote_hold_minutes: { Args: Record<PropertyKey, never>; Returns: number }
      hub_quote_undo: { Args: { p_held: number }; Returns: Database["public"]["Tables"]["hub_quote_held"]["Row"] }
      hub_quote_send_now: { Args: { p_held?: number; p_quote: number }; Returns: number }
      hub_quote_preview: { Args: { p_quote: number; p_scheduled?: boolean }; Returns: Json }
      hub_quote_release_due: { Args: { p_limit?: number }; Returns: number[] }
      hub_quote_create_held: { Args: { p: Json; p_agent: string; p_args?: Json; p_client_key: string; p_kind?: string; p_send_at?: string }; Returns: Database["public"]["Tables"]["hub_quote_requests"]["Row"] }
      hub_quote_desk_save_settings: { Args: { p_enabled: boolean; p_hour: number }; Returns: Database["public"]["Tables"]["hub_quote_desk_settings"]["Row"] }
      hub_quote_sync_queue: { Args: { p_limit?: number }; Returns: number[] }
      hub_quote_mark_crm_missing: { Args: { p_quotes: number[] }; Returns: number }
      hub_email_day_stats: {
        Args: never
        Returns: { announcements_waiting: number; sent_today: number }[]
      }
      hub_email_failed_stats: {
        Args: never
        Returns: { can_retry: number; failed: number }[]
      }
      hub_email_retry_failed: { Args: never; Returns: number }
      hub_emails_sent_today: { Args: never; Returns: number }
      hub_today_anywhere: { Args: never; Returns: string }
      hub_quote_send_proposal: {
        Args: {
          p_external_id?: string
          p_file_name?: string
          p_file_path?: string
          p_file_size?: number
          p_note?: string
          p_provider?: string
          p_quote: number
          p_total_price?: number
          p_url?: string
          p_valid_until?: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          external_id: string | null
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: number
          note: string | null
          provider: string
          quote_id: number
          total_price: number | null
          url: string | null
          valid_until: string | null
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_proposals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hub_quote_staff_set_status: {
        Args: {
          p_quote: number
          p_status: Database["public"]["Enums"]["hub_quote_status"]
        }
        Returns: {
          adults: number
          agent_id: string
          agent_unread: boolean
          budget_per_person: number | null
          children: number
          client_key: string
          course_id: string | null
          created_at: string
          crm_attempts: number
          crm_claimed_at: string | null
          crm_notice: string | null
          crm_request_note_added: boolean
          crm_sync_error: string | null
          crm_synced_at: string | null
          crm_tagged: boolean
          departure_city: string | null
          destination: string
          email_mark: string
          email_reply_to: string | null
          email_subject: string | null
          end_date: string | null
          flexible_dates: boolean
          id: number
          interests: string | null
          last_activity_at: string
          notes: string | null
          purpose: string | null
          rooms: number | null
          source_kind: string | null
          source_slug: string | null
          source_title: string | null
          staff_unread: boolean
          accepted_proposal_id: number | null
          accepted_option_id: number | null
          close_kind: string | null
          closed_at: string | null
          closed_by: string | null
          closed_from_status: Database["public"]["Enums"]["hub_quote_status"] | null
          crm_deal_create_started_at: string | null
          crm_last_attempt_at: string | null
          first_answered_at: string | null
          stage_push_attempts: number
          waiting_since: string | null
          zoho_gone_at: string | null
          zoho_missing_checks: number
          trip_kind: string | null
          nights: number | null
          arrival_airport: string | null
          arrival_airport_other: string | null
          children_ages: number[] | null
          rooming: string | null
          activity_level: string | null
          budget_includes_flights: string | null
          stage_push_pending: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["hub_quote_status"]
          status_changed_at: string
          title: string
          trip_mobile: string | null
          updated_at: string
          zoho_checked_at: string | null
          zoho_deal_id: string | null
          zoho_deal_name: string | null
          zoho_deal_number: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hub_quote_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hub_rate_allow: {
        Args: {
          p_bucket: string
          p_key: string
          p_max: number
          p_window_seconds: number
        }
        Returns: boolean
      }
      hub_unconfirmed_signups: { Args: never; Returns: string[] }
      hub_unsubscribe_token: { Args: { p_user: string }; Returns: string }
      is_admin: { Args: never; Returns: boolean }
      is_staff: { Args: never; Returns: boolean }
      is_verified_agent: { Args: never; Returns: boolean }
      join_group: {
        Args: { p_code: string }
        Returns: {
          already_member: boolean
          group_id: string
          group_name: string
        }[]
      }
      lesson_available: { Args: { p_lesson: string }; Returns: boolean }
      log_event: {
        Args: {
          p_course?: string
          p_event: string
          p_lesson?: string
          p_payload?: Json
        }
        Returns: undefined
      }
      mark_hub_notifications_read: {
        Args: { p_ids?: number[] }
        Returns: number
      }
      module_completed: {
        Args: { p_module: string; p_user: string }
        Returns: boolean
      }
      module_unlocked: {
        Args: { p_module: string; p_user: string }
        Returns: boolean
      }
      my_groups: {
        Args: never
        Returns: {
          description: string
          id: string
          joined_at: string
          name: string
        }[]
      }
      peek_group: {
        Args: { p_code: string }
        Returns: {
          description: string
          name: string
        }[]
      }
      portal_agent_standing: { Args: never; Returns: Json }
      portal_booking_funnel: {
        Args: never
        Returns: {
          stage: Database["public"]["Enums"]["customer_stage"]
          value: number
        }[]
      }
      portal_commission_analytics: { Args: never; Returns: Json }
      portal_dashboard: { Args: never; Returns: Json }
      portal_payments_dashboard: { Args: never; Returns: Json }
      portal_pct_change: {
        Args: { p_current: number; p_previous: number }
        Returns: number
      }
      portal_revenue_series: {
        Args: { p_range: string }
        Returns: {
          bookings: number
          bucket_end: string
          bucket_start: string
          revenue: number
        }[]
      }
      portal_seed_demo: { Args: { p_agent: string }; Returns: undefined }
      quote_accept: { Args: { p_variant_id: number }; Returns: number }
      quote_cancel: { Args: { p_quote_id: number }; Returns: undefined }
      quote_label: {
        Args: { p_destination: string; p_id: number }
        Returns: string
      }
      quote_notify_agent: {
        Args: {
          p_agent: string
          p_body: string
          p_quote_id: number
          p_title: string
        }
        Returns: undefined
      }
      quote_notify_staff: {
        Args: { p_body: string; p_quote_id: number; p_title: string }
        Returns: undefined
      }
      quote_request_changes: {
        Args: { p_message: string; p_quote_id: number }
        Returns: undefined
      }
      quote_save_draft: {
        Args: { p_proposal_id: number; p_variants: Json }
        Returns: undefined
      }
      quote_send_proposal: {
        Args: { p_proposal_id: number }
        Returns: undefined
      }
      quote_share_create: {
        Args: { p_quote_id: number; p_show_price: boolean }
        Returns: string
      }
      quote_share_update: {
        Args: { p_quote_id: number; p_revoke: boolean; p_show_price: boolean }
        Returns: undefined
      }
      quote_start_draft: { Args: { p_quote_id: number }; Returns: number }
      recompute_enrollment: {
        Args: { p_course: string; p_user: string }
        Returns: undefined
      }
      record_home_banner_click: {
        Args: { p_image_key: string; p_slot: string }
        Returns: boolean
      }
      record_progress: {
        Args: {
          p_lesson: string
          p_position_seconds?: number
          p_seconds_delta?: number
          p_watch_pct?: number
        }
        Returns: {
          just_completed: boolean
          status: Database["public"]["Enums"]["progress_status"]
          watch_pct: number
        }[]
      }
      save_verification_draft: {
        Args: { p_answers: Json; p_logo_path?: string; p_step: number }
        Returns: {
          answers: Json
          completed_via: string | null
          created_at: string
          crm_checked_at: string | null
          crm_note_added: boolean
          crm_sync_attempts: number
          crm_sync_claimed_at: string | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          current_step: number
          logo_path: string | null
          review_note: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at: string | null
          updated_at: string
          user_id: string
          zoho_account_id: string | null
          zoho_contact_id: string | null
          zoho_module: string | null
          zoho_owner_id: string | null
          zoho_record_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "agent_verifications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      send_hub_broadcast: {
        Args: {
          p_audience: string
          p_body: string
          p_group_ids: string[]
          p_href: string
          p_send_email: boolean
          p_title: string
        }
        Returns: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          email_count: number
          group_ids: string[]
          href: string | null
          id: string
          recipient_count: number
          send_email: boolean
          title: string
        }
        SetofOptions: {
          from: "*"
          to: "hub_broadcasts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_hub_announcement_emails: { Args: { p_on: boolean }; Returns: boolean }
      start_lesson: {
        Args: { p_lesson: string }
        Returns: {
          completed_at: string | null
          course_id: string
          last_position_seconds: number
          lesson_id: string
          seconds_spent: number
          started_at: string
          status: Database["public"]["Enums"]["progress_status"]
          updated_at: string
          user_id: string
          watch_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "lesson_progress"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submit_quiz: {
        Args: { p_answers: Json; p_lesson: string }
        Returns: Json
      }
      submit_verification: {
        Args: never
        Returns: {
          answers: Json
          completed_via: string | null
          created_at: string
          crm_checked_at: string | null
          crm_note_added: boolean
          crm_sync_attempts: number
          crm_sync_claimed_at: string | null
          crm_sync_error: string | null
          crm_synced_at: string | null
          current_step: number
          logo_path: string | null
          review_note: string | null
          reviewed_at: string | null
          status: Database["public"]["Enums"]["agent_verification_status"]
          submitted_at: string | null
          updated_at: string
          user_id: string
          zoho_account_id: string | null
          zoho_contact_id: string | null
          zoho_module: string | null
          zoho_owner_id: string | null
          zoho_record_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "agent_verifications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      verify_certificate: {
        Args: { p_code: string }
        Returns: {
          code: string
          course_slug: string
          course_title: string
          issued_at: string
          recipient_name: string
        }[]
      }
    }
    Enums: {
      agent_tier: "Bronze" | "Silver" | "Gold" | "Platinum"
      agent_verification_status:
        | "draft"
        | "submitted"
        | "changes_requested"
        | "approved"
        | "rejected"
      app_role: "agent" | "content_manager" | "admin"
      booking_status:
        | "pending"
        | "confirmed"
        | "active"
        | "traveling"
        | "completed"
        | "cancelled"
      commission_status: "pending" | "earned" | "paid"
      course_level: "foundation" | "advanced" | "specialist"
      course_status: "draft" | "published" | "archived"
      course_visibility: "public" | "groups"
      crm_entity: "customer" | "booking"
      crm_sync_status: "synced" | "failed" | "pending"
      customer_stage: "lead" | "inquiry" | "quoted" | "booked" | "traveled"
      destination_setting:
        | "beach"
        | "islands"
        | "mountains"
        | "city"
        | "rainforest"
        | "countryside"
        | "safari"
      hub_quote_status:
        | "request"
        | "quoted"
        | "renegotiating"
        | "accepted"
        | "deposit_paid"
        | "booked"
        | "completed"
        | "lost"
        | "cancelled"
      lesson_type: "video" | "pdf" | "document" | "link" | "reading" | "quiz"
      payment_status:
        | "succeeded"
        | "processing"
        | "requires_payment_method"
        | "requires_confirmation"
        | "requires_action"
        | "canceled"
      progress_status: "not_started" | "in_progress" | "completed"
      proposal_status: "draft" | "published" | "superseded"
      question_type: "single" | "multiple" | "true_false"
      quote_status:
        | "requested"
        | "proposal_sent"
        | "changes_requested"
        | "accepted"
        | "cancelled"
      ticket_category:
        | "booking"
        | "payment"
        | "package"
        | "technical"
        | "account"
        | "other"
      ticket_priority: "low" | "medium" | "high" | "urgent"
      ticket_status: "open" | "in_progress" | "resolved" | "closed"
      trip_type:
        | "relaxation"
        | "honeymoon"
        | "family"
        | "adventure"
        | "cultural"
        | "wildlife"
        | "luxury"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      agent_tier: ["Bronze", "Silver", "Gold", "Platinum"],
      agent_verification_status: [
        "draft",
        "submitted",
        "changes_requested",
        "approved",
        "rejected",
      ],
      app_role: ["agent", "content_manager", "admin"],
      booking_status: [
        "pending",
        "confirmed",
        "active",
        "traveling",
        "completed",
        "cancelled",
      ],
      commission_status: ["pending", "earned", "paid"],
      course_level: ["foundation", "advanced", "specialist"],
      course_status: ["draft", "published", "archived"],
      course_visibility: ["public", "groups"],
      crm_entity: ["customer", "booking"],
      crm_sync_status: ["synced", "failed", "pending"],
      customer_stage: ["lead", "inquiry", "quoted", "booked", "traveled"],
      destination_setting: [
        "beach",
        "islands",
        "mountains",
        "city",
        "rainforest",
        "countryside",
        "safari",
      ],
      hub_quote_status: [
        "request",
        "quoted",
        "renegotiating",
        "accepted",
        "deposit_paid",
        "booked",
        "completed",
        "lost",
        "cancelled",
      ],
      lesson_type: ["video", "pdf", "document", "link", "reading", "quiz"],
      payment_status: [
        "succeeded",
        "processing",
        "requires_payment_method",
        "requires_confirmation",
        "requires_action",
        "canceled",
      ],
      progress_status: ["not_started", "in_progress", "completed"],
      proposal_status: ["draft", "published", "superseded"],
      question_type: ["single", "multiple", "true_false"],
      quote_status: [
        "requested",
        "proposal_sent",
        "changes_requested",
        "accepted",
        "cancelled",
      ],
      ticket_category: [
        "booking",
        "payment",
        "package",
        "technical",
        "account",
        "other",
      ],
      ticket_priority: ["low", "medium", "high", "urgent"],
      ticket_status: ["open", "in_progress", "resolved", "closed"],
      trip_type: [
        "relaxation",
        "honeymoon",
        "family",
        "adventure",
        "cultural",
        "wildlife",
        "luxury",
      ],
    },
  },
} as const

