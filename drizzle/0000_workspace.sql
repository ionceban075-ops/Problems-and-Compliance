CREATE TABLE records (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('broker','compliance','task')),
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('High','Normal','Low')),
  category TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  nextAction TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  dueDate TEXT NOT NULL DEFAULT '',
  parentId TEXT NOT NULL DEFAULT '',
  sourceUrl TEXT NOT NULL DEFAULT '',
  sourceLabel TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE evidence (
  id TEXT PRIMARY KEY NOT NULL,
  recordId TEXT NOT NULL REFERENCES records(id),
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('file','link','note')),
  url TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  objectKey TEXT,
  filename TEXT
);
--> statement-breakpoint
CREATE INDEX evidence_record ON evidence(recordId);
