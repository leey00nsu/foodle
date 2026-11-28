-- Fence leases acquired with the old prompt before allowing new submissions.
UPDATE "image_cache"
SET "status" = 'failed',
    "start_body" = NULL,
    "lease_token" = NULL,
    "lease_until" = NULL
WHERE "status" = 'pending';
--> statement-breakpoint
-- Pending submissions can also reference a ready image that has not been scored.
UPDATE "pending_cooks"
SET "failed" = true
WHERE NOT "failed";
