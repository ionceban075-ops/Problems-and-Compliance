ALTER TABLE records ADD COLUMN workStage TEXT CHECK (workStage IN ('wrong', 'in_process', 'done'));
