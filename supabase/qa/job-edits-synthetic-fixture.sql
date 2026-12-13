-- Synthetic Job Card edit records for QA optimization testing
-- Target: 13,971 records, approximately 12 MB
-- Creates isolated test data without affecting production

-- First, create a temporary table for synthetic job edits
CREATE TABLE IF NOT EXISTS public.qa_job_edits_synthetic (
    id bigserial PRIMARY KEY,
    job_card text NOT NULL,
    operation text NOT NULL CHECK (operation IN ('JOB_CARD_EDIT', 'JOB_CARD_SNAPSHOT_EDIT')),
    before_data jsonb,
    after_data jsonb,
    reason text,
    edited_by text,
    edited_at timestamptz,
    created_at timestamptz DEFAULT now(),
    INDEX idx_qa_job_card (job_card),
    INDEX idx_qa_operation (operation),
    INDEX idx_qa_edited_by (edited_by)
);

-- Generate synthetic job edit records
-- Using generate_series for efficient insertion
-- Target approximately 13,971 records with realistic job card references and edit data

DO $$
DECLARE
    record_count integer := 13971;
    i integer;
    job_cards text[];
    reasons text[] := ARRAY[
        'Color correction',
        'Customer name update',
        'Vehicle make/model revision',
        'Phone number correction',
        'Work description refinement',
        'Insurance company update',
        'Claim number verification',
        'Address correction',
        'VIN standardization',
        'Year model adjustment',
        'Status update',
        'Notes addition',
        'Email field addition',
        'Work type change',
        'Amount calculation correction'
    ];
    operations text[] := ARRAY['JOB_CARD_EDIT', 'JOB_CARD_SNAPSHOT_EDIT'];
    user_ids text[] := ARRAY[
        'MGR001', 'MGR002', 'SUP001', 'SUP002', 'MGR003',
        'EMP001', 'EMP002', 'EMP003', 'EMP004', 'EMP005'
    ];
BEGIN
    -- Pre-generate job card numbers (JC0001-JC9999 pattern)
    SELECT ARRAY_AGG(format('JC%04d', generate_series)) INTO job_cards
    FROM generate_series(1, 9999);

    -- Insert records in batches for efficiency
    FOR i IN 1..record_count LOOP
        INSERT INTO public.qa_job_edits_synthetic (
            job_card,
            operation,
            before_data,
            after_data,
            reason,
            edited_by,
            edited_at
        ) VALUES (
            job_cards[(i % 9999) + 1],
            operations[(i % 2) + 1],
            jsonb_build_object(
                'no', i,
                'status', CASE WHEN i % 5 = 0 THEN 'Completed' ELSE 'Open' END,
                'customer', format('Customer_%05d', (i * 7) % 10000),
                'vehicle', format('Vehicle_%04d', (i * 3) % 5000),
                'workDescription', format('Work description for job JC%04d - maintenance task', i % 9999),
                'editRevision', (i % 10) + 1
            ),
            jsonb_build_object(
                'no', i,
                'status', CASE WHEN i % 5 = 0 THEN 'Completed' ELSE 'Open' END,
                'customer', format('Customer_%05d', (i * 7) % 10000),
                'vehicle', format('Vehicle_%04d', (i * 3) % 5000),
                'workDescription', format('Work description for job JC%04d - maintenance task updated at %s', i % 9999, to_char(now() - (i * 60 * '1 minute'::interval), 'YYYY-MM-DD HH24:MI')),
                'editRevision', (i % 10) + 2,
                'lastEditReason', reasons[(i % 15) + 1],
                'lastEditedBy', user_ids[(i % 10) + 1],
                'lastEditedAt', now() - (i * 60 * '1 minute'::interval)
            ),
            reasons[(i % 15) + 1],
            user_ids[(i % 10) + 1],
            now() - (i * 60 * '1 minute'::interval)
        );
    END LOOP;
END $$;

-- Create an index for efficient querying
CREATE INDEX IF NOT EXISTS idx_qa_job_edits_job_card ON public.qa_job_edits_synthetic (job_card);
CREATE INDEX IF NOT EXISTS idx_qa_job_edits_edited_at ON public.qa_job_edits_synthetic (edited_at);
CREATE INDEX IF NOT EXISTS idx_qa_job_edits_reason ON public.qa_job_edits_synthetic (reason);

-- Add statistics comments
COMMENT ON TABLE public.qa_job_edits_synthetic IS 'Synthetic Job Card edit records for QA optimization testing';
COMMENT ON COLUMN public.qa_job_edits_synthetic.job_card IS 'Job Card number reference';
COMMENT ON COLUMN public.qa_job_edits_synthetic.operation IS 'Edit operation type';
COMMENT ON COLUMN public.qa_job_edits_synthetic.edited_by IS 'User ID who performed the edit';

-- Verify record count
SELECT
    COUNT(*) as total_records,
    COUNT(DISTINCT job_card) as unique_job_cards,
    COUNT(DISTINCT edited_by) as unique_editors,
    SUM(CASE WHEN operation = 'JOB_CARD_EDIT' THEN 1 ELSE 0 END) as edit_count,
    SUM(CASE WHEN operation = 'JOB_CARD_SNAPSHOT_EDIT' THEN 1 ELSE 0 END) as snapshot_count,
    pg_size_pretty(pg_total_relation_size('public.qa_job_edits_synthetic')) as total_size
FROM public.qa_job_edits_synthetic;