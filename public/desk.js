(() => {
  "use strict";
  const root = document.getElementById("desk");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "true";
  const views = {
    overview: ["Main", "overview"], tasks: ["Follow-ups", "task"], brokers: ["Broker portfolios", "broker"],
    compliance: ["Compliance register", "compliance"], evidence: ["Evidence library", "evidence"]
  };
  const kinds = {broker:"Broker", compliance:"Case", task:"Follow-up"};
  const state = {records:[],evidence:[]};
  let loaded = false, loadError = "", requestSequence = 0, toastTimer = 0, menuOpen = false;
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const icon = (name) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg","svg");
    for (const [key,v] of Object.entries({"class":"ico",width:"20",height:"20",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"})) node.setAttribute(key,v);
    const use = document.createElementNS(node.namespaceURI,"use"); use.setAttribute("href","/icons.svg#"+name); node.append(use);
    return node;
  };
  function button(cls,label,fn,ic) {
    const b=el("button",cls);b.type="button";if(ic)b.append(icon(ic));if(label)b.append(el("span","",label));b.onclick=fn;return b;
  }
  function actionIcon(cls, title, fn, name) {
    const b = button(cls,"",fn,name); b.setAttribute("aria-label",title);b.title=title;return b;
  }
  function labelIc(cls,name,label) {const s=el("span",cls);s.append(icon(name),el("span","",label));return s;}
  function boxIcon(name, color) {const s=el("span","icon-box "+color);s.append(icon(name));return s;}
  function note(msg) {toast.textContent=msg;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,4200);}
  window.Desk={state,refresh,notice:note,openBrokerPage,groupTaskRow: (record, title) => taskRow(record, title, true)};
  async function refresh() {
    const seq=++requestSequence;
    try {
      const response=await fetch("/api/workspace",{cache:"no-store"});
      if(!response.ok) throw Error(response.status===401?"Sign in to access this private workspace.":"The workspace could not load. Please try again.");
      const data=await response.json();
      if(seq!==requestSequence)return;
      state.records=data.records;state.evidence=data.evidence; loaded=true;loadError="";render();
      window.DeskEditor.refreshBrokerFollowUps?.();
    } catch(e) {
      if(seq!==requestSequence)return;
      loadError=e.message||"The workspace could not load.";render();
      if(loaded)note(loadError);
      throw e;
    }
  }
  function brokerUrl(id) {
    return "/?broker=" + encodeURIComponent(id);
  }
  function brokerLink(record, className) {
    const link = el("a", className);
    link.href = brokerUrl(record.id);
    return link;
  }
  function openBrokerPage(id) {
    const url = brokerUrl(id);
    if (new URLSearchParams(location.search).get("broker") === id) {
      if (location.pathname + location.search + location.hash !== url) history.replaceState(null, "", url);
      render();
      return;
    }
    location.assign(url);
  }
  function current() {
    const page = new URLSearchParams(location.search);
    if (page.has("broker")) return {view:"broker", param:page};
    const [key,query]=(location.hash.slice(1)||"overview").split("?");
    return {view:(views[key]||key==="search")?key:"overview",param:new URLSearchParams(query||"")};
  }
  function go(view, params={}) {
    const p=new URLSearchParams(Object.entries(params).filter(([,v])=>v));
    const hash=view+(p.size?"?"+p:"");
    closeNav();
    if (current().view === "broker") location.assign("/#" + hash);
    else location.hash = hash;
  }
  const byId=id=>state.records.find(r=>r.id===id);
  const records=kind=>state.records.filter(r=>r.kind===kind);
  const followUps=(trashed=false)=>records("task").filter(r=>Boolean(r.archivedAt)===trashed);
  const proofList=id=>state.evidence.filter(e=>e.recordId===id);
  const hasProof=id=>proofList(id).some(e=>e.type==="link"||e.type==="file");
  const needsProof=r=>r.kind==="broker"&&["On hold","In review"].includes(r.status)&&!hasProof(r.id);
  function matchesBrokerFilter(broker, filter) {
    switch (filter) {
      case "active": return window.DeskBoard.stageOf(broker) === "done";
      case "inactive": return window.DeskBoard.stageOf(broker) === "wrong";
      case "in_process": return window.DeskBoard.stageOf(broker) === "in_process";
      default: return true;
    }
  }
  function todayInFL(){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
  function due(r){if(!r.dueDate)return "";return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(r.dueDate+"T12:00:00Z"));}
  function isUrgent(r){return r.priority==="High"||(r.dueDate&&r.dueDate<=todayInFL());}
  function taskSort(a,b){return (a.status==="Done")-(b.status==="Done")||Number(isUrgent(b))-Number(isUrgent(a))||(a.dueDate||"9999").localeCompare(b.dueDate||"9999")||a.title.localeCompare(b.title);}
  const open=id=>window.DeskEditor.openRecord(id);
  const newRecord=(kind)=>window.DeskEditor.newRecord(kind);
  function badge(text,cls){const x=el("span","pill "+cls,text);return x;}
  function tone(s){return ({"On hold":"amber","In review":"blue","Active":"green","Complete":"green","Done":"green","Needs review":"amber","In progress":"blue","Not applicable":"gray","Closed":"gray","Open":"blue"})[s]||"gray";}
  function brokerMark(r){
    const m=el("span","broker-mark");
    const initials = r.title.split(/\s+/).map(x => x[0]).slice(0,2).join("").toUpperCase();
    m.classList.add("custom");m.textContent=initials;return m;
  }
  const nav=el("aside","rail");nav.setAttribute("aria-label","Workspace navigation");
  const brand=el("a","brand");brand.href="/#overview";brand.setAttribute("aria-label","Fils Auto Shipping main page");
  const logo=el("img","brand-art");logo.src="/favicon.svg";logo.alt="";
  const brandText=el("span","brand-type");brandText.append(el("b","","FILS"),el("span","","AUTO SHIPPING"));brand.append(logo,brandText);
  nav.append(brand,el("p","nav-caption","WORKSPACE"));
  const navList=el("nav","nav-items");const navButtons={};
  for(const [key,[name,ic]] of Object.entries(views)){
    const b=button("nav-item",key==="compliance"?"Compliance":name,()=>go(key),ic);navButtons[key]=b;navList.append(b);
  }
  nav.append(navList);
  const railFoot=el("div","rail-foot");const avatar=el("div","avatar","FA");const footText=el("div","rail-user");footText.append(el("b","","Fils Auto Shipping"),el("span","","Pensacola, Florida"));
  const identity=el("div","identity");identity.append(avatar,footText);
  railFoot.append(labelIc("private-label","lock","Private workspace"),identity);nav.append(railFoot);
  const scrim=button("nav-scrim","",closeNav);scrim.setAttribute("aria-label","Close navigation");scrim.hidden=true;
  const main=el("div","worksurface");
  const top=el("header","topbar");
  const crumbs=el("div","crumbs");const mobile=actionIcon("mobile-nav","Open navigation",()=>{menuOpen=true;nav.classList.add("visible");scrim.hidden=false;mobile.setAttribute("aria-expanded","true");},"menu");
  mobile.setAttribute("aria-expanded","false");
  const currentLabel=el("strong","","Main");
  const brokerCrumb=el("a","broker-crumb","Broker portfolios");
  brokerCrumb.href="/#brokers";
  const brokerSlash=el("span","slash","/");
  crumbs.append(mobile,icon("home"),el("span","workspace-crumb","Workspace"),el("span","slash","/"),brokerCrumb,brokerSlash,currentLabel);
  const control=el("div","top-actions");const searchForm=el("form","workspace-search");searchForm.setAttribute("role","search");
  const search=el("input","");search.type="search";search.placeholder="Search workspace";search.setAttribute("aria-label","Search workspace");
  searchForm.append(icon("search"),search,el("kbd","","/"));searchForm.onsubmit=e=>{e.preventDefault();if(search.value.trim())go("search",{q:search.value.trim()});};
  control.append(searchForm,button("primary-btn","Add new",()=>window.DeskEditor.newMenu(),"plus"));
  top.append(crumbs,control);
  const content=el("main","main-content");content.id="main-content";
  const toast=el("div","desk-toast");toast.hidden=true;toast.setAttribute("role","status");
  main.append(top,content);const skip=el("a","skip","Skip to content");skip.href="#main-content";content.tabIndex=-1;skip.onclick=e=>{e.preventDefault();content.focus();};
  root.replaceChildren(skip,nav,scrim,main,toast);
  function closeNav(){if(!menuOpen)return;menuOpen=false;nav.classList.remove("visible");scrim.hidden=true;mobile.setAttribute("aria-expanded","false");}
  document.addEventListener("keydown",e=>{if(e.key==="Escape")closeNav();if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!document.querySelector("dialog[open]")&&!["INPUT","SELECT","TEXTAREA"].includes(document.activeElement.tagName)){e.preventDefault();search.focus();}});
  function statsCard(title,count,caption,ic,color,onClick){
    const b=el("button","stat");b.onclick=onClick;
    const top=el("div","stat-top");top.append(boxIcon(ic,color),el("span","stat-label",title));
    b.append(top,el("strong","stat-value",String(count)),el("span","stat-caption",caption));return b;
  }
  function panel(title,action,handler){
    const box=el("section","panel");const head=el("div","panel-head");head.append(el("h2","",title));if(action)head.append(button("text-btn",action,handler));box.append(head);return box;
  }
  function noRows(message){return el("p","empty",message);}
  function mainFollowUpTitle(task) {
    const parent = byId(task.parentId);
    if (parent?.kind !== "broker") return "No brokerage linked · " + task.title;

    const broker = parent.title.trim();
    const action = task.title.trim();
    const prefix = action.slice(0, broker.length);
    if (prefix.toLowerCase() === broker.toLowerCase()) {
      const rest = action.slice(broker.length).trimStart();
      if (!rest) return broker;
      const separator = /^(?:[·:|–—]\s*|-\s+)/u;
      if (separator.test(rest)) return broker + " · " + rest.replace(separator, "");
    }
    return broker + " · " + action;
  }

  function mainFollowUpHeading(task, displayTitle, tag = "strong") {
    const parent = byId(task.parentId);
    if (parent?.kind !== "broker") return el(tag, "", displayTitle);
    const name = parent.title.trim();
    const heading = el(tag);
    heading.append(el("span", "broker-name", name), displayTitle.slice(name.length));
    return heading;
  }

  function taskRow(r, displayTitle, inGroup = false) {
    const wrap=el("div","task-row");
    const done=r.status==="Done";const check=actionIcon("check-task"+(done?" checked":""),(done?"Reopen ":"Complete ")+displayTitle,async()=>{
      check.disabled=true;
      try{const res=await fetch("/api/records/"+encodeURIComponent(r.id),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({...r,status:done?"Open":"Done"})});
        if(!res.ok){const msg=await res.json();if(res.status===409)await refresh();throw Error(msg.error||"Could not update the follow-up.");}await refresh();note(done?"Follow-up reopened.":"Follow-up completed.");}
      catch(e){note(e.message);check.disabled=false;}
    },"check");check.setAttribute("aria-pressed",String(done));
    const body=el("button","task-body");body.onclick=()=>open(r.id);
    const title=inGroup ? el("strong","",displayTitle) : mainFollowUpHeading(r,displayTitle);const meta=el("span","meta");
    const parent=byId(r.parentId);
    const context=parent?.kind==="compliance" ? parent.title : r.category;
    if(context)meta.append(el("span","",context));
    if(r.dueDate){
      if(context)meta.append(el("span","dotsep","·"));
      meta.append(el("span",r.dueDate<todayInFL()&&!done?"late":"","Due "+due(r)));
    }
    body.append(title);
    if(context||r.dueDate)body.append(meta);
    wrap.append(check,body);
    if (inGroup) {
      const priority = r.priority || "Normal";
      wrap.append(badge(priority, priority === "High" ? "priority-high" : "gray"));
    } else if(!done&&isUrgent(r))wrap.append(badge("High","priority-high"));else if(done)wrap.append(badge("Done","green"));
    return wrap;
  }
  function brokerFollowUpCard(group) {
    const card = el("button", "broker-followups-card");
    card.type = "button";
    card.setAttribute("aria-haspopup", "dialog");
    const stageText = {wrong:"to do", in_process:"in progress", done:"done"}[group.workStage];
    const countText = group.tasks.length + " tasks " + stageText;
    card.setAttribute("aria-label", group.title + ", " + countText + ". View follow-ups");
    card.dataset.brokerId = group.brokerId;
    card.onclick = () => window.DeskEditor.openBrokerFollowUps(group.brokerId);
    const count = el("span", "followup-count" + (group.workStage !== "done" ? " outstanding" : ""), String(group.tasks.length));
    count.title = countText;
    card.append(el("strong", "broker-followups-name broker-name", group.title), count);
    const next = group.tasks[0];
    card.append(el("span", "broker-followups-action", next.title));
    if (next.dueDate) card.append(el("span", "broker-followups-date", "Due " + due(next)));
    card.append(el("span", "broker-followups-open", "View tasks"));
    return card;
  }

  function mainTaskBoard(visibleTasks, label) {
    const brokers = new Map(records("broker").map(broker => [broker.id, broker]));
    const groups = new Map();
    const cards = [];
    for (const task of visibleTasks) {
      const broker = brokers.get(task.parentId);
      if (!broker) {
        cards.push(task);
        continue;
      }
      const stage = window.DeskBoard.stageOf(task);
      const id = broker.id + ":" + stage;
      if (!groups.has(id)) {
        const group = {kind:"follow-up-group", id, title:broker.title, brokerId:broker.id, workStage:stage, tasks:[]};
        groups.set(id, group);
        cards.push(group);
      }
      groups.get(id).tasks.push(task);
    }
    const isTask = card => card.kind === "task";
    const visibleCards = cards.map(card => !isTask(card) && card.tasks.length === 1 ? card.tasks[0] : card);
    return window.DeskBoard.renderFollowUps(visibleCards,
      (card, title) => isTask(card) ? taskRow(card, title) : brokerFollowUpCard(card),
      label, undefined, card => isTask(card) ? mainFollowUpTitle(card) : card.title);
  }

  function nextBrokerFollowUps() {
    const earliest = new Map();
    for (const task of followUps()) {
      if (!task.parentId || !task.dueDate || !["Open", "In progress"].includes(task.status)) continue;
      const previous = earliest.get(task.parentId);
      if (!previous || task.dueDate < previous.dueDate) earliest.set(task.parentId, task);
    }
    return earliest;
  }
  function brokerSchedule(broker, followUp) {
    const schedule = el("span", "broker-schedule");
    schedule.append(icon("calendar"));
    const lines = el("span", "schedule-lines");
    const today = todayInFL();
    function dateLine(label, record) {
      const line = el("span", "schedule-line");
      const date = el("time", "", due(record));
      date.dateTime = record.dueDate;
      line.append(label + " · ", date);
      if (record.dueDate <= today) {
        const overdue = record.dueDate < today;
        line.append(el("span", overdue ? "schedule-overdue" : "schedule-today", overdue ? " · Overdue" : " · Today"));
      }
      lines.append(line);
    }
    if (followUp) dateLine("Follow-up", followUp);
    if (broker.dueDate && broker.dueDate !== followUp?.dueDate) dateLine("Review", broker);
    if (!followUp && !broker.dueDate) lines.append("No follow-up scheduled");
    schedule.append(lines);
    return schedule;
  }
  function brokerRow(r, followUp){
    const b=brokerLink(r,"broker-row");const info=el("span","row-info");info.append(el("strong","broker-name",r.title),labelIc("proof-meta "+(needsProof(r)?"missing":""),hasProof(r.id)?"clip":"alert",hasProof(r.id)?"Proof on file":needsProof(r)?"Proof needed":"No proof attached"));
    info.append(brokerSchedule(r, followUp));
    b.append(brokerMark(r),info,brokerPortfolioBadge(r));return b;
  }
  function caseOwner(record) {
    return record.caseScope === "driver" ? record.driverName : "Firm";
  }

  function caseIsOpen(record) {
    return record.status !== "Complete" && record.status !== "Not applicable";
  }

  function caseIsUrgent(record, today) {
    return caseIsOpen(record) && (record.priority === "High" || Boolean(record.dueDate && record.dueDate <= today));
  }

  function sortedCases(archived = false, today = todayInFL()) {
    return records("compliance").filter(record => Boolean(record.archivedAt) === archived).sort((a, b) =>
      Number(caseIsOpen(b)) - Number(caseIsOpen(a)) ||
      Number(caseIsUrgent(b, today)) - Number(caseIsUrgent(a, today)) ||
      (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
      a.title.localeCompare(b.title));
  }

  function caseRow(record, showOwner, today) {
    const row = el("button", "case-row");
    row.type = "button";
    row.onclick = () => open(record.id);
    const info = el("span", "case-row-info");
    info.append(el("strong", "", record.title));
    const meta = [showOwner ? caseOwner(record) : "", record.category].filter(Boolean);
    if (meta.length) info.append(el("span", "meta", meta.join(" · ")));
    if (record.nextAction) info.append(el("span", "case-next-action", "Next · " + record.nextAction));
    const summary = el("span", "case-row-summary");
    if (record.priority === "High" && caseIsOpen(record)) summary.append(badge("Urgent", "priority-high"));
    if (record.dueDate) {
      const overdue = caseIsOpen(record) && record.dueDate < today;
      const prefix = overdue ? "Overdue · " : "Due ";
      const date = el("time", overdue ? "case-due overdue" : "case-due", prefix + due(record));
      date.dateTime = record.dueDate;
      summary.append(date);
    }
    summary.append(badge(record.status, tone(record.status)));
    row.append(info, summary);
    return row;
  }

  function newCase(scope, driverName = "") {
    window.DeskEditor.newRecord("compliance", {caseScope: scope, driverName});
  }

  function caseAddButton(scope, name) {
    const label = name ? "Add case for " + name : scope === "driver" ? "Add driver case" : "Add firm case";
    return actionIcon("case-add", label, () => newCase(scope, name), "plus");
  }

  function caseGroup(heading, scope, list, today, allowAdd) {
    const section = el("section", "panel case-group");
    const header = el("div", "panel-head");
    header.append(el("h2", "", heading));
    if (allowAdd) header.append(caseAddButton(scope));
    section.append(header);
    if (!list.length) {
      section.append(noRows(scope === "driver" ? "No driver cases yet." : "No firm cases yet."));
    } else if (scope === "firm") {
      for (const record of list) section.append(caseRow(record, false, today));
    } else {
      const drivers = new Map();
      for (const record of list) {
        const name = record.driverName.trim();
        const key = name.replace(/\s+/g, " ").toLowerCase();
        if (!drivers.has(key)) drivers.set(key, {name, cases: []});
        drivers.get(key).cases.push(record);
      }
      for (const driver of [...drivers.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        const group = el("section", "driver-case-group");
        const head = el("div", "driver-case-head");
        head.append(el("h3", "", driver.name));
        if (allowAdd) head.append(caseAddButton("driver", driver.name));
        group.append(head);
        for (const record of driver.cases) group.append(caseRow(record, false, today));
        section.append(group);
      }
    }
    return section;
  }

  function complianceRegister(params) {
    const filter = params.get("f") || "all";
    const archived = filter === "archived";
    const boardView = !archived && params.get("layout") === "board";
    const today = todayInFL();
    const cases = sortedCases(archived, today);
    const statusFilters = {review:"Needs review", progress:"In progress", complete:"Complete"};
    const end = new Date(today + "T12:00:00Z");
    end.setUTCDate(end.getUTCDate() + 30);
    const horizon = end.toISOString().slice(0, 10);
    const list = cases.filter(record => {
      if (filter === "drivers") return record.caseScope === "driver";
      if (filter === "firm") return record.caseScope !== "driver";
      if (filter === "urgent") return caseIsUrgent(record, today);
      if (filter === "due") return caseIsOpen(record) && record.dueDate && record.dueDate <= horizon;
      return !Object.hasOwn(statusFilters, filter) || record.status === statusFilters[filter];
    });

    pageTitle("Compliance register", "", "New case", () => newCase(filter === "drivers" ? "driver" : "firm"));
    const toolbar = el("div", "directory-toolbar");
    toolbar.append(filterbar("compliance", [["all","All cases"],["drivers","Drivers"],["firm","Firm"],["urgent","Urgent"],["archived","Archived"]], filter));
    if (!archived) {
      const layout = el("a", "directory-layout-link");
      layout.href = "/#compliance?f=" + encodeURIComponent(filter) + (boardView ? "" : "&layout=board");
      layout.append(icon(boardView ? "list" : "overview"), el("span", "", boardView ? "Case list" : "Board view"));
      toolbar.append(layout);
    }
    content.append(toolbar);
    if (boardView) {
      const stages = new Map([["wrong","Needs review"],["in_process","In progress"],["done","Complete"]]);
      content.append(window.DeskBoard.render(list, record => caseRow(record, true, today), "Case progress", undefined, stages));
    } else if (list.length || ["all","drivers","firm"].includes(filter)) {
      const drivers = list.filter(record => record.caseScope === "driver");
      const firm = list.filter(record => record.caseScope !== "driver");
      if (drivers.length || filter === "all" || filter === "drivers") {
        content.append(caseGroup("Drivers", "driver", drivers, today, !archived));
      }
      if (firm.length || filter === "all" || filter === "firm") {
        content.append(caseGroup("Firm", "firm", firm, today, !archived));
      }
    } else {
      const message = archived ? "No archived cases." : filter === "urgent" ? "No urgent cases." : "No cases match this view.";
      content.append(noRows(message));
    }
    if (list.length && (filter === "all" || archived)) {
      const bulk = button("text-btn case-bulk", archived ? "Restore all cases" : "Archive all cases",
        () => window.DeskEditor.confirmComplianceArchive(list.map(record => record.id), !archived));
      content.append(bulk);
    }
  }

  function dashboard(){
    const hero=el("section","hero");const text=el("div","hero-copy");
    const date=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"America/Chicago"}).format(new Date());
    text.append(labelIc("hero-date","calendar",date),el("h1","","Problem Solver"),el("p","","Your filings, broker accounts, and next steps in one place."));hero.append(text);content.append(hero);
    const allTasks=followUps().sort(taskSort);
    const tasks=allTasks.filter(r=>r.status!=="Done");
    const brokers=records("broker").sort((a,b)=>a.title.localeCompare(b.title));const comps=sortedCases();
    const activeCount = brokers.filter(broker => matchesBrokerFilter(broker, "active")).length;
    const inactiveCount = brokers.filter(broker => matchesBrokerFilter(broker, "inactive")).length;
    const totalCaption = "of " + brokers.length + (brokers.length === 1 ? " broker portfolio" : " broker portfolios");
    const grid=el("div","metrics");
    grid.append(statsCard("Open follow-ups",tasks.length,tasks.filter(isUrgent).length+" high priority","task","orange",()=>go("tasks",{f:"open"})),
      statsCard("Active Brokers",activeCount,totalCaption,"broker","active-broker",()=>go("brokers",{f:"active"})),
      statsCard("Inactive Broker Portfolios",inactiveCount,totalCaption,"broker","inactive-broker",()=>go("brokers",{f:"inactive"})),
      statsCard("In process",brokers.filter(broker => matchesBrokerFilter(broker,"in_process")).length,totalCaption,"clock","blue",()=>go("brokers",{f:"in_process"})));
    content.append(grid);
    const taskPanel=panel("Follow-ups","View all",()=>go("tasks"));
    taskPanel.append(mainTaskBoard(allTasks, "Main follow-ups"));
    content.append(taskPanel);
    const split=el("div","split");
    const brokerPanel=panel("Broker portfolios","View all",()=>go("brokers"));const list=brokers.slice(0,4);const nextDates=nextBrokerFollowUps();list.forEach(r=>brokerPanel.append(brokerRow(r,nextDates.get(r.id))));if(!list.length)brokerPanel.append(noRows("Add a broker to start a portfolio."));
    const reg=panel("Compliance register","View all",()=>go("compliance"));
    const caseActions=el("div","case-panel-actions");
    const registerHead=reg.querySelector(".panel-head");
    caseActions.append(actionIcon("case-add","New case",()=>newCase("firm"),"plus"), registerHead.querySelector("button"));
    registerHead.append(caseActions);
    if(comps.length)for(const record of comps.slice(0,4))reg.append(caseRow(record,true,todayInFL()));
    else reg.append(noRows("No compliance cases yet."));
    split.append(brokerPanel,reg);content.append(split);
  }
  function pageTitle(name,intro,action,fn,ic="plus"){
    const row=el("div","page-title");const t=el("div","");t.append(el("h1","",name));if(intro)t.append(el("p","",intro));row.append(t);if(action)row.append(button("secondary-btn",action,fn,ic));content.append(row);
  }
  function filterbar(view,filters,active){
    const bar=el("div","filterbar");bar.setAttribute("aria-label","Filter records");for(const [key,label] of filters){
      const b=button("tab-btn"+(active===key?" selected":""),label,()=>go(view,{f:key}));b.setAttribute("aria-pressed",String(active===key));bar.append(b);
    }return bar;
  }
  const brokerFilters = new Map([
    ["all", "All brokers"], ["active", "Active"], ["inactive", "Inactive"], ["in_process", "In process"]
  ]);
  const brokerLayouts = new Map([
    ["names", "Names only"], ["medium", "Medium cards"], ["full", "Full cards"], ["board", "Board view"]
  ]);
  const brokerLayoutKey = "fils.broker-directory.layout";
  let preferredBrokerLayout = "full";
  try {
    const saved = localStorage.getItem(brokerLayoutKey);
    if (brokerLayouts.has(saved)) preferredBrokerLayout = saved;
  } catch { /* Keep the in-memory preference when browser storage is unavailable. */ }
  let focusBrokerLayout = false;
  const brokerStageBadges = {
    wrong: ["Inactive", "hold", "inactive"],
    in_process: ["In process", "clock", "in-process"],
    done: ["Active", "check", "active"]
  };

  function brokerPortfolioBadge(broker) {
    const [status, iconName, style] = brokerStageBadges[window.DeskBoard.stageOf(broker)];
    return labelIc("directory-status " + style, iconName, status);
  }

  function brokerNameWithStatus(broker, node) {
    const [status, , style] = brokerStageBadges[window.DeskBoard.stageOf(broker)];
    const dot = el("span", "broker-status-dot " + style);
    dot.title = status;
    dot.setAttribute("aria-hidden", "true");
    node.classList.add("broker-name-with-status");
    node.append(dot, el("span", "", broker.title));
    if (node.tagName === "A") node.setAttribute("aria-label", broker.title + ", " + status);
    return node;
  }

  function brokerCard(broker, followUp) {
    const card = brokerLink(broker, "broker-card");
    const top = el("div", "broker-card-top");
    const badges = el("span", "directory-badges");
    badges.append(brokerPortfolioBadge(broker));
    if (broker.waitingSince) badges.append(labelIc("directory-status waiting", "phone", "Called and waiting"));
    top.append(brokerMark(broker), badges);

    const title = brokerNameWithStatus(broker, el("h2", "card-title broker-name"));
    const description = el("p", "case-excerpt", broker.details.split("\n")[0]);
    const proofCount = proofList(broker.id).length;
    const proofLabel = hasProof(broker.id)
      ? proofCount + (proofCount === 1 ? " evidence item" : " evidence items")
      : needsProof(broker) ? "Proof needed" : "No proof attached";
    const footer = el("div", "card-foot");
    footer.append(labelIc("proof-meta" + (needsProof(broker) ? " missing" : ""), hasProof(broker.id) ? "clip" : "alert", proofLabel),
      el("span", "text-btn", "Open portfolio"));
    card.append(top, title);
    if (description.textContent) card.append(description);
    card.append(brokerSchedule(broker, followUp), footer);
    return card;
  }

  function compactBrokerCard(broker, followUp) {
    const card = brokerLink(broker, "compact-broker-card");
    const meta = el("div", "compact-broker-meta");
    meta.append(brokerPortfolioBadge(broker), labelIc("compact-broker-date", "calendar",
      followUp ? "Next follow-up · " + due(followUp) : "No follow-up scheduled"));
    card.append(brokerNameWithStatus(broker, el("h2", "broker-name")), meta);
    return card;
  }

  function brokerDirectory(params) {
    const originalParams = params.toString();
    if (params.get("f") === "hold") {
      params.set("f", "in_process");
    }
    const requested = params.get("f");
    const filter = brokerFilters.has(requested) ? requested : "all";
    const requestedLayout = params.get("layout");
    const layout = brokerLayouts.has(requestedLayout) ? requestedLayout : preferredBrokerLayout;
    if (layout !== preferredBrokerLayout) {
      preferredBrokerLayout = layout;
      try { localStorage.setItem(brokerLayoutKey, layout); } catch { /* The URL still retains the view. */ }
    }
    params.set("layout", layout);
    if (params.toString() !== originalParams) {
      history.replaceState(null, "", location.pathname + location.search + "#brokers?" + params);
    }
    const boardView = layout === "board";
    const brokers = records("broker").sort((a, b) => a.title.localeCompare(b.title));
    const groups = new Map();
    for (const [key] of brokerFilters) {
      groups.set(key, key === "all" ? brokers : brokers.filter(broker => matchesBrokerFilter(broker, key)));
    }
    const titles = {all: "All brokers", active: "Active brokers", inactive: "Inactive brokers", in_process: "Brokers in process"};
    pageTitle(boardView ? "Broker status board" : titles[filter], "", "Add broker", () => newRecord("broker"));

    const toolbar = el("div", "directory-toolbar");
    const tabs = el("nav", "filterbar broker-filter-tabs");
    tabs.setAttribute("aria-label", "Broker status filters");
    for (const [key, name] of brokerFilters) {
      const selected = filter === key;
      const tab = el("a", "tab-btn" + (selected ? " selected" : ""));
      tab.href = "/#brokers?f=" + key + "&layout=" + layout;
      if (selected) tab.setAttribute("aria-current", "page");
      tab.append(el("span", "", name), el("span", "directory-count", String(groups.get(key).length)));
      tabs.append(tab);
    }
    const viewControl = el("div", "broker-view-control");
    const viewLabel = el("label", "", "View");
    const picker = el("select");
    picker.id = "broker-directory-view";
    viewLabel.htmlFor = picker.id;
    for (const [key, label] of brokerLayouts) {
      const option = el("option", "", label);
      option.value = key;
      picker.append(option);
    }
    picker.value = layout;
    picker.addEventListener("change", () => {
      focusBrokerLayout = true;
      go("brokers", {f:filter, layout:picker.value});
    });
    viewControl.append(viewLabel, picker);
    toolbar.append(tabs, viewControl);
    content.append(toolbar);
    if (focusBrokerLayout) {
      focusBrokerLayout = false;
      picker.focus({preventScroll:true});
    }

    const list = groups.get(filter);
    const nextDates = nextBrokerFollowUps();
    const renderCard = broker => brokerCard(broker, nextDates.get(broker.id));
    if (boardView) {
      content.append(window.DeskBoard.render(list, renderCard, "Broker portfolios"));
    } else if (list.length) {
      const sectionClass = {names:"broker-name-list", medium:"compact-broker-grid", full:"broker-directory-grid"}[layout];
      const grid = el("section", sectionClass);
      grid.setAttribute("aria-label", titles[filter]);
      for (const broker of list) {
        if (layout === "names") {
          const link = brokerLink(broker, "broker-name-link broker-name");
          grid.append(brokerNameWithStatus(broker, link));
        } else if (layout === "medium") grid.append(compactBrokerCard(broker, nextDates.get(broker.id)));
        else grid.append(renderCard(broker));
      }
      content.append(grid);
    } else {
      const empty = {all: "No broker portfolios yet.", active: "No active brokers.", inactive: "No inactive brokers.", in_process: "No brokers are in process."};
      content.append(noRows(empty[filter]));
    }
  }

  function listView(view,p){
    const f=p.get("f")||"all";
    if(view==="brokers"){
      brokerDirectory(p);
      return;
    }
    if(view==="tasks"){
      pageTitle("Follow-ups","Calls, email checks, and filing actions for the team.","Add follow-up",()=>newRecord("task"));
      content.append(filterbar(view,[["all","All follow-ups"],["open","Open"],["high","High priority"],["done","Done"],["trash","Trash"]],f));
      if(f==="trash"){
        const box=panel("Trashed follow-ups");
        const removed=followUps(true).sort((a,b)=>b.archivedAt.localeCompare(a.archivedAt)||a.title.localeCompare(b.title));
        for(const task of removed){
          const row=button("result-row","",()=>open(task.id),"task");
          row.append(mainFollowUpHeading(task,mainFollowUpTitle(task),"span"));
          box.append(row);
        }
        if(!removed.length)box.append(noRows("Trash is empty."));
        content.append(box);return;
      }
      const tasks=followUps().filter(r=>f==="open"?r.status!=="Done":f==="done"?r.status==="Done":f==="high"?r.status!=="Done"&&isUrgent(r):true).sort(taskSort);
      content.append(mainTaskBoard(tasks, "Follow-ups"));return;
    }
    if(view==="compliance"){
      complianceRegister(p);
      return;
    }
    if(view==="evidence"){
      pageTitle("Evidence library","Screenshots, correspondence, documents, and call notes linked to each record.","Add evidence",()=>window.DeskEditor.newEvidence(""));
      content.append(filterbar(view,[["all","All evidence"],["file","Files"],["link","Links"],["note","Notes"]],f));
      const matches=state.evidence.filter(e=>f==="all"||e.type===f).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.title.localeCompare(b.title));
      const groups = new Map();
      const past = [];
      const available = new Map(state.records.map(record => [record.id, record]));
      for (const evidence of matches) {
        const record = available.get(evidence.recordId);
        if (!record || record.archivedAt) {
          past.push(evidence);
          continue;
        }
        if (!groups.has(record)) groups.set(record, []);
        groups.get(record).push(evidence);
      }
      const active = panel("Linked case progress");
      active.append(el("p", "evidence-board-hint", "Move a case to update its work stage. Its files and notes stay with it."));
      active.append(window.DeskBoard.render([...groups.keys()], record => {
        const card = el("div", "evidence-case");
        const title = record.kind === "broker" ? brokerLink(record, "item-link") : button("item-link", record.title, () => open(record.id));
        if (record.kind === "broker") title.textContent = record.title;
        card.append(title);
        for (const evidence of groups.get(record)) card.append(evidenceRow(evidence, true));
        return card;
      }, "Linked case progress"));
      content.append(active);
      if (past.length) {
        const history = panel("Evidence from archived or unavailable records");
        for (const evidence of past) history.append(evidenceRow(evidence));
        content.append(history);
      }
    }
  }
  function evidenceRow(e,grouped=false){
    const row=el("div","evidence-row");row.append(boxIcon(({file:"clip",link:"link",note:"note"})[e.type]||"document","blue"));
    const info=el("div","row-info");const record=byId(e.recordId);
    const fileLink=window.DeskEditor.evidenceFileLink(e,"item-link");
    if(fileLink)info.append(fileLink);
    else if(e.url&&(/^(https?:\/\/|\/api\/files\/)/i).test(e.url)){
      const a=el("a","item-link",e.title);a.href=e.url;a.target="_blank";a.rel="noopener noreferrer";info.append(a);
    }else info.append(button("item-link",e.title,()=>open(e.recordId)));
    if(grouped) {
      info.append(el("span","meta",({file:"File",link:"Link",note:"Note"})[e.type]||"Attachment"));
      row.append(info);
    }else{
      info.append(el("span","meta",record?.title||"Associated record"));row.append(info,button("text-btn","View record",()=>open(e.recordId)));
    }
    return row;
  }
  function searchView(p){
    const q=(p.get("q")||"").trim(); search.value=q;pageTitle("Search results",q?'Results for “'+q+'”':"Enter a word or broker name in the search field.");
    const match=(...values)=>q&&values.some(v=>String(v||"").toLowerCase().includes(q.toLowerCase()));
    const found=state.records.filter(r=>!r.archivedAt&&match(r.title,r.category,r.details,r.status,window.DeskBoard.statusLabel(r.kind,r.status),r.nextAction,r.contact,r.driverName));const evidence=state.evidence.filter(e=>{
      const parent=byId(e.recordId);
      return !(parent?.kind==="task"&&parent.archivedAt)&&match(e.title,e.details);
    });
    const box=panel("Matching records");
    if(!found.length)box.append(noRows("No matching records."));
    box.append(window.DeskBoard.render(found,r=>{
      const b=r.kind==="broker"?brokerLink(r,"result-row"):el("button","result-row");
      if(r.kind!=="broker")b.onclick=()=>open(r.id);
      const t=el("span","row-info");t.append(el("strong","",r.title),el("span","meta",(r.kind==="compliance"?caseOwner(r)+" case":kinds[r.kind])+" · "+window.DeskBoard.statusLabel(r.kind,r.status)));b.append(boxIcon(({broker:"broker",task:"task",compliance:"compliance"})[r.kind],"blue"),t);return b;
    }, "Search results"));
    content.append(box);
    if(evidence.length){const box=panel("Matching evidence");evidence.forEach(e=>box.append(evidenceRow(e)));content.append(box);}
  }
  function render(){
    const {view,param}=current();
    const isBrokerPage=view==="broker";
    const record=isBrokerPage?byId(param.get("broker")):null;
    const broker=record?.kind==="broker"?record:null;
    const label=isBrokerPage?(broker?.title||(loaded?"Portfolio unavailable":"Broker portfolio")):(views[view]?.[0]||"Search");
    brokerCrumb.hidden=brokerSlash.hidden=!isBrokerPage;
    currentLabel.textContent=label;
    currentLabel.classList.toggle("broker-name", Boolean(broker));
    currentLabel.title=label;
    document.title=label+" | Fils Compliance Desk";
    if(view!=="search")search.value="";
    const section=isBrokerPage?"brokers":view;
    Object.entries(navButtons).forEach(([k,b])=>{b.classList.toggle("active",k===section);if(k===section)b.setAttribute("aria-current",isBrokerPage?"location":"page");else b.removeAttribute("aria-current");});
    content.replaceChildren();
    if(!loaded){const b=el("section","load-state");b.append(el("h1","",loadError?"Workspace unavailable":"Compliance desk"),el("p","",loadError||"Loading your records…"));if(loadError)b.append(button("secondary-btn","Try again",()=>refresh().catch(()=>{}),"refresh"));content.append(b);return;}
    if(isBrokerPage){
      if(broker)window.DeskEditor.renderBrokerPage(content,broker,nextBrokerFollowUps().get(broker.id));
      else {
        const message=el("section","load-state");
        const back=el("a","secondary-btn","Back to broker portfolios");
        back.href="/#brokers";
        message.append(el("h1","","Portfolio unavailable"),el("p","","This link does not match a broker in your workspace."),back);
        content.append(message);
      }
    }else if(view==="overview")dashboard();else if(view==="search")searchView(param);else listView(view,param);
  }
  addEventListener("hashchange",()=>{render();window.scrollTo(0,0);});
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible"&&loaded&&!document.querySelector("dialog[open], .work-quick-add"))refresh().catch(()=>{});
  });
  render();refresh().catch(()=>{});
})();
