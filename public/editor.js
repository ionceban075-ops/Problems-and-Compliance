(() => {
  "use strict";

  const kinds = {
    broker: { name: "Broker profile", icon: "building", title: "Company name", status: ["On hold", "In review", "Active", "Closed"], description: "Reason and background", help: "Company status, contacts, and evidence." },
    compliance: { name: "Compliance case", icon: "shield", title: "Case title", status: ["Needs review", "In progress", "Complete", "Not applicable"], description: "Case details", help: "A driver or firm issue, its next action, and supporting evidence." },
    task: { name: "Follow-up", icon: "check", title: "Action to take", status: ["Open", "In progress", "Done"], description: "Details", help: "A call, email, or other action to complete." }
  };
  const caseTypes = ["Citation", "Complaint", "Fine / penalty", "Amendment", "Problem", "Reminder", "Other"];
  const symbols = {
    building: ["M3 21h18M5 21V5l10-2v18M15 8h4v13M8 8h1m2-1h1M8 12h1m2-1h1M8 16h1m2-1h1"],
    shield: ["m12 3 8 3.5v5.7c0 4.4-3.4 7.4-8 9.1-4.6-1.7-8-4.7-8-9.1V6.5L12 3Z", "m8.7 12 2.2 2.2 4.5-4.5"],
    check: ["M9 4h6m-7 1H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 13l2.5 2.5L16 10"],
    file: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h6"],
    note: ["M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M10 14l1-4 7-7 3 3-7 7Z"],
    link: ["M10 13a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5m2.2 4.2a4 4 0 0 0-6-.5l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5"],
    upload: ["M12 15V3m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"],
    plus: ["M12 5v14M5 12h14"],
    x: ["m6 6 12 12M18 6 6 18"],
    external: ["M14 4h6v6m0-6L10 14m0-9H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4"],
    clock: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"],
    folder: ["M3 7V5a1 1 0 0 1 1-1h5l2 3h8a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"],
    download: ["M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"],
    edit: ["m15 5 4 4m-14 7 12-12a2 2 0 0 1 3 3L8 19l-5 2Z"]
  };
  let modal;
  let frame;
  let main;
  let previousFocus;
  let locked = false;
  let sequence = 0;
  let generation = 0;
  let evidencePreviewUrl;
  let followUpBrokerId = "";
  let followUpBoardBody;

  function clearEvidencePreview() {
    if (!evidencePreviewUrl) return;
    URL.revokeObjectURL(evidencePreviewUrl);
    evidencePreviewUrl = undefined;
  }

  const desk = () => window.Desk;
  const records = () => desk().state.records || [];
  const isArchived = record => Boolean(record.archivedAt);
  const lookup = id => records().find(item => item.id === id);
  const pendingCallHolds = new Set();
  const evidenceFor = id => (desk().state.evidence || []).filter(item => item.recordId === id);
  const n = (tag, cls, text) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined && text !== null) element.textContent = text;
    return element;
  };

  function icon(name, size = 18) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    Object.entries({width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.65, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true"}).forEach(([key, value]) => svg.setAttribute(key, String(value)));
    for (const data of symbols[name] || []) {
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", data);
      svg.append(path);
    }
    return svg;
  }

  function button(label, action, variant = "soft", glyph = "") {
    const b = n("button", "ed-button ed-" + variant);
    b.type = "button";
    if (glyph) b.append(icon(glyph, 16));
    b.append(document.createTextNode(label));
    b.addEventListener("click", action);
    return b;
  }

  function urlOf(value, file = false) {
    if (!value) return "";
    if (file && /^\/api\/files\/[A-Za-z0-9_-]+$/.test(value)) return value;
    try {
      const u = new URL(value);
      return ["http:", "https:"].includes(u.protocol) ? u.href : "";
    } catch { return ""; }
  }

  function anchor(label, target, glyph = "") {
    const a = n("a", "ed-link");
    a.href = target;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    if (glyph) a.append(icon(glyph, 14));
    return a;
  }

  function evidenceFileLink(entry, className = "ed-link") {
    const filePath = /^\/api\/files\/[A-Za-z0-9_-]{1,128}$/;
    const preview = entry.type === "link" && filePath.test(entry.previewUrl) ? entry.previewUrl : "";
    const attachment = Boolean(preview) || (entry.type === "file" && filePath.test(entry.url));
    const href = preview || urlOf(entry.url, attachment);
    if (!href) return null;
    if (!attachment && (entry.type !== "link" || !/\.(?:avif|bmp|gif|jpe?g|png|webp)$/i.test(new URL(href).pathname))) return null;
    const trigger = n("button", className + " evidence-preview-trigger", entry.title || "Open evidence");
    trigger.type = "button";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.addEventListener("click", () => showEvidenceImage(trigger, href, attachment, preview && urlOf(entry.url)));
    return trigger;
  }

  async function showEvidenceImage(trigger, href, attachment, sourceUrl) {
    const viewer = n("dialog", "desk-editor evidence-image-viewer");
    const header = n("header", "ed-header");
    const title = n("h2", "", trigger.textContent);
    title.id = "evidence-preview-" + ++sequence;
    viewer.setAttribute("aria-labelledby", title.id);
    const close = button("Close", () => viewer.close(), "soft", "x");
    header.append(title, close);
    const stage = n("div", "evidence-image-stage");
    const message = n("p", "", "Loading image…");
    message.setAttribute("role", "status");
    const photo = n("img");
    photo.alt = trigger.textContent;
    photo.referrerPolicy = "no-referrer";
    photo.hidden = true;
    stage.append(message, photo);
    const footer = n("footer", "ed-footer");
    const original = n("a", "ed-link", attachment ? "Download original" : "Open source");
    original.href = attachment ? href + "?download=1" : href;
    if (attachment) original.download = "";
    else { original.target = "_blank"; original.rel = "noopener noreferrer"; }
    footer.append(original);
    if (sourceUrl) footer.append(anchor("Open source", sourceUrl, "external"));
    viewer.append(header, stage, footer);
    const controller = new AbortController();
    let objectUrl;
    viewer.addEventListener("close", () => {
      controller.abort();
      photo.removeAttribute("src");
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      viewer.remove();
      if (trigger.isConnected) trigger.focus({preventScroll:true});
    }, {once:true});
    photo.addEventListener("load", () => { message.hidden = true; photo.hidden = false; });
    photo.addEventListener("error", () => {
      photo.hidden = true;
      message.hidden = false;
      message.textContent = "Image preview unavailable.";
    });
    document.body.append(viewer);
    viewer.showModal();
    close.focus({preventScroll:true});
    if (!attachment) { photo.src = href; return; }
    try {
      const response = await fetch(href, {mode:"same-origin", redirect:"error", signal:controller.signal});
      if (!viewer.open) return;
      if (!response.ok) throw Error("This attachment could not be loaded.");
      const mime = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime)) {
        if (!/^attachment\b/i.test(response.headers.get("Content-Disposition") || "")) throw Error("Image preview unavailable.");
        original.click();
        viewer.close();
        return;
      }
      const blob = await response.blob();
      if (!viewer.open) return;
      objectUrl = URL.createObjectURL(blob);
      photo.src = objectUrl;
    } catch {
      if (viewer.open) message.textContent = "This attachment could not be loaded.";
    }
  }

  function dateLabel(value, instant = false) {
    if (!value) return "";
    if (!instant && /^\d{4}-\d\d-\d\d$/.test(value)) {
      const [y, m, d] = value.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"});
    }
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago"});
  }

  function makeDialog() {
    if (modal) return;
    modal = n("dialog", "desk-editor");
    modal.setAttribute("aria-labelledby", "desk-editor-title");
    document.body.append(modal);
    modal.addEventListener("cancel", event => {
      if (locked || (followUpBrokerId && !followUpBoardBody)) {
        event.preventDefault();
        if (!locked) closeEditor();
      }
    });
    modal.addEventListener("close", () => {
      if (modal.open) return;
      clearEvidencePreview();
      const brokerId = followUpBrokerId;
      const openerId = previousFocus?.closest?.(".work-card")?.dataset.recordId;
      followUpBrokerId = "";
      followUpBoardBody = null;
      document.documentElement.classList.remove("ed-open");
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
      else {
        const sameCard = brokerId && openerId && document.querySelector('.work-card[data-record-id="' + CSS.escape(openerId) + '"] .broker-followups-card');
        const otherGroup = brokerId && document.querySelector('.broker-followups-card[data-broker-id="' + CSS.escape(brokerId) + '"]');
        const remaining = brokerId && linkedFollowUps(brokerId).find(task => document.querySelector('.work-card[data-record-id="' + CSS.escape(task.id) + '"] .task-body'));
        const task = remaining && document.querySelector('.work-card[data-record-id="' + CSS.escape(remaining.id) + '"] .task-body');
        const button = sameCard || task || otherGroup || document.querySelector("main button, main a[href], nav button, nav a[href]");
        button?.focus({preventScroll:true});
      }
      previousFocus = null;
    });
  }

  function closeEditor() {
    if (locked) return;
    if (followUpBrokerId && !followUpBoardBody) openBrokerFollowUps(followUpBrokerId);
    else modal.close();
  }

  function start(type, title, small = false) {
    makeDialog();
    clearEvidencePreview();
    if (!modal.open) {
      previousFocus = document.activeElement;
      followUpBrokerId = "";
    }
    followUpBoardBody = null;
    modal.classList.remove("ed-broker-follow-ups");
    generation++;
    locked = false;
    modal.classList.toggle("ed-small", small);
    modal.replaceChildren();
    frame = n("div", "ed-frame");
    const header = n("header", "ed-header");
    const titleBlock = n("div", "ed-heading");
    if (type) titleBlock.append(n("div", "ed-eyebrow", type));
    const h = n("h2", "", title);
    h.id = "desk-editor-title";
    h.tabIndex = -1;
    titleBlock.append(h);
    const close = button("", closeEditor, "close", "x");
    close.setAttribute("aria-label", "Close dialog");
    header.append(titleBlock, close);
    main = n("div", "ed-body");
    frame.append(header, main);
    modal.append(frame);
    if (!modal.open) modal.showModal();
    document.documentElement.classList.add("ed-open");
    h.focus({preventScroll:true});
    modal.scrollTop = 0;
    return header;
  }

  function foot(...elements) {
    const footer = n("footer", "ed-footer");
    footer.append(...elements);
    frame.append(footer);
  }

  function section(parent, title, action) {
    const block = n("section", "ed-section");
    const heading = n("div", "ed-section-title");
    heading.append(n(parent.classList.contains("broker-profile-body") ? "h2" : "h3", "", title));
    if (action) heading.append(action);
    block.append(heading);
    parent.append(block);
    return block;
  }

  const contactPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?<![\w+])(?:(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}|\+[1-9]\d{7,14})(?!\w)/gi;

  function contactDestination(text) {
    if (text.includes("@")) return text;
    const digits = text.replace(/\D/g, "");
    return digits.length === 10 && !text.startsWith("+") ? "+1" + digits : "+" + digits;
  }

  function followUpContactLink(text, callHint, brokerName = "") {
    const email = text.includes("@");
    const url = email ? "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(text) : "https://my.quo.com/inbox/";
    const link = anchor(text, url);
    const recipient = brokerName ? text + " (" + brokerName + ")" : text;
    link.setAttribute("aria-label", email ? "Email " + recipient : "Call " + recipient + " with Quo");
    link.title = email ? "Compose in Gmail" : "Copy number and open Quo in your browser";
    if (!email) link.addEventListener("click", async () => {
      const number = contactDestination(text);
      try {
        await navigator.clipboard.writeText(number);
        callHint.textContent = "Paste " + number + " into the Quo dialer and press Call.";
      } catch {
        callHint.textContent = "Copy " + number + " and paste it into the Quo dialer.";
      }
    });
    return link;
  }

  function followUpContactTags(tags, record, callHint) {
    const contacts = new Map();
    const addContact = (text, brokerName = "") => {
      const email = text.includes("@");
      const key = contactDestination(text).toLowerCase();
      if (!contacts.has(key)) contacts.set(key, {text, email, brokerName});
    };
    const category = (record.category || "").replace(contactPattern, match => {
      addContact(match);
      return "";
    }).trim().replace(/^[\s·,;:/|–-]+|[\s·,;:/|–-]+$/g, "");
    if (category) tags.append(n("span", "ed-tag ed-muted-tag", category));
    for (const match of (record.contact || "").matchAll(contactPattern)) addContact(match[0]);
    const taskChannels = new Set(Array.from(contacts.values(), contact => contact.email));
    const broker = lookup(record.parentId);
    if (broker?.kind === "broker") {
      for (const match of (broker.contact || "").matchAll(contactPattern)) {
        if (!taskChannels.has(match[0].includes("@"))) addContact(match[0], broker.title);
      }
    }
    for (const {text, email, brokerName} of contacts.values()) {
      const link = followUpContactLink(text, callHint, brokerName);
      link.className = "ed-tag ed-contact-tag";
      const glyph = n("span", "", email ? "✉️" : "📞");
      glyph.setAttribute("aria-hidden", "true");
      link.prepend(glyph);
      tags.append(link);
    }
  }

  function metadata(grid, title, value, callHint = null) {
    if (!value) return;
    const item = n("div");
    const description = n("dd");
    if (title === "Contact") {
      let offset = 0;
      for (const match of value.matchAll(contactPattern)) {
        description.append(document.createTextNode(value.slice(offset, match.index)));
        const contactLink = callHint ? followUpContactLink(match[0], callHint) : n("a", "ed-link", match[0]);
        if (!callHint) contactLink.href = match[0].includes("@") ? "mailto:" + match[0] : "tel:" + match[0].replace(/[^+0-9]/g, "");
        description.append(contactLink);
        offset = match.index + match[0].length;
      }
      description.append(document.createTextNode(value.slice(offset)));
    } else description.textContent = value;
    item.append(n("dt", "", title), description);
    grid.append(item);
  }

  function openRecord(id) {
    const record = lookup(id);
    if (!record || !kinds[record.kind]) { desk().notice("This record could not be found."); return; }
    if (record.kind !== "task" || record.parentId !== followUpBrokerId) followUpBrokerId = "";
    if (record.kind === "broker") {
      if (modal?.open) modal.close();
      desk().openBrokerPage(id);
      return;
    }
    const header = start(kinds[record.kind].name, record.title);
    renderRecordDetails(main, record);
    const actions = [button("Close", closeEditor)];
    if (record.kind === "task") {
      const changeTrashStatus = () => confirmFollowUpChange(record);
      if (isArchived(record)) {
        actions.push(button("Restore follow-up", changeTrashStatus, "subtle"));
      } else {
        const trash = button("🗑️", changeTrashStatus, "trash");
        trash.setAttribute("aria-label", "Move to trash");
        header.prepend(trash);
      }
    }
    if (record.kind === "compliance") {
      const archived = isArchived(record);
      actions.push(button(archived ? "Restore case" : "Archive case", () => confirmComplianceArchive([id], !archived, true), archived ? "primary" : "subtle"));
    }
    if (!isArchived(record)) actions.push(button(record.kind === "compliance" ? "Edit case" : "Edit record", () => recordForm(record.kind, record, true), "primary", "edit"));
    foot(...actions);
  }

  function renderBrokerPage(container, record, nextFollowUp) {
    if (!record || record.kind !== "broker") return;
    const page = n("article", "desk-editor broker-profile-page");
    const back = n("a", "broker-return", "Back to broker portfolios");
    back.href = "/#brokers";
    const header = n("header", "page-title broker-profile-title");
    const heading = n("h1", "broker-name", record.title);
    const actions = n("div", "broker-profile-actions");
    actions.append(window.DeskBoard.brokerStatusControl(record),
      button("Edit record", () => recordForm("broker", record, true), "primary", "edit"));
    header.append(heading, actions);
    const body = n("div", "broker-profile-body");
    renderRecordDetails(body, record, nextFollowUp);
    page.append(back, header, body);
    container.replaceChildren(page);
  }

  function brokerCallHold(record) {
    const item = n("div");
    item.id = "broker-call-follow-up-" + record.id;
    const value = n("dd", "broker-call-hold");
    const label = n("label");
    const check = n("input");
    check.type = "checkbox";
    check.id = "broker-call-hold-" + record.id;
    check.checked = Boolean(record.waitingSince);
    check.disabled = isArchived(record) || pendingCallHolds.has(record.id);
    label.htmlFor = check.id;
    label.append(check, document.createTextNode("Called and waiting"));
    value.append(label);
    if (record.waitingSince) {
      const since = n("span", "broker-call-hold-date", "Waiting since " + dateLabel(record.waitingSince, true));
      since.id = check.id + "-date";
      check.setAttribute("aria-describedby", since.id);
      value.append(since);
    }
    item.append(n("dt", "", "Call follow-up"), value);
    check.addEventListener("change", async () => {
      if (check.disabled || pendingCallHolds.has(record.id)) return;
      const waiting = check.checked;
      const hadFocus = document.activeElement === check;
      pendingCallHolds.add(record.id);
      check.disabled = true;
      value.setAttribute("aria-busy", "true");
      let message;
      try {
        const result = await saveChange({
          path: "/api/records/" + encodeURIComponent(record.id) + "/call-hold", method: "PATCH",
          options: {headers: {"Content-Type":"application/json"}, body: JSON.stringify({waiting, version:record.version})}
        });
        const current = lookup(record.id);
        if (current && result.record.version >= current.version) Object.assign(current, result.record);
        message = waiting ? "Marked as called and waiting." : "Cleared the call follow-up.";
      } catch (err) {
        message = err.status === 409 ? "This broker changed. Review its call follow-up and try again."
          : (err.message === "Failed to fetch" ? "Could not reach the desk. Check your connection and try again." : err.message);
      } finally {
        pendingCallHolds.delete(record.id);
      }
      try { await desk().refresh(); }
      catch {
        if (!pendingCallHolds.has(record.id)) {
          document.getElementById(item.id)?.replaceWith(brokerCallHold(lookup(record.id) || record));
        }
        message += " Reload the profile to check its current state.";
      }
      desk().notice(message);
      if (hadFocus && document.activeElement === document.body) {
        document.getElementById(check.id)?.focus({preventScroll:true});
      }
    });
    return item;
  }

  function renderRecordDetails(main, record, nextFollowUp) {
    const {id, kind} = record;
    const broker = kind === "broker";
    const tags = n("div", "ed-tags");
    const statusClass = ["Complete","Done","Active"].includes(record.status) ? " ed-good" : ["On hold","Needs review"].includes(record.status) ? " ed-review" : "";
    const status = window.DeskBoard.statusLabel(kind, record.status);
    tags.append(n("span", "ed-tag" + statusClass, broker ? "Status on file · " + status : status));
    if (isArchived(record)) tags.append(n("span", "ed-tag ed-muted-tag", kind === "task" ? "In trash" : "Archived"));
    if (record.priority === "High") tags.append(n("span", "ed-tag ed-important", kind === "compliance" ? "Urgent" : "High priority"));
    else if (record.priority === "Low") tags.append(n("span", "ed-tag", "Low priority"));
    const callHint = kind === "task" ? n("p", "ed-call-hint") : null;
    if (callHint) followUpContactTags(tags, record, callHint);
    else if (record.category && kind !== "compliance") tags.append(n("span", "ed-tag ed-muted-tag", record.category));
    main.append(tags);
    if (callHint) {
      callHint.setAttribute("role", "status");
      main.append(callHint);
    }
    const metadataGrid = n("dl", "ed-meta");
    if (broker) {
      metadata(metadataGrid, "Next follow-up", dateLabel(nextFollowUp?.dueDate) || "No follow-up scheduled");
      metadata(metadataGrid, "Review date", dateLabel(record.dueDate) || "No review scheduled");
      metadata(metadataGrid, "Contact", record.contact || "No contact recorded");
      metadataGrid.append(brokerCallHold(record));
    } else {
      if (kind === "compliance") {
        metadata(metadataGrid, "Case for", record.caseScope === "driver" ? "Driver · " + (record.driverName || "Name missing") : "Firm");
        metadata(metadataGrid, "Case type", record.category || "Unspecified");
      }
      metadata(metadataGrid, "Due date", dateLabel(record.dueDate));
      metadata(metadataGrid, "Contact", record.contact, callHint);
    }
    if (metadataGrid.childElementCount) main.append(metadataGrid);
    if (broker) renderFollowUps(main, record);
    if (record.parentId && lookup(record.parentId)) {
      const parent = lookup(record.parentId);
      const linked = n("div", "ed-parent");
      const parentLink = button(parent.title, () => openRecord(parent.id), "text", "folder");
      if (parent.kind === "broker") parentLink.classList.add("broker-name");
      linked.append(n("span", "", "Linked record"), parentLink);
      main.append(linked);
    }
    if (record.details || record.kind === "broker") {
      section(main, kinds[kind].description).append(n("p", "ed-copy", record.details || "The reason has not been recorded. Call the broker or check your email, then add what you find."));
    }
    if (record.nextAction || broker) {
      const action = n("div", "ed-next");
      action.append(icon("check", 20));
      const copy = n("div");
      copy.append(n(broker ? "h2" : "h3", "", "Next action"), n("p", "ed-copy", record.nextAction || "No next action recorded."));
      action.append(copy);
      main.append(action);
    }
    const sourceUrl = urlOf(record.sourceUrl);
    if (sourceUrl || record.sourceLabel) {
      const source = n("div", "ed-source");
      source.append(n("span", "", "Reference"));
      source.append(sourceUrl ? anchor(record.sourceLabel || "Open source", sourceUrl, "external") : n("span", "ed-source-label", record.sourceLabel));
      main.append(source);
    }

    const items = evidenceFor(id);
    const evidenceActions = n("div", "ed-evidence-actions");
    if (!isArchived(record)) {
      if (broker) evidenceActions.append(button("Upload file or photo", () => newEvidence(id, true), "primary", "upload"));
      evidenceActions.append(button("Add evidence", () => newEvidence(id), "subtle", "plus"));
    }
    const proof = section(main, "Evidence & notes", evidenceActions.childElementCount && evidenceActions);
    if (broker) proof.classList.add("broker-evidence");
    const hasProof = items.some(item => item.type === "file" || item.type === "link");
    const needsProof = record.kind === "broker" && ["On hold", "In review"].includes(record.status) && !hasProof;
    if (needsProof) {
      const gap = n("div", "ed-proof-gap");
      gap.append(n("strong", "", "Proof needed"), n("p", "", items.length
        ? "Only internal notes are on file. Add the broker’s email, decision letter, or screenshot to document the restriction."
        : "Check your email or call the broker for written confirmation. Attach the reply, decision letter, or screenshot here."));
      proof.append(gap);
    } else if (!items.length) proof.append(n("p", "ed-empty", isArchived(record) ? "No evidence attached." : "Add a screenshot, document, source link, or dated note."));
    for (const entry of [...items].sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)))) {
      const row = n("article", "ed-evidence");
      const mark = n("span", "ed-ev-icon");
      mark.append(icon(entry.type === "file" ? "file" : entry.type === "link" ? "link" : "note"));
      const body = n("div", "ed-ev-body");
      const href = urlOf(entry.url, entry.type === "file");
      body.append(evidenceFileLink(entry) || (href ? anchor(entry.title || "Open evidence", href, "external") : n("strong", "", entry.title)));
      const evLabel = {file:"Attachment",link:"Source link",note:"Internal note"}[entry.type] || "Evidence";
      body.append(n("small", "", [evLabel, dateLabel(entry.createdAt,true)].filter(Boolean).join(" · ")));
      if (entry.details) body.append(n("p", "ed-copy", entry.details));
      if (entry.type === "file" && href.startsWith("/api/files/")) {
        const dl = anchor("Download", href + "?download=1", "download");
        dl.removeAttribute("target");
        dl.download = "";
        dl.classList.add("ed-download");
        body.append(dl);
      }
      row.append(mark, body);
      proof.append(row);
    }

    if (kind === "compliance") renderFollowUps(main, record);
  }

  function linkedFollowUps(parentId) {
    return records().filter(child => child.kind === "task" && !isArchived(child) && child.parentId === parentId);
  }

  function openBrokerFollowUps(brokerId) {
    const broker = lookup(brokerId);
    if (!broker || broker.kind !== "broker") {
      if (followUpBrokerId && modal?.open) modal.close();
      desk().notice("This broker could not be found.");
      return;
    }
    start("Broker follow-ups", broker.title);
    followUpBrokerId = brokerId;
    followUpBoardBody = main;
    modal.classList.add("ed-broker-follow-ups");
    const actions = [button("Close", closeEditor)];
    if (!isArchived(broker)) {
      actions.push(button("Add follow-up", () => newRecord("task", {parentId:brokerId}), "primary", "plus"));
    }
    foot(...actions);
    refreshBrokerFollowUps();
  }

  function refreshBrokerFollowUps() {
    if (!modal?.open || !followUpBoardBody) return;
    const broker = lookup(followUpBrokerId);
    if (!broker) { modal.close(); return; }
    modal.querySelector("h2").textContent = broker.title;
    const tasks = linkedFollowUps(broker.id).sort((a,b) =>
      (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.title.localeCompare(b.title));
    const board = window.DeskBoard.renderFollowUps(tasks, desk().groupTaskRow, broker.title + " follow-ups");
    followUpBoardBody.replaceChildren(board);
  }

  function renderFollowUps(parent, record) {
    const followups = linkedFollowUps(record.id);
    const broker = record.kind === "broker";
    const add = !isArchived(record) && button("Add follow-up", () => newRecord("task", {parentId:record.id}), "subtle", "plus");
    const tasks = section(parent, broker ? "Follow-ups" : "Linked follow-ups", add);
    function taskCard(child) {
      const card = n("button", "ed-task-row");
      card.type = "button";
      const left = n("span", "ed-task-text");
      left.append(n("strong", "", child.title));
      if (child.dueDate) left.append(n("small", "", dateLabel(child.dueDate)));
      card.append(left);
      if (!broker) card.append(n("span", "ed-tag", window.DeskBoard.statusLabel(child.kind, child.status)));
      card.addEventListener("click", () => openRecord(child.id));
      return card;
    }
    if (broker) {
      tasks.classList.add("broker-work-board");
      tasks.append(window.DeskBoard.renderFollowUps(followups, taskCard, "Broker follow-ups", async (stage, title) => {
        const status = {wrong: "Open", in_process: "In progress", done: "Done"}[stage];
        await saveChange({
          path: "/api/records", method: "POST",
          options: {headers: {"Content-Type": "application/json"},
            body: JSON.stringify({kind: "task", parentId: record.id, title, status})}
        });
        try {
          await desk().refresh();
          desk().notice("Follow-up added.");
        } catch {
          desk().notice("Follow-up saved. Reload to see it on the board.");
        }
      }));
    } else {
      if (!followups.length) tasks.append(n("p", "ed-empty", "No follow-ups linked yet."));
      for (const child of followups) tasks.append(taskCard(child));
    }
  }

  function newMenu() {
    start("", "New record", true);
    const options = n("div", "ed-choices");
    for (const [key, spec] of Object.entries(kinds)) {
      const choice = n("button", "ed-choice");
      choice.type = "button";
      const symbol = n("span", "ed-choice-icon");
      symbol.append(icon(spec.icon, 22));
      const group = n("span");
      group.append(n("strong", "", spec.name), n("small", "", spec.help));
      choice.append(symbol, group);
      choice.addEventListener("click", () => newRecord(key));
      options.append(choice);
    }
    main.append(options);
  }

  function field(form, label, name, value = "", opts = {}) {
    const wrap = n("div", "ed-field" + (opts.wide ? " ed-full" : ""));
    const id = "edf-" + ++sequence;
    const title = n("label", "", label);
    title.htmlFor = id;
    let control;
    if (opts.choices) {
      control = n("select");
      for (const choice of opts.choices) {
        const [key,text] = Array.isArray(choice) ? choice : [choice,choice];
        const option = n("option", "", text);
        option.value = key;
        control.append(option);
      }
    } else if (opts.type === "textarea") {
      control = n("textarea");
      control.rows = opts.rows || 3;
    } else {
      control = n("input");
      control.type = opts.type || "text";
    }
    control.id = id;
    control.name = name;
    if (opts.required) control.required = true;
    if (opts.placeholder) control.placeholder = opts.placeholder;
    if (opts.maxLength) control.maxLength = opts.maxLength;
    if (opts.type !== "file") control.value = value || "";
    if (opts.accept) control.accept = opts.accept;
    wrap.append(title, control);
    if (opts.hint) {
      const hint = n("small", "ed-hint", opts.hint);
      hint.id = id + "-hint";
      control.setAttribute("aria-describedby", hint.id);
      wrap.append(hint);
    }
    form.append(wrap);
    return control;
  }

  function formSetup() {
    const form = n("form", "ed-form");
    form.id = "desk-editor-form-" + ++sequence;
    const error = n("div", "ed-error");
    error.setAttribute("role", "alert");
    error.tabIndex = -1;
    error.hidden = true;
    main.append(form, error);
    return {form,error};
  }

  function addFooter(form, onCancel, label) {
    const submit = n("button", "ed-button ed-primary", label);
    submit.type = "submit";
    submit.setAttribute("form", form.id);
    foot(button("Cancel", onCancel), submit);
    return submit;
  }

  function showError(error, message, reload) {
    error.hidden = false;
    error.replaceChildren(n("p", "", message));
    if (reload) error.append(button("Load current version", reload, "subtle"));
    error.focus();
  }

  async function saveChange(req) {
    const response = await fetch(req.path, {method: req.method, ...req.options});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(result.error || "Could not save this change. Try again.");
      err.status = response.status;
      throw err;
    }
    return result;
  }

  async function persist(form, error, submit, req, after) {
    if (locked) return;
    locked = true;
    error.hidden = true;
    const ticket = generation;
    const text = submit.textContent;
    submit.textContent = "Saving…";
    const activeControls = [...modal.querySelectorAll("button,input,select,textarea")].filter(item => !item.disabled);
    activeControls.forEach(control => { control.disabled = true; });
    let result;
    try {
      result = req.perform ? await req.perform() : await saveChange(req);
      try { await desk().refresh(); }
      catch {
        modal.close();
        desk().notice("Saved. Reload the workspace to see your update.");
        return;
      }
    } catch (err) {
      showError(error, err.status === 409 ? (req.conflictMessage || "Someone updated this record. Copy any edits you want to keep, then load the current version.") : (err.message === "Failed to fetch" ? "Could not reach the workspace. Check your connection and try again." : err.message), err.status === 409 && req.reload ? req.reload : null);
      return;
    } finally {
      if (generation === ticket) {
        locked = false;
        submit.textContent = text;
        activeControls.forEach(control => { control.disabled = false; });
      }
    }
    if (generation === ticket) after(result);
  }

  function confirmFollowUpChange(record) {
    const archive = !isArchived(record);
    const label = archive ? "Move to trash" : "Restore follow-up";
    start("Follow-up", archive ? "Move this follow-up to trash?" : "Restore this follow-up?", true);
    const {form, error} = formSetup();
    form.append(n("strong", "", record.title), n("p", "ed-copy", archive
      ? "You can restore this follow-up from Trash. Its linked record and evidence stay with it."
      : "This follow-up will return to your work queue with its previous status."));
    const submit = addFooter(form, () => openRecord(record.id), label);
    form.addEventListener("submit", event => {
      event.preventDefault();
      persist(form, error, submit, {
        path: "/api/follow-ups/archive",
        method: "POST",
        options: {headers: {"Content-Type":"application/json"}, body: JSON.stringify({id:record.id, archived:archive, version:record.version})},
        conflictMessage: "This follow-up changed. Load its current version before continuing.",
        reload: async () => {
          try { await desk().refresh(); openRecord(record.id); }
          catch { showError(error, "Could not load the current version. Try again."); }
        }
      }, () => {
        if (followUpBrokerId) openBrokerFollowUps(followUpBrokerId);
        else modal.close();
        desk().notice(archive ? "Follow-up moved to trash." : "Follow-up restored.");
      });
    });
  }

  function confirmComplianceArchive(ids, archived, fromCase = false) {
    const count = ids.length;
    if (!count) return;
    const label = count === 1 ? "case" : "cases";
    const action = archived ? "Archive" : "Restore";
    start("Compliance register", action + " " + count + " " + label + "?", true);
    const {form, error} = formSetup();
    const copy = archived
      ? "Archived cases keep their evidence and follow-ups. You can restore them from the Archived tab."
      : "Restored cases will appear in the compliance register again.";
    form.append(n("p", "ed-copy", copy));
    const returnFromArchive = () => fromCase && lookup(ids[0]) ? openRecord(ids[0]) : modal.close();
    const submit = addFooter(form, returnFromArchive, action + " " + count + " " + label);
    form.addEventListener("submit", event => {
      event.preventDefault();
      persist(form, error, submit, {
        path: "/api/compliance/archive",
        method: "POST",
        options: {headers: {"Content-Type":"application/json"}, body: JSON.stringify({ids, archived})}
      }, result => {
        returnFromArchive();
        const total = result.changed;
        const completed = archived ? "archived" : "restored";
        desk().notice(Number.isInteger(total)
          ? total + (total === 1 ? " case " : " cases ") + completed + "."
          : "Compliance register updated.");
      });
    });
  }

  function suggestValues(input, values) {
    if (!values.length) return;
    const list = n("datalist");
    list.id = input.id + "-suggestions";
    for (const value of values) {
      const option = n("option");
      option.value = value;
      list.append(option);
    }
    input.setAttribute("list", list.id);
    input.parentElement.append(list);
  }

  function caseFields(fields, defaults, statusChoices) {
    const scope = field(fields, "Case for", "caseScope", defaults.caseScope || "firm", {choices:[["firm","Firm"],["driver","Driver"]]});
    const driver = field(fields, "Driver name", "driverName", defaults.driverName, {maxLength:240, placeholder:"Choose or enter a name"});
    const names = new Map();
    for (const record of records()) {
      if (record.kind !== "compliance" || record.caseScope !== "driver" || !record.driverName) continue;
      const name = record.driverName.trim().replace(/\s+/g, " ");
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    suggestValues(driver, [...names.values()].sort((a,b) => a.localeCompare(b)));
    const updateScope = () => {
      const isDriver = scope.value === "driver";
      driver.parentElement.hidden = !isDriver;
      driver.required = isDriver;
      driver.disabled = !isDriver;
      scope.parentElement.classList.toggle("ed-full", !isDriver);
    };
    scope.addEventListener("change", updateScope);
    updateScope();
    field(fields, "Case title", "title", defaults.title, {required:true,wide:true,maxLength:240});
    const categories = new Set(caseTypes);
    for (const record of records()) if (record.kind === "compliance" && record.category) categories.add(record.category);
    const category = field(fields, "Case type", "category", defaults.category, {maxLength:160,placeholder:"Choose or enter a type"});
    suggestValues(category, [...categories]);
    field(fields, "Status", "status", defaults.status || "Needs review", {choices:statusChoices});
    field(fields, "Priority", "priority", defaults.priority || "Normal", {choices:[["High","Urgent"],["Normal","Normal"],["Low","Low"]]});
    field(fields, "Due date", "dueDate", defaults.dueDate, {type:"date"});
    field(fields, "Next action", "nextAction", defaults.nextAction, {type:"textarea",wide:true,rows:2});
    return names;
  }

  function evidenceFileBody(recordId, title, details, file, requestId) {
    const data = new FormData();
    data.set("recordId", recordId);
    data.set("title", title);
    data.set("details", details);
    data.set("file", file);
    if (requestId) data.set("requestId", requestId);
    return data;
  }

  function followUpPhotoField(fields) {
    const input = field(fields, "Photos (optional)", "", "", {type:"file",wide:true,
      accept:"image/jpeg,image/png,image/gif,image/webp,.jpg,.jpeg,.png,.gif,.webp",
      hint:"Select one or more JPG, PNG, GIF or WebP photos. Up to 15 MiB each."});
    input.multiple = true;
    const list = n("ul", "ed-follow-up-photos");
    list.setAttribute("aria-label", "Selected photos");
    list.setAttribute("aria-live", "polite");
    input.parentElement.append(list);
    const files = [];
    let createRequest;
    let created;
    let uploaded = 0;

    function renderFiles() {
      list.replaceChildren();
      for (const photo of files) {
        const row = n("li");
        const text = n("span", "", photo.file.name + (photo.saved ? " · Uploaded" : ""));
        if (photo.issue) text.append(n("small", "", photo.issue));
        const remove = button("Remove", () => {
          files.splice(files.indexOf(photo), 1);
          renderFiles();
        }, "text");
        remove.setAttribute("aria-label", "Remove " + photo.file.name);
        remove.disabled = Boolean(createRequest);
        row.append(text, remove);
        list.append(row);
      }
      input.setCustomValidity(files.find(photo => photo.issue)?.issue || "");
    }

    input.addEventListener("change", () => {
      for (const file of input.files) {
        if (files.some(photo => photo.file === file)) continue;
        const issue = !file.size ? "Choose a photo that contains data."
          : file.size > 15 * 1024 * 1024 ? "This photo exceeds 15 MiB." : "";
        files.push({file, issue, requestId:crypto.randomUUID(), saved:false});
      }
      input.value = "";
      renderFiles();
    });

    async function checkPhotos() {
      for (const photo of files) {
        if (!photo.issue) {
          const bytes = new Uint8Array(await photo.file.slice(0,12).arrayBuffer());
          const header = String.fromCharCode(...bytes);
          const supported = (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
            || header.startsWith("\x89PNG\r\n\x1a\n") || /^GIF8[79]a/.test(header)
            || (header.startsWith("RIFF") && header.slice(8,12) === "WEBP");
          if (!supported) photo.issue = "Choose a JPG, PNG, GIF or WebP photo.";
        }
        if (photo.issue) {
          renderFiles();
          throw Error(photo.file.name + " · " + photo.issue);
        }
      }
    }

    async function save(payload, form, error, submit, after) {
      await persist(form, error, submit, {perform:async () => {
        if (!createRequest) {
          await checkPhotos();
          createRequest = JSON.stringify({...payload, requestId:crypto.randomUUID()});
        }
        if (!created) {
          try {
            const result = await saveChange({path:"/api/records",method:"POST",
              options:{headers:{"Content-Type":"application/json"}, body:createRequest}});
            if (!result.record?.id) throw Error();
            created = result;
          } catch (err) {
            if (err.status >= 400 && err.status < 500) { createRequest = null; throw err; }
            throw Error("The desk could not confirm the follow-up was saved. Retry to check and upload your photos.");
          }
        }
        while (uploaded < files.length) {
          const photo = files[uploaded];
          submit.textContent = "Uploading photo " + (uploaded + 1) + " of " + files.length + "…";
          try {
            const result = await saveChange({path:"/api/evidence", method:"POST",options:{
              body:evidenceFileBody(created.record.id, photo.file.name.slice(0,300), "", photo.file, photo.requestId)}});
            if (!result.evidence?.id) throw Error();
          } catch (err) {
            const reason = err.status ? " " + err.message : "";
            throw Error("Follow-up saved. " + uploaded + " of " + files.length + " photos confirmed. Retry to finish uploading " + photo.file.name + "." + reason);
          }
          photo.saved = true;
          uploaded++;
          renderFiles();
        }
        return created;
      }}, after);
      if (createRequest && form.isConnected && modal.open && uploaded < files.length) {
        for (const control of form.querySelectorAll("input,select,textarea,button")) control.disabled = true;
        submit.textContent = created ? "Retry photo upload" : "Retry save";
        desk().refresh().catch(() => {});
        if (created) {
          const cancel = frame.querySelector(".ed-footer button");
          if (cancel) cancel.textContent = "Close";
        }
      }
    }
    return {files, save, retrying:() => Boolean(createRequest)};
  }

  function recordForm(kind, defaults, editing) {
    const spec = kinds[kind];
    if (!spec) return;
    start("", (editing ? "Edit " : "New ") + spec.name.toLowerCase());
    const {form,error} = formSetup();
    const fields = n("div", "ed-fields");
    form.append(fields);
    const statusChoices = spec.status.map(status => [status, window.DeskBoard.statusLabel(kind, status)]);
    const isCase = kind === "compliance";
    let driverNames;
    if (isCase) {
      driverNames = caseFields(fields, defaults, statusChoices);
    } else {
      field(fields, spec.title, "title", defaults.title, {required:true,wide:true,maxLength:240, placeholder:kind === "broker" ? "Broker company name" : "e.g. Call the carrier relations team"});
      field(fields, kind === "broker" ? "Status on file" : "Status", "status", defaults.status || spec.status[0], {choices:statusChoices});
      field(fields, "Priority", "priority", defaults.priority || "Normal", {choices:["High","Normal","Low"]});
      field(fields, "Category", "category", defaults.category, {placeholder:kind === "task" ? "e.g. Phone call" : "e.g. Auto transport"});
      field(fields, kind === "task" ? "Due date" : "Review or due date", "dueDate", defaults.dueDate, {type:"date"});
      field(fields, spec.description, "details", defaults.details, {type:"textarea",wide:true});
      field(fields, "Next action", "nextAction", defaults.nextAction, {type:"textarea",wide:true,rows:2});
      field(fields, "Contact name, phone, or email", "contact", defaults.contact, {wide:true});
    }
    if (kind === "task") {
      const parents = records().filter(i => i.kind !== "task" && (!isArchived(i) || (editing && i.id === defaults.parentId)));
      const choices = [["","Standalone follow-up"], ...parents.sort((a,b) => a.title.localeCompare(b.title)).map(parent => {
        const title = parent.kind === "broker" ? parent.title.toUpperCase() : parent.title;
        return [parent.id, title + (isArchived(parent) ? " (archived)" : "")];
      })];
      field(fields, "Linked record", "parentId", defaults.parentId, {choices,wide:true});
    }
    const photos = kind === "task" && !editing ? followUpPhotoField(fields) : null;
    const ref = n("details", "ed-more");
    if (defaults.sourceLabel || defaults.sourceUrl || (isCase && (defaults.contact || defaults.details))) ref.open = true;
    ref.append(n("summary", "", isCase ? "Details, contact and reference" : "Reference link"));
    const group = n("div", "ed-fields");
    if (isCase) {
      field(group, "Case details", "details", defaults.details, {type:"textarea",wide:true});
      field(group, "Contact name, phone, or email", "contact", defaults.contact, {wide:true});
    }
    field(group, "Reference label", "sourceLabel", defaults.sourceLabel, {wide:true});
    field(group, "Reference URL", "sourceUrl", defaults.sourceUrl, {type:"url",wide:true,placeholder:"https://"});
    ref.append(group);
    form.append(ref);
    const cancel = () => {
      if (editing) openRecord(defaults.id);
      else if (followUpBrokerId && defaults.parentId === followUpBrokerId) openBrokerFollowUps(followUpBrokerId);
      else if (defaults.parentId) openRecord(defaults.parentId);
      else modal.close();
    };
    const submit = addFooter(form, cancel, editing ? "Save changes" : isCase ? "Create case" : "Create record");
    const afterSave = result => {
      const count = photos?.files.length;
      desk().notice(count ? "Follow-up created with " + count + (count === 1 ? " photo." : " photos.") : editing ? "Changes saved." : spec.name + " created.");
      const id = result.record?.id || defaults.id;
      if (id && lookup(id)) openRecord(id);
      else modal.close();
    };
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (locked) return;
      if (photos?.retrying()) { void photos.save(null, form, error, submit, afterSave); return; }
      const values = Object.fromEntries(new FormData(form).entries());
      Object.keys(values).forEach(key => { values[key] = String(values[key]).trim(); });
      if (!values.title) { showError(error, isCase ? "Enter a case title." : "Enter a name for this record."); return; }
      if (isCase) {
        const name = (values.driverName || "").replace(/\s+/g, " ");
        if (values.caseScope === "driver" && !name) { showError(error, "Enter the driver’s name."); return; }
        values.driverName = values.caseScope === "driver" ? (driverNames.get(name.toLowerCase()) || name) : "";
      }
      if (values.sourceUrl && !urlOf(values.sourceUrl)) { showError(error, "Enter a full reference URL beginning with https:// or http://."); return; }
      const payload = {...values, kind, parentId:values.parentId || "", ...(editing ? {version:defaults.version} : {})};
      if (photos?.files.length) { void photos.save(payload, form, error, submit, afterSave); return; }
      persist(form,error,submit,{
        path:editing ? "/api/records/" + encodeURIComponent(defaults.id) : "/api/records",
        method:editing ? "PUT" : "POST",
        options:{headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)},
        reload:async () => {
          try {
            await desk().refresh();
            const current = lookup(defaults.id);
            if (!current) { modal.close(); desk().notice("This record is no longer available."); return; }
            if (isArchived(current)) openRecord(current.id);
            else recordForm(kind,current,true);
          } catch { showError(error, "Could not load the current version. Try again."); }
        }
      }, afterSave);
    });
  }

  function newRecord(kind, defaults = {}) {
    recordForm(kind, defaults, false);
  }

  function chooseEvidenceRecord() {
    start("", "Add evidence", true);
    const eligible = records().filter(record => !isArchived(record));
    if (!eligible.length) {
      main.append(n("p", "ed-copy", "Create a broker profile, compliance case, or follow-up to attach evidence to it."));
      foot(button("Cancel", () => modal.close()), button("Create record", newMenu, "primary", "plus"));
      return;
    }
    const {form} = formSetup();
    const fields = n("div", "ed-fields");
    form.append(fields);
    const selector = field(fields, "Choose a record", "recordId", "", {
      wide: true, required: true, choices: [["", "Select a record"]]
    });
    for (const [kind, label] of [["broker","Broker profiles"],["compliance","Compliance cases"],["task","Follow-ups"]]) {
      const subset = eligible.filter(record => record.kind === kind).sort((a,b) => a.title.localeCompare(b.title));
      if (!subset.length) continue;
      const group = n("optgroup");
      group.label = label;
      for (const record of subset) {
        const option = n("option", "", record.title);
        option.value = record.id;
        group.append(option);
      }
      selector.append(group);
    }
    addFooter(form, () => modal.close(), "Continue");
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (selector.value) newEvidence(selector.value);
    });
  }

  function newEvidence(recordId, openPicker = false) {
    if (!recordId) { chooseEvidenceRecord(); return; }
    const record = lookup(recordId);
    if (!record) { desk().notice("Open a record to add evidence."); return; }
    start(record.title, "Add evidence", true);
    const {form,error} = formSetup();
    const types = n("fieldset", "ed-types");
    types.append(n("legend", "ed-field-legend", "Evidence type"));
    const switcher = n("div", "ed-type-choices");
    const fields = n("div", "ed-fields");
    let current = "file";
    const dynamic = n("div", "ed-fields");
    const detailGroup = n("div", "ed-fields");
    const radios = [];
    const help = n("p", "ed-type-help");
    const title = field(fields,"Title","title","",{wide:true,maxLength:300,placeholder:"e.g. Carrier relations response"});
    const details = field(detailGroup,"Notes","details","",{type:"textarea",wide:true,rows:3});
    let selectedFile;
    const file = field(dynamic, "File or photo", "file", "", {type:"file",wide:true,hint:"Choose or drop one file, or paste a screenshot. Up to 15 MB."});
    const fileWrap = file.parentElement;
    fileWrap.classList.add("ed-file-drop");
    const selection = n("p", "ed-file-selection");
    selection.setAttribute("role", "status");
    const preview = n("img", "ed-file-preview");
    preview.alt = "Selected image preview";
    preview.hidden = true;
    fileWrap.append(selection, preview);
    const url = field(dynamic, "Evidence URL", "url", "", {type:"url",wide:true,placeholder:"https://"});
    const urlWrap = url.parentElement;
    function selectFiles(files) {
      if (locked) return;
      const previousName = selectedFile?.name;
      const candidate = files[0];
      const issue = files.length > 1 ? "Choose one attachment at a time."
        : !candidate?.size ? "Choose a photo or file that contains data."
        : candidate.size > 15 * 1024 * 1024 ? "Choose a file up to 15 MB." : "";
      selectedFile = issue ? null : candidate;
      if (!title.value || title.value === previousName) title.value = selectedFile?.name || "";
      preview.hidden = true;
      preview.removeAttribute("src");
      clearEvidencePreview();
      selection.textContent = selectedFile ? "Selected: " + selectedFile.name : "";
      if (issue) {
        file.value = "";
        showError(error, issue);
        return;
      }
      error.hidden = true;
      if (files !== file.files) file.files = files;
      if (["image/png","image/jpeg","image/webp","image/gif"].includes(selectedFile.type)) {
        evidencePreviewUrl = URL.createObjectURL(selectedFile);
        preview.src = evidencePreviewUrl;
        preview.hidden = false;
      }
    }
    preview.addEventListener("error", () => { preview.hidden = true; });
    file.addEventListener("change", () => selectFiles(file.files));
    frame.addEventListener("dragover", event => {
      if (current !== "file" || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = locked ? "none" : "copy";
    });
    frame.addEventListener("drop", event => {
      if (current !== "file" || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      selectFiles(event.dataTransfer.files);
    });
    frame.addEventListener("paste", event => {
      if (current !== "file" || !event.clipboardData?.files.length) return;
      event.preventDefault();
      selectFiles(event.clipboardData.files);
    });
    function pick(type) {
      current = type;
      fileWrap.hidden = type !== "file";
      file.disabled = type !== "file";
      urlWrap.hidden = type !== "link";
      url.disabled = type !== "link";
      url.required = type === "link";
      title.required = type !== "file";
      details.required = type === "note";
      help.textContent = {file:"Attach a photo, screenshot, email, or document.",link:"Save a link to a broker email, thread, or other supporting record.",note:"Record who you spoke with, when, and what they confirmed."}[type];
      detailGroup.querySelector("label").textContent = type === "note" ? "Call or internal note" : "Notes";
      radios.forEach(([key, radio]) => { radio.checked = key === type; });
    }
    for (const [key,label,glyph] of [["file","File","upload"],["link","Link","link"],["note","Note","note"]]) {
      const labelEl = n("label", "ed-type");
      const radio = n("input");
      radio.type = "radio";
      radio.name = "evidenceKind";
      radio.value = key;
      const txt = n("span");
      txt.append(icon(glyph,16),document.createTextNode(label));
      labelEl.append(radio,txt);
      radios.push([key,radio]);
      radio.addEventListener("change", () => { if (radio.checked) pick(key); });
      switcher.append(labelEl);
    }
    types.append(switcher,help);
    form.append(types,fields,dynamic,detailGroup);
    pick("file");
    const submit = addFooter(form, () => openRecord(recordId), "Save evidence");
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (locked) return;
      if (current === "file" && !selectedFile) { showError(error,"Choose a file or photo first."); return; }
      const name = title.value.trim() || (current === "file" ? selectedFile.name : "");
      if (!name) { showError(error,"Enter an evidence title."); return; }
      let options;
      if (current === "file") {
        options = {body:evidenceFileBody(recordId, name, details.value.trim(), selectedFile)};
      } else {
        if (current === "link" && !urlOf(url.value.trim())) { showError(error,"Enter a full evidence URL beginning with https:// or http://."); return; }
        if (current === "note" && !details.value.trim()) { showError(error,"Enter the note you want to save."); return; }
        options = {headers:{"Content-Type":"application/json"},body:JSON.stringify({recordId,title:name,type:current,url:current === "link" ? url.value.trim() : "",details:details.value.trim()})};
      }
      persist(form,error,submit,{path:"/api/evidence",method:"POST",options},() => {
        desk().notice("Evidence added.");
        openRecord(recordId);
      });
    });
    if (openPicker) file.click();
  }

  window.DeskEditor = {openRecord, openBrokerFollowUps, refreshBrokerFollowUps, renderBrokerPage, newRecord, newEvidence, newMenu, confirmComplianceArchive, evidenceFileLink};
})();
