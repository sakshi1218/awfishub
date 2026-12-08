# Proposed Entity Relationship Diagram

**Planning diagram only.** All entities below are proposed target concepts, not verified existing PostgreSQL tables. The current SQLite models and dispositions are in [EXISTING_MODEL_MAPPING.md](./EXISTING_MODEL_MAPPING.md).

```mermaid
erDiagram
    DEPARTMENT {
        uuid id PK
        string code UK
        string name
        uuid head_employee_id FK
    }
    DESIGNATION {
        uuid id PK
        string name UK
    }
    EMPLOYEE {
        uuid id PK
        uuid auth_user_id UK
        string employee_number UK
        uuid designation_id FK
        uuid primary_department_id FK
        uuid manager_id FK
    }
    EMPLOYEE_DEPARTMENT_MEMBERSHIP {
        uuid id PK
        uuid employee_id FK
        uuid department_id FK
        date valid_from
        date valid_to
    }
    ROLE {
        uuid id PK
        string code UK
    }
    PERMISSION {
        uuid id PK
        string code UK
    }
    EMPLOYEE_ROLE {
        uuid employee_id PK, FK
        uuid role_id PK, FK
    }
    ROLE_PERMISSION {
        uuid role_id PK, FK
        uuid permission_id PK, FK
    }
    EMPLOYEE_PERMISSION_GRANT {
        uuid id PK
        uuid employee_id FK
        uuid permission_id FK
        uuid department_id FK
    }
    DEPARTMENT_ACCESS_GRANT {
        uuid id PK
        uuid employee_id FK
        uuid department_id FK
    }
    INVITATION {
        uuid id PK
        string email
        uuid invited_by_id FK
        uuid department_id FK
    }
    PROJECT {
        uuid id PK
        string project_code UK
        uuid owner_id FK
    }
    PROJECT_MEMBER {
        uuid project_id PK, FK
        uuid employee_id PK, FK
    }
    TASK {
        uuid id PK
        string task_number UK
        uuid project_id FK
        uuid department_id FK
        uuid created_by_id FK
    }
    TASK_ASSIGNEE {
        uuid task_id PK, FK
        uuid employee_id PK, FK
    }
    TASK_COMMENT {
        uuid id PK
        uuid task_id FK
        uuid author_id FK
    }
    TASK_ATTACHMENT {
        uuid id PK
        uuid task_id FK
        uuid uploader_id FK
        string storage_key
    }
    ATTENDANCE {
        uuid id PK
        uuid employee_id FK
        date work_date
    }
    LEAVE_REQUEST {
        uuid id PK
        uuid employee_id FK
        uuid approver_id FK
    }
    DAILY_REPORT {
        uuid id PK
        uuid employee_id FK
        uuid reviewer_id FK
        date report_date
    }
    DAILY_REPORT_TASK {
        uuid report_id PK, FK
        uuid task_id PK, FK
    }
    MEETING {
        uuid id PK
        uuid host_id FK
        datetime scheduled_at
    }
    MEETING_PARTICIPANT {
        uuid meeting_id PK, FK
        uuid employee_id PK, FK
    }
    MEETING_ACTION_ITEM {
        uuid id PK
        uuid meeting_id FK
        uuid assigned_to_id FK
        uuid converted_task_id FK
    }
    NOTIFICATION {
        uuid id PK
        uuid recipient_id FK
        datetime created_at
    }
    COLLEGE {
        uuid id PK
        string code UK
        string name
    }
    COLLEGE_CONTACT {
        uuid id PK
        uuid college_id FK
    }
    SALES_LEAD {
        uuid id PK
        uuid college_id FK
        uuid assigned_to_id FK
    }
    SALES_FOLLOWUP {
        uuid id PK
        uuid lead_id FK
        uuid conducted_by_id FK
    }
    COLLEGE_VISIT {
        uuid id PK
        uuid college_id FK
        uuid visited_by_id FK
    }
    FDP_SESSION {
        uuid id PK
        uuid college_id FK
        uuid trainer_id FK
    }
    COLLEGE_AGREEMENT {
        uuid id PK
        uuid college_id FK
        uuid document_id FK
    }
    SALES_TARGET {
        uuid id PK
        uuid employee_id FK
        uuid department_id FK
    }
    TDS_FILING {
        uuid id PK
        uuid deductee_employee_id FK
        uuid deductee_college_id FK
        uuid assigned_to_id FK
        uuid correction_of_id FK
        decimal tds_amount
    }
    TDS_STATUS_HISTORY {
        uuid id PK
        uuid filing_id FK
        uuid actor_id FK
    }
    TDS_ASSIGNMENT_HISTORY {
        uuid id PK
        uuid filing_id FK
        uuid actor_id FK
        uuid assigned_to_id FK
    }
    PROGRAMME {
        uuid id PK
        string code UK
    }
    SPECIALIZATION {
        uuid id PK
        uuid programme_id FK
    }
    COURSE {
        uuid id PK
        uuid specialization_id FK
    }
    BATCH {
        uuid id PK
        uuid course_id FK
    }
    BATCH_FACULTY {
        uuid batch_id PK, FK
        uuid employee_id PK, FK
    }
    STUDENT {
        uuid id PK
        string student_number UK
    }
    ENROLLMENT {
        uuid id PK
        uuid student_id FK
        uuid batch_id FK
    }
    BATCH_SESSION {
        uuid id PK
        uuid batch_id FK
    }
    STUDENT_ATTENDANCE {
        uuid session_id PK, FK
        uuid student_id PK, FK
    }
    ASSESSMENT {
        uuid id PK
        uuid batch_id FK
    }
    ASSESSMENT_RESULT {
        uuid assessment_id PK, FK
        uuid student_id PK, FK
    }
    STUDENT_PROGRESS {
        uuid id PK
        uuid enrollment_id FK
    }
    ACCOUNT {
        uuid id PK
        string account_code UK
    }
    FINANCIAL_TRANSACTION {
        uuid id PK
        string transaction_number UK
    }
    TRANSACTION_LINE {
        uuid id PK
        uuid transaction_id FK
        uuid account_id FK
        uuid department_id FK
    }
    VENDOR {
        uuid id PK
        string name
    }
    EXPENSE_CLAIM {
        uuid id PK
        uuid claimant_id FK
        uuid approver_id FK
        uuid document_id FK
    }
    VENDOR_BILL {
        uuid id PK
        uuid vendor_id FK
        uuid document_id FK
    }
    PAYMENT {
        uuid id PK
        uuid bill_id FK
        uuid transaction_id FK
    }
    GST_RECORD {
        uuid id PK
        uuid document_id FK
    }
    MEDIA_CAMPAIGN {
        uuid id PK
        uuid owner_id FK
    }
    MEDIA_CONTENT {
        uuid id PK
        uuid campaign_id FK
        uuid document_id FK
    }
    SOCIAL_METRIC {
        uuid id PK
        uuid content_id FK
    }
    PODCAST_EPISODE {
        uuid id PK
        uuid presenter_id FK
    }
    PODCAST_STEP {
        uuid id PK
        uuid episode_id FK
    }
    EVENT {
        uuid id PK
        uuid organizer_id FK
    }
    EVENT_DEPARTMENT {
        uuid event_id PK, FK
        uuid department_id PK, FK
    }
    EVENT_PARTICIPANT {
        uuid id PK
        uuid event_id FK
        uuid employee_id FK
    }
    ASSET {
        uuid id PK
        string asset_tag UK
    }
    ASSET_ASSIGNMENT {
        uuid id PK
        uuid asset_id FK
        uuid employee_id FK
    }
    DOCUMENT {
        uuid id PK
        uuid owner_id FK
    }
    DOCUMENT_VERSION {
        uuid id PK
        uuid document_id FK
        uuid uploader_id FK
    }
    AUDIT_LOG {
        uuid id PK
        uuid actor_id FK
        string entity_type
        string entity_id
    }

    DEPARTMENT ||--o{ EMPLOYEE_DEPARTMENT_MEMBERSHIP : includes
    EMPLOYEE ||--o{ EMPLOYEE_DEPARTMENT_MEMBERSHIP : belongs
    EMPLOYEE o|--o{ DEPARTMENT : heads
    DESIGNATION o|--o{ EMPLOYEE : classifies
    DEPARTMENT o|--o{ EMPLOYEE : primary_for
    EMPLOYEE o|--o{ EMPLOYEE : manages
    EMPLOYEE ||--o{ EMPLOYEE_ROLE : assigned
    ROLE ||--o{ EMPLOYEE_ROLE : contains
    ROLE ||--o{ ROLE_PERMISSION : grants
    PERMISSION ||--o{ ROLE_PERMISSION : included
    EMPLOYEE ||--o{ EMPLOYEE_PERMISSION_GRANT : receives
    PERMISSION ||--o{ EMPLOYEE_PERMISSION_GRANT : grants
    DEPARTMENT o|--o{ EMPLOYEE_PERMISSION_GRANT : scopes
    EMPLOYEE ||--o{ DEPARTMENT_ACCESS_GRANT : receives
    DEPARTMENT ||--o{ DEPARTMENT_ACCESS_GRANT : grants_scope
    EMPLOYEE ||--o{ INVITATION : invites
    DEPARTMENT o|--o{ INVITATION : for_department
    EMPLOYEE ||--o{ PROJECT : owns
    PROJECT ||--o{ PROJECT_MEMBER : has
    EMPLOYEE ||--o{ PROJECT_MEMBER : joins
    PROJECT o|--o{ TASK : contains
    DEPARTMENT o|--o{ TASK : scopes
    EMPLOYEE ||--o{ TASK : creates
    TASK ||--o{ TASK_ASSIGNEE : assigned
    EMPLOYEE ||--o{ TASK_ASSIGNEE : receives
    TASK ||--o{ TASK_COMMENT : has
    EMPLOYEE ||--o{ TASK_COMMENT : writes
    TASK ||--o{ TASK_ATTACHMENT : has
    EMPLOYEE ||--o{ TASK_ATTACHMENT : uploads
    EMPLOYEE ||--o{ ATTENDANCE : records
    EMPLOYEE ||--o{ LEAVE_REQUEST : requests
    EMPLOYEE o|--o{ LEAVE_REQUEST : approves
    EMPLOYEE ||--o{ DAILY_REPORT : submits
    EMPLOYEE o|--o{ DAILY_REPORT : reviews
    DAILY_REPORT ||--o{ DAILY_REPORT_TASK : lists
    TASK ||--o{ DAILY_REPORT_TASK : reported_on
    EMPLOYEE ||--o{ MEETING : hosts
    MEETING ||--o{ MEETING_PARTICIPANT : includes
    EMPLOYEE ||--o{ MEETING_PARTICIPANT : attends
    MEETING ||--o{ MEETING_ACTION_ITEM : creates
    EMPLOYEE ||--o{ MEETING_ACTION_ITEM : assigned
    TASK o|--o| MEETING_ACTION_ITEM : converted_from
    EMPLOYEE ||--o{ NOTIFICATION : receives
    COLLEGE ||--o{ COLLEGE_CONTACT : has
    COLLEGE o|--o{ SALES_LEAD : linked_to
    EMPLOYEE o|--o{ SALES_LEAD : assigned
    SALES_LEAD ||--o{ SALES_FOLLOWUP : has
    EMPLOYEE ||--o{ SALES_FOLLOWUP : conducts
    COLLEGE ||--o{ COLLEGE_VISIT : receives
    EMPLOYEE ||--o{ COLLEGE_VISIT : visits
    COLLEGE ||--o{ FDP_SESSION : hosts
    EMPLOYEE o|--o{ FDP_SESSION : trains
    COLLEGE ||--o{ COLLEGE_AGREEMENT : signs
    DOCUMENT o|--o{ COLLEGE_AGREEMENT : stores
    EMPLOYEE o|--o{ SALES_TARGET : targeted
    DEPARTMENT o|--o{ SALES_TARGET : targeted
    EMPLOYEE o|--o{ TDS_FILING : deductee
    COLLEGE o|--o{ TDS_FILING : client_deductee
    EMPLOYEE o|--o{ TDS_FILING : assigned
    TDS_FILING o|--o{ TDS_FILING : corrected_by
    TDS_FILING ||--o{ TDS_STATUS_HISTORY : records
    EMPLOYEE ||--o{ TDS_STATUS_HISTORY : acts
    TDS_FILING ||--o{ TDS_ASSIGNMENT_HISTORY : records
    EMPLOYEE ||--o{ TDS_ASSIGNMENT_HISTORY : acts
    PROGRAMME ||--o{ SPECIALIZATION : offers
    SPECIALIZATION o|--o{ COURSE : groups
    COURSE ||--o{ BATCH : delivered_as
    BATCH ||--o{ BATCH_FACULTY : staffed
    EMPLOYEE ||--o{ BATCH_FACULTY : teaches
    STUDENT ||--o{ ENROLLMENT : enrolls
    BATCH ||--o{ ENROLLMENT : has
    BATCH ||--o{ BATCH_SESSION : schedules
    BATCH_SESSION ||--o{ STUDENT_ATTENDANCE : tracks
    STUDENT ||--o{ STUDENT_ATTENDANCE : attends
    BATCH ||--o{ ASSESSMENT : assesses
    ASSESSMENT ||--o{ ASSESSMENT_RESULT : yields
    STUDENT ||--o{ ASSESSMENT_RESULT : receives
    ENROLLMENT ||--o{ STUDENT_PROGRESS : tracks
    FINANCIAL_TRANSACTION ||--o{ TRANSACTION_LINE : contains
    ACCOUNT ||--o{ TRANSACTION_LINE : posted_to
    DEPARTMENT o|--o{ TRANSACTION_LINE : attributed
    EMPLOYEE ||--o{ EXPENSE_CLAIM : claims
    EMPLOYEE o|--o{ EXPENSE_CLAIM : approves
    DOCUMENT o|--o{ EXPENSE_CLAIM : supports
    VENDOR ||--o{ VENDOR_BILL : invoices
    DOCUMENT o|--o{ VENDOR_BILL : stores
    VENDOR_BILL o|--o{ PAYMENT : paid_by
    FINANCIAL_TRANSACTION o|--o{ PAYMENT : records
    DOCUMENT o|--o{ GST_RECORD : stores
    EMPLOYEE ||--o{ MEDIA_CAMPAIGN : owns
    MEDIA_CAMPAIGN o|--o{ MEDIA_CONTENT : contains
    DOCUMENT o|--o{ MEDIA_CONTENT : stores
    MEDIA_CONTENT ||--o{ SOCIAL_METRIC : measures
    EMPLOYEE o|--o{ PODCAST_EPISODE : presents
    PODCAST_EPISODE ||--o{ PODCAST_STEP : tracks
    EMPLOYEE ||--o{ EVENT : organizes
    EVENT ||--o{ EVENT_DEPARTMENT : involves
    DEPARTMENT ||--o{ EVENT_DEPARTMENT : participates
    EVENT ||--o{ EVENT_PARTICIPANT : has
    EMPLOYEE o|--o{ EVENT_PARTICIPANT : attends
    ASSET ||--o{ ASSET_ASSIGNMENT : history
    EMPLOYEE ||--o{ ASSET_ASSIGNMENT : custody
    EMPLOYEE o|--o{ DOCUMENT : owns
    DOCUMENT ||--o{ DOCUMENT_VERSION : versions
    EMPLOYEE ||--o{ DOCUMENT_VERSION : uploads
    EMPLOYEE o|--o{ AUDIT_LOG : acts
```

`AUTH_USER_ID` maps an employee to Supabase Auth identity; Supabase's auth tables are intentionally not drawn as application-managed entities. Every shown authorization relationship requires validated server-side enforcement; these diagram edges do not themselves define RLS.
