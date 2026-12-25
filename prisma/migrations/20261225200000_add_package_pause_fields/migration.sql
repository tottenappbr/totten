-- Add optional pause/freeze columns to packages table (non-destructive)
ALTER TABLE "packages"
  ADD COLUMN IF NOT EXISTS "paused_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "pause_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "pause_until" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paused_remaining_days" INTEGER;
