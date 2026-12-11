export interface WorkspaceEnv {
  DB: D1Database;
  BUCKET: R2Bucket;
}

const statuses = {
  broker: ["On hold", "In review", "Active", "Closed"],
  compliance: ["Needs review", "In progress", "Complete", "Not applicable"],
  task: ["Open", "In progress", "Done"],
} as const;

const taskStatusByStage = { wrong: "Open", in_process: "In progress", done: "Done" } as const;
const complianceStatusByStage = { wrong: "Needs review", in_process: "In progress", done: "Complete" } as const;
type WorkStage = keyof typeof taskStatusByStage;
type Kind = keyof typeof statuses;
type Input = Record<string, unknown>;

interface WorkspaceRecord {
  id: string;
  kind: string;
  title: string;
  status: string;
  priority: string;
  category: string;
  details: string;
  nextAction: string;
  contact: string;
  dueDate: string;
  parentId: string;
  sourceUrl: string;
  sourceLabel: string;
  updatedAt: string;
  version: number;
  archivedAt?: string | null;
  waitingSince?: string | null;
  workStage?: WorkStage;
  caseScope?: "driver" | "firm" | null;
  driverName?: string | null;
}

interface Evidence {
  id: string;
  recordId: string;
  title: string;
  type: string;
  url: string;
  details: string;
  createdAt: string;
}

type StoredEvidence = Evidence & { objectKey: string | null; creationDigest: string | null };

const recordFields = ["id", "kind", "title", "status", "priority", "category", "details", "nextAction", "contact", "dueDate", "parentId", "sourceUrl", "sourceLabel", "updatedAt", "version"] as const;
const evidenceFields = ["id", "recordId", "title", "type", "url", "details", "createdAt"] as const;
const mutableFields = recordFields.filter(key => !["id", "kind", "updatedAt", "version"].includes(key));
const recordColumns = recordFields.join(", ");
const insertRecordValues = `(${recordColumns}, caseScope, driverName, creationDigest) VALUES (${recordFields.map(() => "?").join(", ")}, ?, ?, ?)`;
// Older compliance board moves only wrote workStage. Expose that choice everywhere a case is read.
const readStatus = `CASE WHEN kind = 'compliance' THEN CASE workStage
  WHEN 'wrong' THEN '${complianceStatusByStage.wrong}'
  WHEN 'in_process' THEN '${complianceStatusByStage.in_process}'
  WHEN 'done' THEN CASE WHEN status = 'Not applicable' THEN status ELSE '${complianceStatusByStage.done}' END
  ELSE status END ELSE status END AS status`;
const effectiveWorkStage = `COALESCE(workStage, CASE
  WHEN kind = 'broker' AND status = 'Closed' THEN 'wrong'
  WHEN status IN ('In review', 'In progress') THEN 'in_process'
  WHEN status IN ('Active', 'Closed', 'Complete', 'Not applicable', 'Done') THEN 'done'
  ELSE 'wrong' END)`;
const readRecordColumns = recordFields.map(field => field === "status" ? readStatus : field).join(", ") + `, archivedAt, waitingSince,
  CASE WHEN kind = 'compliance' THEN COALESCE(caseScope, 'firm') END AS caseScope,
  CASE WHEN kind = 'compliance' THEN COALESCE(driverName, '') END AS driverName,
  ${effectiveWorkStage} AS workStage`;
const evidenceColumns = evidenceFields.join(", ");
const maxFileBytes = 15 * 1024 * 1024;

class InputError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

function optionalRequestId(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new InputError("This save request has an invalid ID.");
  }
  return value.toLowerCase();
}

async function sha256(value: BufferSource) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", value));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function requestDigest(value: unknown) {
  return sha256(new TextEncoder().encode(JSON.stringify(value)));
}

function str(input: Input, field: string, max: number, required = false): string {
  const value = input[field] ?? "";
  if (typeof value !== "string") throw new InputError(`Enter text for ${field}.`);
  const result = value.trim();
  if (required && !result) throw new InputError(`Enter a value for ${field}.`);
  if (result.length > max) throw new InputError(`${field} exceeds ${max} characters.`);
  return result;
}

function webUrl(input: Input, field: string, required = false) {
  const value = str(input, field, 4096, required);
  if (!value) return "";
  let parsed: URL;
  try { parsed = new URL(value); }
  catch { throw new InputError("Enter a full web address starting with https:// or http://."); }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new InputError("Use an http or https address without embedded credentials.");
  }
  return value;
}

function dateValue(input: Input) {
  const value = str(input, "dueDate", 10);
  if (!value) return value;
  const date = new Date(value + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new InputError("Enter a valid calendar date.");
  }
  return value;
}

function recordData(input: Input) {
  const kind = str(input, "kind", 20, true) as Kind;
  if (!Object.hasOwn(statuses, kind)) throw new InputError("Select a record type.");
  const status = str(input, "status", 32, true);
  if (!(statuses[kind] as readonly string[]).includes(status)) throw new InputError("Select a status for this record type.");
  const priority = str(input, "priority", 12) || "Normal";
  if (!["High", "Normal", "Low"].includes(priority)) throw new InputError("Select a priority.");
  return {
    kind, title: str(input, "title", 240, true), status, priority, category: str(input, "category", 160),
    details: str(input, "details", 30000), nextAction: str(input, "nextAction", 10000),
    contact: str(input, "contact", 1000), dueDate: dateValue(input), parentId: str(input, "parentId", 128),
    sourceUrl: webUrl(input, "sourceUrl"), sourceLabel: str(input, "sourceLabel", 300),
  };
}

function complianceCaseFields(input: Input, kind: string, current?: WorkspaceRecord) {
  if (kind !== "compliance") return { caseScope: null, driverName: null };
  const caseScope = input.caseScope === undefined ? (current?.caseScope ?? "firm") : input.caseScope;
  if (caseScope === "firm") return { caseScope, driverName: "" } as const;
  if (caseScope !== "driver") throw new InputError("Choose a driver or firm case.");
  const name = input.driverName === undefined ? current?.driverName : input.driverName;
  if (typeof name !== "string" || !name.trim()) throw new InputError("Enter the driver's name for this case.");
  const driverName = name.trim().replace(/\s+/g, " ");
  if (driverName.length > 240) throw new InputError("The driver's name exceeds 240 characters.");
  return { caseScope, driverName } as const;
}

async function readJson(request: Request): Promise<Input> {
  if (Number(request.headers.get("content-length")) > 192 * 1024) throw new InputError("The entry is too large.", 413);
  let input: unknown;
  try { input = await request.json(); }
  catch { throw new InputError("Enter a valid record."); }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InputError("Enter a valid record.");
  return input as Input;
}

async function fetchRecord(db: D1Database, id: string) {
  const result = await db.prepare(`SELECT ${readRecordColumns} FROM records WHERE id = ?`).bind(id).first<WorkspaceRecord>();
  if (!result) throw new InputError("This record could not be found.", 404);
  return result;
}

async function saveRecord(request: Request, db: D1Database, id?: string) {
  const input = await readJson(request);
  const data = recordData(input);
  if (data.parentId) {
    if (id === data.parentId) throw new InputError("A record cannot be linked to itself.");
    const parent = await fetchRecord(db, data.parentId);
    if (data.kind !== "task" || parent.kind === "task") throw new InputError("Link the action to a broker or compliance record.");
  }
  const updatedAt = new Date().toISOString();
  if (id) {
    const current = await fetchRecord(db, id);
    if (current.kind === "task" && current.archivedAt) throw new InputError("Restore the follow-up before editing it.", 409);
    if (data.kind !== current.kind) throw new InputError("This record type cannot be changed.");
    const version = input.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new InputError("Reopen the record to get the latest version.", 409);
    if (version !== current.version) throw new InputError("This record was edited elsewhere. Reload it before saving.", 409);
    const { caseScope, driverName } = complianceCaseFields(input, data.kind, current);
    const resetStage = data.kind === "compliance" && data.status !== current.status ? ", workStage = NULL" : "";
    const bindings = mutableFields.map(k => data[k as keyof typeof data]);
    const saved = await db.prepare(
      `UPDATE records SET ${mutableFields.map(k => k + " = ?").join(", ")}, caseScope = ?, driverName = ?${resetStage}, updatedAt = ?, version = version + 1
       WHERE id = ? AND version = ? AND (kind <> 'task' OR archivedAt IS NULL) RETURNING ${readRecordColumns}`
    ).bind(...bindings, caseScope, driverName, updatedAt, id, version).first<WorkspaceRecord>();
    if (!saved) throw new InputError("This record was edited elsewhere. Reload it before saving.", 409);
    return json({ record: saved });
  }
  const requestId = data.kind === "task" ? optionalRequestId(input.requestId) : null;
  const digest = requestId ? await requestDigest(data) : null;
  const row: WorkspaceRecord = { id: requestId ? "task-" + requestId : crypto.randomUUID(), ...data, updatedAt, version: 1, archivedAt: null };
  const { caseScope, driverName } = complianceCaseFields(input, data.kind);
  const saved = await db.prepare(`INSERT INTO records ${insertRecordValues} ON CONFLICT(id) DO NOTHING RETURNING ${readRecordColumns}`)
    .bind(...recordFields.map(k => row[k]), caseScope, driverName, digest).first<WorkspaceRecord>();
  if (saved) return json({ record: saved }, 201);
  const original = await db.prepare(`SELECT ${readRecordColumns} FROM records WHERE id = ? AND creationDigest = ?`)
    .bind(row.id, digest).first<WorkspaceRecord>();
  if (original) return json({ record: original });
  throw new InputError("This save request already belongs to a different follow-up.", 409);
}

async function setWorkStage(request: Request, db: D1Database, id: string) {
  const input = await readJson(request);
  const kind = str(input, "kind", 20, true);
  if (!Object.hasOwn(statuses, kind)) throw new InputError("Select a record type.");
  const stage = str(input, "workStage", 20, true);
  if (!Object.hasOwn(taskStatusByStage, stage)) throw new InputError("Choose a workflow column.");
  const version = input.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new InputError("Reload the record before moving it.", 409);
  }

  const current = await fetchRecord(db, id);
  if (current.kind !== kind) throw new InputError("This record has a different type.");
  if (current.archivedAt) throw new InputError("Restore the archived record before moving it.", 409);
  if (current.workStage === stage) return json({ record: current });
  if (current.version !== version) throw new InputError("This record changed. Reload it before moving it.", 409);

  let status = current.status;
  if (kind === "task") status = taskStatusByStage[stage as WorkStage];
  if (kind === "compliance" && !(stage === "done" && status === "Not applicable")) {
    status = complianceStatusByStage[stage as WorkStage];
  }
  const saved = await db.prepare(
    `UPDATE records SET workStage = ?, status = ?, updatedAt = ?, version = version + 1
     WHERE id = ? AND version = ? AND archivedAt IS NULL RETURNING ${readRecordColumns}`
  ).bind(kind === "broker" ? stage : null, status,
    new Date().toISOString(), id, version).first<WorkspaceRecord>();
  if (saved) return json({ record: saved });
  const latest = await fetchRecord(db, id);
  if (!latest.archivedAt && latest.workStage === stage) return json({ record: latest });
  throw new InputError("This record changed. Reload it before moving it.", 409);
}

async function moveBrokerFollowUps(request: Request, db: D1Database) {
  const { brokerId, fromStage, workStage, tasks } = await readJson(request);
  const validId = /^[A-Za-z0-9_-]{1,128}$/;
  if (typeof brokerId !== "string" || !validId.test(brokerId)) throw new InputError("Select a broker.");
  if (typeof fromStage !== "string" || !Object.hasOwn(taskStatusByStage, fromStage) ||
      typeof workStage !== "string" || !Object.hasOwn(taskStatusByStage, workStage)) {
    throw new InputError("Choose valid follow-up columns.");
  }
  if (!Array.isArray(tasks) || !tasks.length) throw new InputError("Select the follow-ups to move.");
  const selected = new Map<string, number>();
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || !validId.test(task.id) || selected.has(task.id) ||
        !Number.isSafeInteger(task.version) || task.version < 1) {
      throw new InputError("Each selected follow-up needs a unique ID and a valid version.");
    }
    selected.set(task.id, task.version);
  }

  // Materialize the complete selection before any row's status or version changes.
  const selection = `WITH eligible AS MATERIALIZED (
    SELECT records.id FROM records JOIN json_each(?) AS selected
      ON records.id = selected.key AND records.version = selected.value
    WHERE kind = 'task' AND archivedAt IS NULL AND parentId = ? AND ${effectiveWorkStage} = ?
      AND EXISTS (SELECT 1 FROM records AS broker WHERE broker.id = records.parentId
                  AND broker.kind = 'broker' AND broker.archivedAt IS NULL)
  )`;
  const args = [JSON.stringify(Object.fromEntries(selected)), brokerId, fromStage];
  if (fromStage === workStage) {
    const count = await db.prepare(selection + " SELECT COUNT(*) AS count FROM eligible").bind(...args).first<number>("count");
    if (count === selected.size) return json({ changed: 0 });
  } else {
    const moved = await db.prepare(selection + `
      UPDATE records SET workStage = NULL, status = ?, updatedAt = ?, version = version + 1
      WHERE id IN (SELECT id FROM eligible) AND (SELECT COUNT(*) FROM eligible) = ?`)
      .bind(...args, taskStatusByStage[workStage as WorkStage], new Date().toISOString(), selected.size).run();
    if (moved.meta.changes === selected.size) return json({ changed: selected.size });
  }
  throw new InputError("The selected follow-ups changed. Refresh the board before moving them.", 409);
}

async function setBrokerCallHold(request: Request, db: D1Database, id: string) {
  const { waiting, version } = await readJson(request);
  if (typeof waiting !== "boolean") throw new InputError("Choose whether the broker is waiting.");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new InputError("Reload the broker to get its latest version.", 409);
  }
  const now = new Date().toISOString();
  const oldState = waiting ? "IS NULL" : "IS NOT NULL";
  const saved = await db.prepare(
    `UPDATE records SET waitingSince = ?, updatedAt = ?, version = version + 1
     WHERE id = ? AND kind = 'broker' AND archivedAt IS NULL AND version = ? AND waitingSince ${oldState}
     RETURNING ${readRecordColumns}`
  ).bind(waiting ? now : null, now, id, version).first<WorkspaceRecord>();
  if (saved) return json({ record: saved });
  const current = await fetchRecord(db, id);
  if (current.kind !== "broker") throw new InputError("Select a broker profile.");
  if (current.archivedAt) throw new InputError("Restore the broker before changing its call hold.", 409);
  if (Boolean(current.waitingSince) === waiting) return json({ record: current });
  throw new InputError("This broker changed. Reload it before updating its call hold.", 409);
}

async function setComplianceArchive(request: Request, db: D1Database) {
  const { ids, archived } = await readJson(request);
  if (typeof archived !== "boolean" || !Array.isArray(ids) ||
      !ids.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id))) {
    throw new InputError("Select compliance records and an archive action.");
  }
  const updatedAt = new Date().toISOString();
  const oldState = archived ? "IS NULL" : "IS NOT NULL";
  const result = await db.prepare(
    `UPDATE records SET archivedAt = ?, updatedAt = ?, version = version + 1
     WHERE kind = 'compliance' AND archivedAt ${oldState}
       AND id IN (SELECT value FROM json_each(?))`
  ).bind(archived ? updatedAt : null, updatedAt, JSON.stringify(ids)).run();
  return json({ changed: result.meta.changes });
}

async function setFollowUpArchive(request: Request, db: D1Database) {
  const { id, archived, version } = await readJson(request);
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || typeof archived !== "boolean") {
    throw new InputError("Select a follow-up to remove or restore.");
  }
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new InputError("Reload the follow-up to get its latest version.", 409);
  }
  const updatedAt = new Date().toISOString();
  const oldState = archived ? "IS NULL" : "IS NOT NULL";
  const saved = await db.prepare(
    `UPDATE records SET archivedAt = ?, updatedAt = ?, version = version + 1
     WHERE id = ? AND kind = 'task' AND version = ? AND archivedAt ${oldState}
     RETURNING ${readRecordColumns}`
  ).bind(archived ? updatedAt : null, updatedAt, id, version).first<WorkspaceRecord>();
  if (saved) return json({ changed: 1, record: saved });
  const current = await fetchRecord(db, id);
  if (current.kind !== "task") throw new InputError("Select a follow-up to remove or restore.");
  if (Boolean(current.archivedAt) === archived) return json({ changed: 0, record: current });
  throw new InputError("This follow-up changed. Reload it before trying again.", 409);
}

async function saveEvidence(request: Request, env: WorkspaceEnv) {
  const isUpload = request.headers.get("content-type")?.startsWith("multipart/form-data");
  let values: Input;
  let file: File | undefined;
  if (isUpload) {
    if (Number(request.headers.get("content-length")) > maxFileBytes + 128 * 1024) throw new InputError("Choose a file under 15 MiB.", 413);
    let form: FormData;
    try { form = await request.formData(); }
    catch { throw new InputError("The file form could not be read."); }
    const entry = form.get("file");
    if (!entry || typeof entry === "string" || !entry.size) throw new InputError("Choose a file that contains data.");
    if (entry.size > maxFileBytes) throw new InputError("Choose a file up to 15 MiB.", 413);
    file = entry;
    values = { type: "file", recordId: form.get("recordId"), title: form.get("title") || entry.name, details: form.get("details"), requestId: form.get("requestId") };
  } else {
    values = await readJson(request);
  }
  const type = str(values, "type", 12, true);
  if (!(isUpload ? type === "file" : ["link", "note"].includes(type))) throw new InputError("Choose a supported evidence type.");
  const recordId = str(values, "recordId", 128, true);
  const requestId = isUpload ? optionalRequestId(values.requestId) : null;
  const id = requestId ? "file-" + requestId : crypto.randomUUID();
  const row: Evidence = {
    id, recordId, type, title: str(values, "title", 300, true),
    details: str(values, "details", 30000, type === "note"),
    url: type === "link" ? webUrl(values, "url", true) : type === "file" ? "/api/files/" + id : "",
    createdAt: new Date().toISOString(),
  };
  const bytes = file ? await file.arrayBuffer() : null;
  const filename = file?.name.slice(-255) ?? null;
  const digest = requestId && bytes ? await requestDigest([recordId, row.title, row.details, filename, await sha256(bytes)]) : null;
  const lookup = env.DB.prepare(`SELECT ${evidenceColumns}, objectKey, creationDigest FROM evidence WHERE id = ?`).bind(id);
  function receipt(stored: StoredEvidence, status: number) {
    const { creationDigest, objectKey: _objectKey, ...evidence } = stored;
    if (creationDigest !== digest) throw new InputError("This upload request already belongs to a different attachment.", 409);
    return json({ evidence }, status);
  }
  if (requestId) {
    const previous = await lookup.first<StoredEvidence>();
    if (previous) return receipt(previous, 200);
  }
  const record = await fetchRecord(env.DB, recordId);
  if (record.kind === "task" && record.archivedAt) throw new InputError("Restore the follow-up before adding evidence.", 409);
  // Concurrent retries may put bytes before either D1 insert completes. Each owns its blob until D1 selects a winner.
  const objectKey = file ? "evidence/" + (requestId ? crypto.randomUUID() : id) : null;
  if (bytes && objectKey) await env.BUCKET.put(objectKey, bytes);
  let failure: unknown = new InputError("Restore the follow-up before adding evidence.", 409);
  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO evidence (${evidenceColumns}, objectKey, filename, creationDigest)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM records WHERE id = ? AND (kind <> 'task' OR archivedAt IS NULL)
       ON CONFLICT(id) DO NOTHING`
    ).bind(...evidenceFields.map(k => row[k]), objectKey, filename, digest, recordId).run();
    if (inserted.meta.changes) return json({ evidence: row }, 201);
  } catch (error) {
    failure = error;
  }
  // Acknowledgements can be lost. Keep any blob referenced by the winning evidence row.
  const persisted = await lookup.first<StoredEvidence>();
  if (objectKey && objectKey !== persisted?.objectKey) await env.BUCKET.delete(objectKey);
  if (persisted) return receipt(persisted, persisted.objectKey === objectKey ? 201 : 200);
  throw failure;
}

// Only positively identified raster formats can open inline. All other
// attachments download with a neutral content type.
function rasterType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => bytes[i] === x)) return "image/png";
  const ascii = String.fromCharCode(...bytes);
  if (ascii.startsWith("GIF87a") || ascii.startsWith("GIF89a")) return "image/gif";
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "image/webp";
  return "";
}

async function serveFile(id: string, env: WorkspaceEnv, forceDownload: boolean) {
  const file = await env.DB.prepare("SELECT objectKey, filename FROM evidence WHERE id = ? AND type = 'file'")
    .bind(id).first<{ objectKey: string | null; filename: string | null }>();
  if (!file?.objectKey) throw new InputError("This file could not be found.", 404);
  const stored = await env.BUCKET.get(file.objectKey);
  if (!stored) throw new InputError("This attachment is unavailable.", 404);
  const bytes = new Uint8Array(await stored.arrayBuffer());
  const mime = rasterType(bytes.subarray(0, 12));
  const name = (file.filename || "attachment").replace(/[\r\n\\/]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, ch => "%" + ch.charCodeAt(0).toString(16));
  return new Response(bytes, {
    headers: {
      "Content-Type": mime || "application/octet-stream",
      "Content-Disposition": `${mime && !forceDownload ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    },
  });
}

export async function handleApi(request: Request, env: WorkspaceEnv): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (!["GET", "HEAD"].includes(request.method)) {
      const origin = request.headers.get("Origin");
      if ((origin && origin !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") throw new InputError("Open the workspace to make changes.", 403);
    }
    const path = url.pathname;
    if (path === "/api/workspace" && request.method === "GET") {
      const [records, evidence] = await env.DB.batch([
        env.DB.prepare(`SELECT ${readRecordColumns} FROM records ORDER BY rowid`),
        env.DB.prepare(`SELECT ${evidenceColumns} FROM evidence ORDER BY createdAt DESC, rowid DESC`),
      ]);
      return json({ records: records.results, evidence: evidence.results });
    }
    if (path === "/api/compliance/archive" && request.method === "POST") return await setComplianceArchive(request, env.DB);
    if (path === "/api/follow-ups/archive" && request.method === "POST") return await setFollowUpArchive(request, env.DB);
    if (path === "/api/follow-ups/stage" && request.method === "PATCH") return await moveBrokerFollowUps(request, env.DB);
    const stage = /^\/api\/records\/([A-Za-z0-9_-]{1,128})\/stage$/.exec(path);
    if (stage && request.method === "PATCH") return await setWorkStage(request, env.DB, stage[1]);
    const callHold = /^\/api\/records\/([A-Za-z0-9_-]{1,128})\/call-hold$/.exec(path);
    if (callHold && request.method === "PATCH") return await setBrokerCallHold(request, env.DB, callHold[1]);
    if (path === "/api/records" && request.method === "POST") return await saveRecord(request, env.DB);
    const record = /^\/api\/records\/([A-Za-z0-9_-]{1,128})$/.exec(path);
    if (record && request.method === "PUT") return await saveRecord(request, env.DB, record[1]);
    if (path === "/api/evidence" && request.method === "POST") return await saveEvidence(request, env);
    const file = /^\/api\/files\/([A-Za-z0-9_-]{1,128})$/.exec(path);
    if (file && request.method === "GET") return await serveFile(file[1], env, url.searchParams.get("download") === "1");
    return json({ error: "This workspace endpoint could not be found." }, 404);
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    console.error("Workspace storage error:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "The workspace could not finish this request. Please try again." }, 500);
  }
}
