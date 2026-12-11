ALTER TABLE records ADD COLUMN caseScope TEXT CHECK (
  caseScope IS NULL OR (kind = 'compliance' AND caseScope IN ('firm', 'driver'))
);
--> statement-breakpoint
ALTER TABLE records ADD COLUMN driverName TEXT CHECK (
  (driverName IS NULL AND caseScope IS NOT 'driver') OR
  (caseScope IS 'firm' AND driverName IS '') OR
  (caseScope IS 'driver' AND driverName IS NOT NULL AND length(trim(driverName)) BETWEEN 1 AND 240)
);
