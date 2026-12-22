-- Rollback 0254: the guardian integrity trigger and data repairs are
-- intentionally retained. Removing the trigger would reopen the invalid,
-- self-guardian and minor-guardian defect that 0254 exists to stop, and
-- restoring cleared invalid guardian pointers would reintroduce the same
-- safeguarding problem. The trigger is therefore an always-on control.
SELECT 1;
