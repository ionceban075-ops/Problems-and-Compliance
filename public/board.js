(() => {
  "use strict";

  const recordStages = new Map([
    ["wrong", "Inactive"],
    ["in_process", "In process"],
    ["done", "Active"]
  ]);
  const followUpStages = new Map([
    ["wrong", "To do"],
    ["in_process", "In progress"],
    ["done", "Done"]
  ]);
  const pending = new Set();
  const needsRefresh = new WeakSet();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stageOf(record) {
    if (recordStages.has(record.workStage)) return record.workStage;
    if (record.kind === "broker" && record.status === "Closed") return "wrong";
    if (["In review", "In progress"].includes(record.status)) return "in_process";
    if (["Active", "Closed", "Complete", "Not applicable", "Done"].includes(record.status)) return "done";
    return "wrong";
  }

  function stageSelect(record, stages, className) {
    const select = element("select", className);
    for (const [value, name] of stages) {
      const option = element("option", "", name);
      option.value = value;
      select.append(option);
    }
    select.value = stageOf(record);
    return select;
  }

  async function saveGroupStage(group, stage) {
    const desk = window.Desk;
    if (group.tasks.some(task => needsRefresh.has(task))) {
      await desk.refresh();
      throw Error("Review the refreshed tasks before moving this group.");
    }
    const tasks = group.tasks.map(({id,version}) => ({id,version}));
    let confirmed = false;
    let rejection = "";
    try {
      const response = await fetch("/api/follow-ups/stage", {
        method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({brokerId:group.brokerId,fromStage:group.workStage,workStage:stage,tasks})
      });
      const result = await response.json().catch(() => ({}));
      confirmed = response.ok && result.changed === tasks.length;
      if (!response.ok && response.status < 500) rejection = result.error || "The group could not be moved.";
    } catch {
      // An interrupted response can arrive after the database committed.
    }
    try { await desk.refresh(); }
    catch {
      for (const task of group.tasks) needsRefresh.add(task);
      throw Error(confirmed ? "Tasks moved. Reload the workspace to see their new stage."
        : (rejection || "The move could not be confirmed.") + " Reload the workspace to check the tasks.");
    }
    if (rejection) throw Error(rejection);
    if (!confirmed) {
      const current = new Map((desk.state?.records || []).map(record => [record.id, record]));
      const allAtDestination = tasks.every(({id}) => {
        const task = current.get(id);
        return task && !task.archivedAt && task.parentId === group.brokerId && stageOf(task) === stage;
      });
      if (!allAtDestination) throw Error("The move could not be confirmed. Review the refreshed tasks before trying again.");
    }
  }

  async function saveStage(record, stage) {
    const desk = window.Desk;
    const response = await fetch("/api/records/" + encodeURIComponent(record.id) + "/stage", {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({kind: record.kind, workStage: stage, version: record.version})
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 409) await desk.refresh();
      throw Error(result.error || "The status could not be saved.");
    }
    Object.assign(record, result.record);
    try {
      await desk.refresh();
    } catch {
      throw Error("Status saved. Reload the workspace to see the update.");
    }
  }

  function brokerStatusControl(record) {
    const control = element("div", "portfolio-status");
    const label = element("label", "", "Portfolio status");
    const picker = element("span", "portfolio-status-picker");
    const select = stageSelect(record, recordStages, "portfolio-status-select");
    select.id = "portfolio-status-" + record.id;
    label.htmlFor = select.id;
    picker.dataset.stage = select.value;
    select.disabled = Boolean(record.archivedAt);
    picker.append(select);
    control.append(label, picker);

    select.addEventListener("change", async () => {
      const stage = select.value;
      if (select.disabled || stage === stageOf(record)) return;
      const hadFocus = document.activeElement === select;
      select.disabled = true;
      control.setAttribute("aria-busy", "true");
      try {
        await saveStage(record, stage);
        window.Desk.notice("Portfolio set to " + recordStages.get(stage) + ".");
      } catch (error) {
        window.Desk.notice(error.message || "The portfolio status could not be saved.");
      } finally {
        select.value = stageOf(record);
        picker.dataset.stage = select.value;
        select.disabled = Boolean(record.archivedAt);
        control.removeAttribute("aria-busy");
        if (hadFocus && document.activeElement === document.body) {
          document.getElementById(select.id)?.focus({preventScroll: true});
        }
      }
    });
    return control;
  }

  function quickAdd(board, label, onAdd, stages) {
    const form = element("form", "work-quick-add");
    const input = element("input");
    input.type = "text";
    input.placeholder = "Follow-up title";
    input.required = true;
    input.maxLength = 240;
    const error = element("p", "work-quick-error");
    error.setAttribute("role", "alert");
    const actions = element("div", "work-quick-actions");
    const submit = element("button", "primary-btn", "Add");
    submit.type = "submit";
    const cancel = element("button", "secondary-btn", "Cancel");
    cancel.type = "button";
    actions.append(submit, cancel);
    form.append(input, error, actions);
    let trigger;
    let stage;

    function close() {
      form.remove();
      form.reset();
      error.textContent = "";
      trigger.setAttribute("aria-expanded", "false");
    }
    cancel.addEventListener("click", () => {
      close();
      trigger.focus();
    });
    form.addEventListener("keydown", event => {
      if (event.key === "Escape" && !submit.disabled) {
        event.preventDefault();
        cancel.click();
      }
    });
    input.addEventListener("input", () => {
      input.setCustomValidity("");
      error.textContent = "";
    });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const title = input.value.trim();
      if (!title || title.length > input.maxLength) {
        input.setCustomValidity("Enter a follow-up title of up to 240 characters.");
        input.reportValidity();
        return;
      }
      error.textContent = "";
      submit.disabled = cancel.disabled = input.disabled = true;
      submit.textContent = "Saving…";
      try {
        await onAdd(stage, title);
        close();
        if (document.activeElement === document.body || board.contains(document.activeElement)) {
          const current = Array.from(document.querySelectorAll(".work-board")).find(node => node.getAttribute("aria-label") === label);
          current?.querySelector('[data-stage="' + stage + '"] .work-lane-add')?.focus({preventScroll:true});
        }
      } catch (err) {
        error.textContent = err.message || "Could not add the follow-up. Try again.";
      } finally {
        submit.disabled = cancel.disabled = input.disabled = false;
        submit.textContent = "Add";
        if (form.isConnected && document.activeElement === document.body) input.focus();
      }
    });
    return (button, key) => {
      if (submit.disabled) return;
      trigger?.setAttribute("aria-expanded", "false");
      stage = key;
      trigger = button;
      trigger.setAttribute("aria-expanded", "true");
      input.setAttribute("aria-label", "Follow-up title for " + stages.get(stage));
      input.setCustomValidity("");
      error.textContent = "";
      trigger.parentElement.after(form);
      input.focus();
    };
  }

  function render(records, renderCard, label = "Work stages", onAdd, stages = recordStages, titleOf = record => record.title, canMove = () => true) {
    const board = element("div", "work-board");
    board.setAttribute("role", "group");
    board.setAttribute("aria-label", label);
    const openComposer = onAdd ? quickAdd(board, label, onAdd, stages) : null;
    const grid = element("div", "work-board-grid");
    board.append(grid);
    const byId = new Map();
    const lanes = new Map();
    let draggedCard = null;
    let suppressClick = "";

    for (const [key, name] of stages) {
      const lane = element("section", "work-lane");
      lane.dataset.stage = key;
      lane.setAttribute("aria-label", name);
      const header = element("div", "work-lane-head");
      const count = records.filter(record => stageOf(record) === key)
        .reduce((total,record) => total + (record.kind === "follow-up-group" ? record.tasks.length : 1), 0);
      const title = element("h3", "work-lane-title", name);
      title.tabIndex = -1;
      header.append(title, element("span", "work-lane-count", String(count)));
      if (openComposer) {
        const add = element("button", "work-lane-add", "+");
        add.type = "button";
        add.title = "Add follow-up to " + name;
        add.setAttribute("aria-label", add.title);
        add.setAttribute("aria-expanded", "false");
        add.addEventListener("click", () => openComposer(add, key));
        header.append(add);
      }
      const cards = element("div", "work-lane-cards");
      if (count === 0) cards.append(element("p", "work-lane-empty", "No items"));
      lane.append(header, cards);
      grid.append(lane);
      lanes.set(key, cards);
    }

    for (const record of records) {
      const card = element("div", "work-card");
      card.dataset.recordId = record.id;
      const group = record.kind === "follow-up-group";
      if (group || (record.kind === "task" && record.parentId)) card.dataset.parentId = group ? record.brokerId : record.parentId;
      card.draggable = canMove(record);
      const body = element("div", "work-card-content");
      const displayTitle = titleOf(record);
      body.append(renderCard(record, displayTitle));
      // Drag the account card, even when the pointer starts on its native link.
      body.querySelectorAll("a, img").forEach(child => { child.draggable = false; });
      card.append(body);
      lanes.get(stageOf(record)).append(card);
      if (!card.draggable) continue;
      byId.set(record.id, record);
      const controls = element("div", "work-card-controls");
      const grip = element("span", "work-card-grip");
      grip.setAttribute("aria-hidden", "true");
      grip.title = "Drag to another column";
      const move = element("label", "work-card-move");
      const moveText = group ? "Move all " + record.tasks.length + " tasks" : "Move";
      move.append(element("span", "", moveText));
      const select = stageSelect(record, stages, "work-stage-select");
      select.setAttribute("aria-label", (group ? moveText + " for " : "Move ") + displayTitle + " to a stage");
      move.append(select);
      controls.append(grip, move);
      card.append(controls);
    }

    async function moveRecord(card, stage, restoreFocus) {
      const record = byId.get(card.dataset.recordId);
      const select = card.querySelector(".work-stage-select");
      select.value = stageOf(record);
      const group = record.kind === "follow-up-group";
      const ids = group ? [record.id, ...record.tasks.map(task => task.id)] : [record.id];
      if (!stages.has(stage) || stage === stageOf(record) || ids.some(id => pending.has(id))) return;
      ids.forEach(id => pending.add(id));
      let focusStage = stageOf(record);
      card.setAttribute("aria-busy", "true");
      select.disabled = true;
      const desk = window.Desk;
      try {
        if (group) await saveGroupStage(record, stage);
        else await saveStage(record, stage);
        focusStage = stage;
        const subject = group ? record.tasks.length + " tasks for " + record.title : titleOf(record);
        desk.notice("Moved " + subject + " to " + stages.get(stage) + ".");
      } catch (err) {
        desk.notice(err.message || "The stage could not be saved. Try again.");
      } finally {
        ids.forEach(id => pending.delete(id));
        card.removeAttribute("aria-busy");
        select.disabled = false;
        select.value = stageOf(record);
        if (restoreFocus && (!document.activeElement || document.activeElement === document.body || card.contains(document.activeElement))) {
          // A refresh recreates the board, and some filters can hide the moved card.
          const currentBoard = Array.from(document.querySelectorAll(".work-board")).find(item => item.getAttribute("aria-label") === label);
          const lane = currentBoard?.querySelector('[data-stage="' + focusStage + '"]');
          const cards = lane ? Array.from(lane.querySelectorAll(".work-card")) : [];
          const targetCard = cards.find(item => item.dataset.recordId === record.id)
            || (card.dataset.parentId && cards.find(item => item.dataset.parentId === card.dataset.parentId &&
              (group || item.querySelector(".broker-followups-card"))));
          const target = targetCard?.querySelector("select") || lane?.querySelector(".work-lane-title");
          target?.focus({preventScroll: true});
        }
      }
    }

    board.addEventListener("change", event => {
      const select = event.target.closest(".work-stage-select");
      if (select) void moveRecord(select.closest(".work-card"), select.value, true);
    });
    function clearHover() {
      board.querySelectorAll(".work-lane-hover").forEach(lane => lane.classList.remove("work-lane-hover"));
    }
    board.addEventListener("dragstart", event => {
      const card = event.target.closest(".work-card");
      if (!card || !card.draggable || pending.has(card.dataset.recordId) || event.target.closest("select")) {
        event.preventDefault();
        return;
      }
      draggedCard = card;
      card.classList.add("work-card-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-desk-record", card.dataset.recordId);
    });
    board.addEventListener("dragover", event => {
      const lane = event.target.closest(".work-lane");
      if (!draggedCard || !lane) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (!lane.classList.contains("work-lane-hover")) {
        clearHover();
        lane.classList.add("work-lane-hover");
      }
    });
    board.addEventListener("dragleave", event => {
      const lane = event.target.closest(".work-lane");
      if (lane && !lane.contains(event.relatedTarget)) lane.classList.remove("work-lane-hover");
    });
    board.addEventListener("drop", event => {
      const lane = event.target.closest(".work-lane");
      if (!draggedCard || !lane) return;
      event.preventDefault();
      clearHover();
      void moveRecord(draggedCard, lane.dataset.stage, false);
    });
    board.addEventListener("dragend", () => {
      if (!draggedCard) return;
      const id = draggedCard.dataset.recordId;
      suppressClick = id;
      setTimeout(() => { if (suppressClick === id) suppressClick = ""; }, 0);
      clearHover();
      draggedCard.classList.remove("work-card-dragging");
      draggedCard = null;
    });
    board.addEventListener("click", event => {
      if (suppressClick && event.target.closest(".work-card")?.dataset.recordId === suppressClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    return board;
  }

  function renderFollowUps(records, renderCard, label, onAdd, titleOf, canMove) {
    return render(records, renderCard, label, onAdd, followUpStages, titleOf, canMove);
  }

  function statusLabel(kind, status) {
    if (kind === "broker" && status === "On hold") return "Restricted";
    return kind === "task" && status === "Open" ? followUpStages.get("wrong") : status;
  }

  window.DeskBoard = {render, renderFollowUps, stageOf, statusLabel, brokerStatusControl};
})();
