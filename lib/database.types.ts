export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      analysis_runs: {
        Row: {
          error: string | null
          files_duplicate: number
          files_failed: number
          files_found: number
          files_processed: number
          finished_at: string | null
          green_count: number
          id: string
          orders_new: number
          red_count: number
          started_at: string
          status: string
          trigger: string
          yellow_count: number
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          files_duplicate?: number
          files_failed?: number
          files_found?: number
          files_processed?: number
          finished_at?: string | null
          green_count?: number
          id?: string
          orders_new?: number
          red_count?: number
          started_at?: string
          status?: string
          trigger: string
          yellow_count?: number
        }
        Update: {
          error?: string | null
          files_duplicate?: number
          files_failed?: number
          files_found?: number
          files_processed?: number
          finished_at?: string | null
          green_count?: number
          id?: string
          orders_new?: number
          red_count?: number
          started_at?: string
          status?: string
          trigger?: string
          yellow_count?: number
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          drive_last_error: string | null
          drive_last_sync_at: string | null
          drive_root_folder: string
          gmail_label: string
          gmail_last_check_at: string | null
          gmail_last_error: string | null
          gmail_last_error_at: string | null
          gmail_last_pdf_at: string | null
          gmail_last_success_at: string | null
          id: number
          last_analysis_at: string | null
          report_recipients: string
          risk_rules: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          drive_last_error?: string | null
          drive_last_sync_at?: string | null
          drive_root_folder?: string
          gmail_label?: string
          gmail_last_check_at?: string | null
          gmail_last_error?: string | null
          gmail_last_error_at?: string | null
          gmail_last_pdf_at?: string | null
          gmail_last_success_at?: string | null
          id?: number
          last_analysis_at?: string | null
          report_recipients?: string
          risk_rules?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          drive_last_error?: string | null
          drive_last_sync_at?: string | null
          drive_root_folder?: string
          gmail_label?: string
          gmail_last_check_at?: string | null
          gmail_last_error?: string | null
          gmail_last_error_at?: string | null
          gmail_last_pdf_at?: string | null
          gmail_last_success_at?: string | null
          id?: number
          last_analysis_at?: string | null
          report_recipients?: string
          risk_rules?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string
          details: NonNullable<Json>
          entity: string | null
          entity_id: string | null
          id: string
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: NonNullable<Json>
          entity?: string | null
          entity_id?: string | null
          id?: string
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: NonNullable<Json>
          entity?: string | null
          entity_id?: string | null
          id?: string
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      category_margins: {
        Row: {
          category: string
          mapping_margin_percent: number
          margin_percent: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          mapping_margin_percent?: number
          margin_percent?: number
          updated_at?: string
        }
        Update: {
          category?: string
          mapping_margin_percent?: number
          margin_percent?: number
          updated_at?: string
        }
        Relationships: []
      }
      clusters: {
        Row: {
          cluster_key: string
          id: string
          max_score: number
          order_count: number
          risk_level: string
          summary: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cluster_key: string
          id?: string
          max_score?: number
          order_count?: number
          risk_level?: string
          summary?: string | null
          updated_at?: string
        }
        Update: {
          cluster_key?: string
          id?: string
          max_score?: number
          order_count?: number
          risk_level?: string
          summary?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      cron_config: {
        Row: {
          name: string
          token: string
        }
        ComputedFields: never
        Insert: {
          name: string
          token?: string
        }
        Update: {
          name?: string
          token?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          bill_number: string
          category: string
          created_at: string
          created_by: string
          expense_date: string
          firm: string
          id: string
          paid_to: string
          payment_mode: string
          remark: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bill_number?: string
          category: string
          created_at?: string
          created_by?: string
          expense_date?: string
          firm: string
          id?: string
          paid_to?: string
          payment_mode: string
          remark?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          bill_number?: string
          category?: string
          created_at?: string
          created_by?: string
          expense_date?: string
          firm?: string
          id?: string
          paid_to?: string
          payment_mode?: string
          remark?: string
          updated_at?: string
        }
        Relationships: []
      }
      extraction_issues: {
        Row: {
          created_at: string
          id: string
          page_number: number | null
          raw_pdf_text: string | null
          reason: string
          resolved: boolean
          source_file_id: string | null
          source_pdf: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          page_number?: number | null
          raw_pdf_text?: string | null
          reason: string
          resolved?: boolean
          source_file_id?: string | null
          source_pdf?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          page_number?: number | null
          raw_pdf_text?: string | null
          reason?: string
          resolved?: boolean
          source_file_id?: string | null
          source_pdf?: string | null
        }
        Relationships: []
      }
      flipkart_accounts: {
        Row: {
          app_id: string
          app_secret: string
          created_at: string
          firm_name: string
          id: string
          last_sync_count: number | null
          last_sync_error: string | null
          last_sync_status: string
          last_synced_at: string | null
          seller_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          app_secret: string
          created_at?: string
          firm_name: string
          id?: string
          last_sync_count?: number | null
          last_sync_error?: string | null
          last_sync_status?: string
          last_synced_at?: string | null
          seller_id?: string | null
          updated_at?: string
        }
        Update: {
          app_id?: string
          app_secret?: string
          created_at?: string
          firm_name?: string
          id?: string
          last_sync_count?: number | null
          last_sync_error?: string | null
          last_sync_status?: string
          last_synced_at?: string | null
          seller_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      flipkart_catalog_items: {
        Row: {
          account_id: string
          fsn: string | null
          id: string
          listing_id: string
          listing_status: string | null
          mrp: number | null
          product_name: string | null
          selling_price: number | null
          sku: string
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          fsn?: string | null
          id?: string
          listing_id: string
          listing_status?: string | null
          mrp?: number | null
          product_name?: string | null
          selling_price?: number | null
          sku: string
          synced_at?: string
        }
        Update: {
          account_id?: string
          fsn?: string | null
          id?: string
          listing_id?: string
          listing_status?: string | null
          mrp?: number | null
          product_name?: string | null
          selling_price?: number | null
          sku?: string
          synced_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "flipkart_catalog_items_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "flipkart_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      google_oauth: {
        Row: {
          connected_at: string
          connected_email: string | null
          id: number
          refresh_token: string
        }
        ComputedFields: never
        Insert: {
          connected_at?: string
          connected_email?: string | null
          id?: number
          refresh_token: string
        }
        Update: {
          connected_at?: string
          connected_email?: string | null
          id?: number
          refresh_token?: string
        }
        Relationships: []
      }
      inventory_items: {
        Row: {
          bag_size: number | null
          created_at: string
          id: string
          low_stock: number
          name: string
          tracking_from: string
          unit: string
        }
        ComputedFields: never
        Insert: {
          bag_size?: number | null
          created_at?: string
          id?: string
          low_stock?: number
          name: string
          tracking_from?: string
          unit?: string
        }
        Update: {
          bag_size?: number | null
          created_at?: string
          id?: string
          low_stock?: number
          name?: string
          tracking_from?: string
          unit?: string
        }
        Relationships: []
      }
      inventory_movements: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          item_id: string
          kind: string
          movement_date: string
          note: string | null
          qty: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id: string
          kind: string
          movement_date?: string
          note?: string | null
          qty: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id?: string
          kind?: string
          movement_date?: string
          note?: string | null
          qty?: number
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_sku_links: {
        Row: {
          item_id: string
          qty_per_unit: number
          sku: string
        }
        ComputedFields: never
        Insert: {
          item_id: string
          qty_per_unit: number
          sku: string
        }
        Update: {
          item_id?: string
          qty_per_unit?: number
          sku?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_sku_links_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_sku_links_sku_fkey"
            columns: ["sku"]
            isOneToOne: false
            referencedRelation: "master_skus"
            referencedColumns: ["code"]
          },
        ]
      }
      job_locks: {
        Row: {
          locked_until: string
          name: string
        }
        ComputedFields: never
        Insert: {
          locked_until: string
          name: string
        }
        Update: {
          locked_until?: string
          name?: string
        }
        Relationships: []
      }
      listing_image_syncs: {
        Row: {
          api_requests: number
          cancel_requested: boolean
          duration_ms: number | null
          error: string | null
          failed_count: number
          finished_at: string | null
          id: string
          missing_count: number
          new_count: number
          sku: string
          started_at: string
          started_by_email: string | null
          status: string
          unchanged_count: number
          updated_count: number
        }
        ComputedFields: never
        Insert: {
          api_requests?: number
          cancel_requested?: boolean
          duration_ms?: number | null
          error?: string | null
          failed_count?: number
          finished_at?: string | null
          id?: string
          missing_count?: number
          new_count?: number
          sku: string
          started_at?: string
          started_by_email?: string | null
          status?: string
          unchanged_count?: number
          updated_count?: number
        }
        Update: {
          api_requests?: number
          cancel_requested?: boolean
          duration_ms?: number | null
          error?: string | null
          failed_count?: number
          finished_at?: string | null
          id?: string
          missing_count?: number
          new_count?: number
          sku?: string
          started_at?: string
          started_by_email?: string | null
          status?: string
          unchanged_count?: number
          updated_count?: number
        }
        Relationships: []
      }
      listing_images: {
        Row: {
          catalog: string
          drive_file_id: string
          firm: string
          first_synced_at: string
          folder_id: string
          last_seen_at: string
          mime_type: string
          modified_time: string | null
          name: string
          sku: string
          status: string
        }
        ComputedFields: never
        Insert: {
          catalog: string
          drive_file_id: string
          firm: string
          first_synced_at?: string
          folder_id: string
          last_seen_at?: string
          mime_type: string
          modified_time?: string | null
          name: string
          sku: string
          status?: string
        }
        Update: {
          catalog?: string
          drive_file_id?: string
          firm?: string
          first_synced_at?: string
          folder_id?: string
          last_seen_at?: string
          mime_type?: string
          modified_time?: string | null
          name?: string
          sku?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_images_sku_fkey"
            columns: ["sku"]
            isOneToOne: false
            referencedRelation: "master_skus"
            referencedColumns: ["code"]
          },
        ]
      }
      master_skus: {
        Row: {
          category: string
          code: string
          created_at: string
          flipkart_mapping: boolean
          shop_only: boolean
        }
        ComputedFields: never
        Insert: {
          category: string
          code: string
          created_at?: string
          flipkart_mapping?: boolean
          shop_only?: boolean
        }
        Update: {
          category?: string
          code?: string
          created_at?: string
          flipkart_mapping?: boolean
          shop_only?: boolean
        }
        Relationships: []
      }
      meesho_catalog_items: {
        Row: {
          catalog_id: string | null
          catalog_name: string | null
          catalog_status: string
          category: string | null
          customer_return_percent: number | null
          data_source: string
          firm_name: string
          id: string
          imported_by: string | null
          is_manual_category: boolean
          is_manual_status: boolean
          product_id: string | null
          product_name: string | null
          purchase_price: number | null
          selling_price: number | null
          settlement_price: number | null
          sku: string
          stock_quantity_used: string | null
          style_id: string | null
          synced_at: string
          system_stock_count: number | null
          variation: string | null
          your_stock_count: number | null
        }
        ComputedFields: never
        Insert: {
          catalog_id?: string | null
          catalog_name?: string | null
          catalog_status?: string
          category?: string | null
          customer_return_percent?: number | null
          data_source?: string
          firm_name: string
          id?: string
          imported_by?: string | null
          is_manual_category?: boolean
          is_manual_status?: boolean
          product_id?: string | null
          product_name?: string | null
          purchase_price?: number | null
          selling_price?: number | null
          settlement_price?: number | null
          sku: string
          stock_quantity_used?: string | null
          style_id?: string | null
          synced_at?: string
          system_stock_count?: number | null
          variation?: string | null
          your_stock_count?: number | null
        }
        Update: {
          catalog_id?: string | null
          catalog_name?: string | null
          catalog_status?: string
          category?: string | null
          customer_return_percent?: number | null
          data_source?: string
          firm_name?: string
          id?: string
          imported_by?: string | null
          is_manual_category?: boolean
          is_manual_status?: boolean
          product_id?: string | null
          product_name?: string | null
          purchase_price?: number | null
          selling_price?: number | null
          settlement_price?: number | null
          sku?: string
          stock_quantity_used?: string | null
          style_id?: string | null
          synced_at?: string
          system_stock_count?: number | null
          variation?: string | null
          your_stock_count?: number | null
        }
        Relationships: []
      }
      order_exclusions: {
        Row: {
          awb: string | null
          created_at: string
          id: string
          marked_by: string | null
          order_id: string | null
          order_number: string | null
          reason: string
          remark: string | null
          restored_at: string | null
        }
        ComputedFields: never
        Insert: {
          awb?: string | null
          created_at?: string
          id?: string
          marked_by?: string | null
          order_id?: string | null
          order_number?: string | null
          reason: string
          remark?: string | null
          restored_at?: string | null
        }
        Update: {
          awb?: string | null
          created_at?: string
          id?: string
          marked_by?: string | null
          order_id?: string | null
          order_number?: string | null
          reason?: string
          remark?: string | null
          restored_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_exclusions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_parcel_labels: {
        Row: {
          awb: string
          customer_name: string | null
          drive_path: string | null
          firm: string | null
          id: string
          order_number: string
          page_number: number
          platform: string
          sku: string | null
          source_file_id: string
        }
        ComputedFields: never
        Insert: {
          awb: string
          customer_name?: string | null
          drive_path?: string | null
          firm?: string | null
          id?: string
          order_number: string
          page_number: number
          platform: string
          sku?: string | null
          source_file_id: string
        }
        Update: {
          awb?: string
          customer_name?: string | null
          drive_path?: string | null
          firm?: string | null
          id?: string
          order_number?: string
          page_number?: number
          platform?: string
          sku?: string | null
          source_file_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_parcel_labels_source_file_id_fkey"
            columns: ["source_file_id"]
            isOneToOne: false
            referencedRelation: "source_files"
            referencedColumns: ["id"]
          },
        ]
      }
      order_returns: {
        Row: {
          awb: string | null
          condition: string | null
          id: string
          marked_by: string
          marked_by_email: string | null
          order_id: string
          order_number: string
          reason: string
          remark: string | null
          restored_at: string | null
          return_type: string
          returned_at: string
        }
        ComputedFields: never
        Insert: {
          awb?: string | null
          condition?: string | null
          id?: string
          marked_by: string
          marked_by_email?: string | null
          order_id: string
          order_number: string
          reason: string
          remark?: string | null
          restored_at?: string | null
          return_type: string
          returned_at?: string
        }
        Update: {
          awb?: string | null
          condition?: string | null
          id?: string
          marked_by?: string
          marked_by_email?: string | null
          order_id?: string
          order_number?: string
          reason?: string
          remark?: string | null
          restored_at?: string | null
          return_type?: string
          returned_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_returns_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          address_key: string | null
          address_norm: string | null
          address_raw: string | null
          amount: number | null
          awb: string | null
          city: string | null
          cluster_id: string | null
          color: string | null
          courier: string | null
          created_at: string
          customer_name: string | null
          discount: number | null
          drive_file_id: string | null
          drive_month: string | null
          drive_path: string | null
          drive_platform: string | null
          drive_year: string | null
          extraction_confidence: number
          extraction_method: string
          extraction_status: string
          firm: string | null
          gross_amount: number | null
          hsn: string | null
          id: string
          invoice_date: string | null
          invoice_number: string | null
          marketplace: string
          missing_fields: NonNullable<Json>
          name_norm: string | null
          order_date: string | null
          order_number: string
          page_number: number | null
          payment: string
          pickup_info: string | null
          pincode: string | null
          product: string | null
          purchase_order_number: string | null
          quantity: number
          raw_pdf_text: string | null
          review_note: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          risk_level: string
          risk_reasons: NonNullable<Json>
          risk_score: number
          route_code: string | null
          seen_count: number
          seller_gstin: string | null
          shipping_codes: string | null
          size: string | null
          sku: string | null
          source_file_id: string | null
          source_pdf: string | null
          state: string | null
          tax_amount: number | null
          taxable_value: number | null
          ticket_id: string | null
          ticket_issue: string | null
          ticket_status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_key?: string | null
          address_norm?: string | null
          address_raw?: string | null
          amount?: number | null
          awb?: string | null
          city?: string | null
          cluster_id?: string | null
          color?: string | null
          courier?: string | null
          created_at?: string
          customer_name?: string | null
          discount?: number | null
          drive_file_id?: string | null
          drive_month?: string | null
          drive_path?: string | null
          drive_platform?: string | null
          drive_year?: string | null
          extraction_confidence?: number
          extraction_method?: string
          extraction_status?: string
          firm?: string | null
          gross_amount?: number | null
          hsn?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          marketplace?: string
          missing_fields?: NonNullable<Json>
          name_norm?: string | null
          order_date?: string | null
          order_number: string
          page_number?: number | null
          payment?: string
          pickup_info?: string | null
          pincode?: string | null
          product?: string | null
          purchase_order_number?: string | null
          quantity?: number
          raw_pdf_text?: string | null
          review_note?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          risk_level?: string
          risk_reasons?: NonNullable<Json>
          risk_score?: number
          route_code?: string | null
          seen_count?: number
          seller_gstin?: string | null
          shipping_codes?: string | null
          size?: string | null
          sku?: string | null
          source_file_id?: string | null
          source_pdf?: string | null
          state?: string | null
          tax_amount?: number | null
          taxable_value?: number | null
          ticket_id?: string | null
          ticket_issue?: string | null
          ticket_status?: string | null
          updated_at?: string
        }
        Update: {
          address_key?: string | null
          address_norm?: string | null
          address_raw?: string | null
          amount?: number | null
          awb?: string | null
          city?: string | null
          cluster_id?: string | null
          color?: string | null
          courier?: string | null
          created_at?: string
          customer_name?: string | null
          discount?: number | null
          drive_file_id?: string | null
          drive_month?: string | null
          drive_path?: string | null
          drive_platform?: string | null
          drive_year?: string | null
          extraction_confidence?: number
          extraction_method?: string
          extraction_status?: string
          firm?: string | null
          gross_amount?: number | null
          hsn?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          marketplace?: string
          missing_fields?: NonNullable<Json>
          name_norm?: string | null
          order_date?: string | null
          order_number?: string
          page_number?: number | null
          payment?: string
          pickup_info?: string | null
          pincode?: string | null
          product?: string | null
          purchase_order_number?: string | null
          quantity?: number
          raw_pdf_text?: string | null
          review_note?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          risk_level?: string
          risk_reasons?: NonNullable<Json>
          risk_score?: number
          route_code?: string | null
          seen_count?: number
          seller_gstin?: string | null
          shipping_codes?: string | null
          size?: string | null
          sku?: string | null
          source_file_id?: string | null
          source_pdf?: string | null
          state?: string | null
          tax_amount?: number | null
          taxable_value?: number | null
          ticket_id?: string | null
          ticket_issue?: string | null
          ticket_status?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      packaging_materials: {
        Row: {
          bag_size: string | null
          id: string
          kind: string
          pieces_per_kg: number | null
          pricing_mode: string
          purchase_price: number | null
          rate: number
          roll_length_m: number | null
          roll_width_cm: number | null
          size: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bag_size?: string | null
          id?: string
          kind: string
          pieces_per_kg?: number | null
          pricing_mode?: string
          purchase_price?: number | null
          rate: number
          roll_length_m?: number | null
          roll_width_cm?: number | null
          size: string
          updated_at?: string
        }
        Update: {
          bag_size?: string | null
          id?: string
          kind?: string
          pieces_per_kg?: number | null
          pricing_mode?: string
          purchase_price?: number | null
          rate?: number
          roll_length_m?: number | null
          roll_width_cm?: number | null
          size?: string
          updated_at?: string
        }
        Relationships: []
      }
      packaging_recipes: {
        Row: {
          items: NonNullable<Json>
          sku: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          items?: NonNullable<Json>
          sku: string
          updated_at?: string
        }
        Update: {
          items?: NonNullable<Json>
          sku?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
        }
        Relationships: []
      }
      settlement_files: {
        Row: {
          drive_file_id: string
          drive_path: string
          error: string | null
          file_name: string
          firm: string
          line_count: number
          modified_time: string | null
          platform: string
          status: string
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          drive_file_id: string
          drive_path?: string
          error?: string | null
          file_name: string
          firm: string
          line_count?: number
          modified_time?: string | null
          platform: string
          status?: string
          synced_at?: string
        }
        Update: {
          drive_file_id?: string
          drive_path?: string
          error?: string | null
          file_name?: string
          firm?: string
          line_count?: number
          modified_time?: string | null
          platform?: string
          status?: string
          synced_at?: string
        }
        Relationships: []
      }
      settlement_lines: {
        Row: {
          ads: number
          commission: number
          compensation: number
          drive_file_id: string
          firm: string
          id: string
          kind: string
          other: number
          payment_date: string | null
          platform: string
          recovery: number
          ref: string | null
          return_charges: number
          sale: number
          sale_return: number
          settlement: number
          shipping: number
          sku: string | null
          status: string | null
          tax: number
        }
        ComputedFields: never
        Insert: {
          ads?: number
          commission?: number
          compensation?: number
          drive_file_id: string
          firm: string
          id?: string
          kind: string
          other?: number
          payment_date?: string | null
          platform: string
          recovery?: number
          ref?: string | null
          return_charges?: number
          sale?: number
          sale_return?: number
          settlement?: number
          shipping?: number
          sku?: string | null
          status?: string | null
          tax?: number
        }
        Update: {
          ads?: number
          commission?: number
          compensation?: number
          drive_file_id?: string
          firm?: string
          id?: string
          kind?: string
          other?: number
          payment_date?: string | null
          platform?: string
          recovery?: number
          ref?: string | null
          return_charges?: number
          sale?: number
          sale_return?: number
          settlement?: number
          shipping?: number
          sku?: string | null
          status?: string | null
          tax?: number
        }
        Relationships: [
          {
            foreignKeyName: "settlement_lines_drive_file_id_fkey"
            columns: ["drive_file_id"]
            isOneToOne: false
            referencedRelation: "settlement_files"
            referencedColumns: ["drive_file_id"]
          },
        ]
      }
      shop_sales: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          created_by_email: string | null
          customer_name: string | null
          id: string
          note: string | null
          qty: number
          sale_date: string
          sku: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          category: string
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          customer_name?: string | null
          id?: string
          note?: string | null
          qty?: number
          sale_date: string
          sku: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          customer_name?: string | null
          id?: string
          note?: string | null
          qty?: number
          sale_date?: string
          sku?: string
        }
        Relationships: []
      }
      sku_listings: {
        Row: {
          description: string
          height_cm: number | null
          keywords: string
          length_cm: number | null
          listing_category: string
          product_title: string
          sku: string
          updated_at: string
          weight_g: number | null
          width_cm: number | null
        }
        ComputedFields: never
        Insert: {
          description?: string
          height_cm?: number | null
          keywords?: string
          length_cm?: number | null
          listing_category?: string
          product_title?: string
          sku: string
          updated_at?: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Update: {
          description?: string
          height_cm?: number | null
          keywords?: string
          length_cm?: number | null
          listing_category?: string
          product_title?: string
          sku?: string
          updated_at?: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sku_listings_sku_fkey"
            columns: ["sku"]
            isOneToOne: true
            referencedRelation: "master_skus"
            referencedColumns: ["code"]
          },
        ]
      }
      sku_mappings: {
        Row: {
          created_at: string
          flipkart_mapping: boolean
          mapped_by: string | null
          master_code: string
          raw_sku: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flipkart_mapping?: boolean
          mapped_by?: string | null
          master_code: string
          raw_sku: string
        }
        Update: {
          created_at?: string
          flipkart_mapping?: boolean
          mapped_by?: string | null
          master_code?: string
          raw_sku?: string
        }
        Relationships: [
          {
            foreignKeyName: "sku_mappings_master_code_fkey"
            columns: ["master_code"]
            isOneToOne: false
            referencedRelation: "master_skus"
            referencedColumns: ["code"]
          },
        ]
      }
      sku_pricing: {
        Row: {
          advertisement_percent: number
          fixed_cost: number
          gst_percent: number
          hsn_code: string
          margin_percent: number
          purchase_cost: number
          purchase_rate_per_kg: number | null
          sku: string
          transport_cost: number
        }
        ComputedFields: never
        Insert: {
          advertisement_percent?: number
          fixed_cost?: number
          gst_percent?: number
          hsn_code?: string
          margin_percent?: number
          purchase_cost?: number
          purchase_rate_per_kg?: number | null
          sku: string
          transport_cost?: number
        }
        Update: {
          advertisement_percent?: number
          fixed_cost?: number
          gst_percent?: number
          hsn_code?: string
          margin_percent?: number
          purchase_cost?: number
          purchase_rate_per_kg?: number | null
          sku?: string
          transport_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "sku_pricing_sku_fkey"
            columns: ["sku"]
            isOneToOne: true
            referencedRelation: "master_skus"
            referencedColumns: ["code"]
          },
        ]
      }
      source_files: {
        Row: {
          attachment_id: string | null
          created_at: string
          drive_file_id: string | null
          drive_path: string | null
          email_date: string | null
          email_from: string | null
          email_subject: string | null
          error: string | null
          file_hash: string
          filename: string | null
          gmail_message_id: string | null
          id: string
          orders_found: number
          page_count: number | null
          processed_at: string | null
          provenance_revision: number
          run_id: string | null
          source: string
          status: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_id?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_path?: string | null
          email_date?: string | null
          email_from?: string | null
          email_subject?: string | null
          error?: string | null
          file_hash: string
          filename?: string | null
          gmail_message_id?: string | null
          id?: string
          orders_found?: number
          page_count?: number | null
          processed_at?: string | null
          provenance_revision?: number
          run_id?: string | null
          source: string
          status?: string
          uploaded_by?: string | null
        }
        Update: {
          attachment_id?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_path?: string | null
          email_date?: string | null
          email_from?: string | null
          email_subject?: string | null
          error?: string | null
          file_hash?: string
          filename?: string | null
          gmail_message_id?: string | null
          id?: string
          orders_found?: number
          page_count?: number | null
          processed_at?: string | null
          provenance_revision?: number
          run_id?: string | null
          source?: string
          status?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      staff_attendance: {
        Row: {
          created_at: string
          id: string
          in_at: string | null
          in_distance_m: number | null
          manual: boolean
          note: string | null
          out_at: string | null
          out_distance_m: number | null
          staff_name: string
          status: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          in_at?: string | null
          in_distance_m?: number | null
          manual?: boolean
          note?: string | null
          out_at?: string | null
          out_distance_m?: number | null
          staff_name: string
          status?: string
          work_date: string
        }
        Update: {
          created_at?: string
          id?: string
          in_at?: string | null
          in_distance_m?: number | null
          manual?: boolean
          note?: string | null
          out_at?: string | null
          out_distance_m?: number | null
          staff_name?: string
          status?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_attendance_staff_name_fkey"
            columns: ["staff_name"]
            isOneToOne: false
            referencedRelation: "team_members"
            referencedColumns: ["name"]
          },
        ]
      }
      support_tickets: {
        Row: {
          courier_partner: string | null
          created_at: string
          created_by: string | null
          created_by_email: string | null
          id: string
          issue: string
          note: string | null
          order_number: string
          platform: string
          seller: string
          status: string
          ticket_date: string
          ticket_id: string | null
          ticket_kind: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          courier_partner?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          id?: string
          issue: string
          note?: string | null
          order_number: string
          platform: string
          seller: string
          status?: string
          ticket_date?: string
          ticket_id?: string | null
          ticket_kind?: string
          updated_at?: string
        }
        Update: {
          courier_partner?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          id?: string
          issue?: string
          note?: string | null
          order_number?: string
          platform?: string
          seller?: string
          status?: string
          ticket_date?: string
          ticket_id?: string | null
          ticket_kind?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          due_date: string | null
          id: string
          notes: string
          priority: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string
          priority?: string
          status?: string
          title: string
        }
        Update: {
          assigned_to?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          notes?: string
          priority?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "team_members"
            referencedColumns: ["name"]
          },
        ]
      }
      team_members: {
        Row: {
          name: string
          phone: string
          pin: string | null
          salary_rate: number
          salary_type: string
        }
        ComputedFields: never
        Insert: {
          name: string
          phone?: string
          pin?: string | null
          salary_rate?: number
          salary_type?: string
        }
        Update: {
          name?: string
          phone?: string
          pin?: string | null
          salary_rate?: number
          salary_type?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_category_margin: {
        Args: {
          _category: string
          _mapping_margin: number
          _margin: number
          _only_default?: boolean
        }
        Returns: number
      }
      claim_first_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      edit_master_sku: {
        Args: { new_category: string; new_code: string; original_code: string }
        Returns: undefined
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "reviewer"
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
  public: {
    Enums: {
      app_role: ["admin", "reviewer"],
    },
  },
} as const
