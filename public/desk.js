(() => {
  "use strict";
  const root = document.getElementById("desk");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "true";
  const views = {
    overview: ["Overview", "overview"], tasks: ["Follow-ups", "task"], compliance: ["Compliance register", "compliance"],
    brokers: ["Broker portfolios", "broker"], evidence: ["Evidence library", "evidence"]
  };
  const kinds = {broker:"Broker", compliance:"Compliance", task:"Follow-up"};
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
  window.Desk={state,refresh,notice:note,openBrokerPage};
  async function refresh() {
    const seq=++requestSequence;
    try {
      const response=await fetch("/api/workspace",{cache:"no-store"});
      if(!response.ok) throw Error(response.status===401?"Sign in to access this private workspace.":"The workspace could not load. Please try again.");
      const data=await response.json();
      if(seq!==requestSequence)return;
      state.records=data.records;state.evidence=data.evidence; loaded=true;loadError="";render();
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
  const brand=el("a","brand");brand.href="/#overview";brand.setAttribute("aria-label","Fils Auto Shipping overview");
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
  const currentLabel=el("strong","","Overview");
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

  function taskRow(r, displayTitle) {
    const wrap=el("div","task-row");
    const done=r.status==="Done";const check=actionIcon("check-task"+(done?" checked":""),(done?"Reopen ":"Complete ")+displayTitle,async()=>{
      check.disabled=true;
      try{const res=await fetch("/api/records/"+encodeURIComponent(r.id),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({...r,status:done?"Open":"Done"})});
        if(!res.ok){const msg=await res.json();if(res.status===409)await refresh();throw Error(msg.error||"Could not update the follow-up.");}await refresh();note(done?"Follow-up reopened.":"Follow-up completed.");}
      catch(e){note(e.message);check.disabled=false;}
    },"check");check.setAttribute("aria-pressed",String(done));
    const body=el("button","task-body");body.onclick=()=>open(r.id);
    const title=el("strong","",displayTitle);const meta=el("span","meta");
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
    if(!done&&isUrgent(r))wrap.append(badge("High","priority-high"));else if(done)wrap.append(badge("Done","green"));
    return wrap;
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
    const b=brokerLink(r,"broker-row");const info=el("span","row-info");info.append(el("strong","",r.title),labelIc("proof-meta "+(needsProof(r)?"missing":""),hasProof(r.id)?"clip":"alert",hasProof(r.id)?"Proof on file":needsProof(r)?"Proof needed":"No proof attached"));
    info.append(brokerSchedule(r, followUp));
    b.append(brokerMark(r),info,brokerPortfolioBadge(r));return b;
  }
  function requirementCard(record) {
    const card = el("button", "result-row");
    card.type = "button";
    card.onclick = () => open(record.id);
    const info = el("span", "row-info");
    const date = record.dueDate ? "Due " + due(record) : "Unscheduled";
    info.append(el("strong", "", record.title), el("span", "meta", (record.category || "General") + " · " + date));
    card.append(info, badge(record.status, tone(record.status)));
    return card;
  }
  function registerTable(list){
    if(!list.length)return noRows("No compliance items match this view.");
    const wrap=el("div","table-scroll");const tab=el("table","register-table");const thead=el("thead");const tr=el("tr");
    ["Requirement","Category","Due date","Status"].forEach(label=>tr.append(el("th","",label)));thead.append(tr);tab.append(thead);
    const body=el("tbody");for(const r of list){
      const row=el("tr","click-row");const title=el("td");title.append(button("record-link",r.title,()=>open(r.id),"document"));
      const status=el("td");status.append(badge(r.status,tone(r.status)));row.append(title,el("td","category",r.category||"General"),el("td","date",due(r)||"Unscheduled"),status);
      row.onclick=e=>{if(!e.target.closest("button"))open(r.id);};body.append(row);
    }tab.append(body);wrap.append(tab);return wrap;
  }
  const sortedComp=(archived=false)=>records("compliance").filter(r=>Boolean(r.archivedAt)===archived).sort((a,b)=> {
    const priority = {High:0, Normal:1, Low:2};
    return (priority[a.priority]-priority[b.priority]) ||
      (a.dueDate||"9999").localeCompare(b.dueDate||"9999") || a.title.localeCompare(b.title);
  });
  function dashboard(){
    const hero=el("section","hero");const text=el("div","hero-copy");
    const date=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"America/Chicago"}).format(new Date());
    text.append(labelIc("hero-date","calendar",date),el("h1","","Compliance overview"),el("p","","Your filings, broker accounts, and next steps in one place."));hero.append(text);content.append(hero);
    const allTasks=followUps().sort(taskSort);
    const tasks=allTasks.filter(r=>r.status!=="Done");
    const brokers=records("broker").sort((a,b)=>a.title.localeCompare(b.title));const comps=sortedComp();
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
    taskPanel.append(window.DeskBoard.renderFollowUps(allTasks, taskRow, "Overview follow-ups", undefined, mainFollowUpTitle));
    content.append(taskPanel);
    const split=el("div","split");
    const brokerPanel=panel("Broker portfolios","View all",()=>go("brokers"));const list=brokers.slice(0,4);const nextDates=nextBrokerFollowUps();list.forEach(r=>brokerPanel.append(brokerRow(r,nextDates.get(r.id))));if(!list.length)brokerPanel.append(noRows("Add a broker to start a portfolio."));
    const reg=panel("Compliance register","View all",()=>go("compliance"));reg.append(registerTable(comps.slice(0,4)));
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
  const brokerStageBadges = {
    wrong: ["Inactive", "hold", "inactive"],
    in_process: ["In process", "clock", "in-process"],
    done: ["Active", "check", "active"]
  };

  function brokerPortfolioBadge(broker) {
    const [status, iconName, style] = brokerStageBadges[window.DeskBoard.stageOf(broker)];
    return labelIc("directory-status " + style, iconName, status);
  }

  function brokerCard(broker, followUp) {
    const card = brokerLink(broker, "broker-card");
    const top = el("div", "broker-card-top");
    const badges = el("span", "directory-badges");
    badges.append(brokerPortfolioBadge(broker));
    if (broker.waitingSince) badges.append(labelIc("directory-status waiting", "phone", "Called and waiting"));
    top.append(brokerMark(broker), badges);

    const title = el("h2", "card-title", broker.title);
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

  function brokerDirectory(params) {
    if (params.get("f") === "hold") {
      params.set("f", "in_process");
      history.replaceState(null, "", location.pathname + location.search + "#brokers?" + params);
    }
    const requested = params.get("f");
    const filter = brokerFilters.has(requested) ? requested : "all";
    const boardView = params.get("layout") === "board";
    const brokers = records("broker").sort((a, b) => a.title.localeCompare(b.title));
    const groups = new Map();
    for (const [key] of brokerFilters) {
      groups.set(key, key === "all" ? brokers : brokers.filter(broker => matchesBrokerFilter(broker, key)));
    }
    const titles = {all: "All brokers", active: "Active brokers", inactive: "Inactive brokers", in_process: "Brokers in process"};
    pageTitle(boardView ? "Broker status board" : titles[filter], "", "Add broker", () => newRecord("broker"));

    const toolbar = el("div", "directory-toolbar");
    const tabs = el("nav", "filterbar broker-filter-tabs");
    tabs.setAttribute("aria-label", "Broker views");
    for (const [key, name] of brokerFilters) {
      const selected = filter === key;
      const tab = el("a", "tab-btn" + (selected ? " selected" : ""));
      tab.href = "/#brokers?f=" + key;
      if (selected && !boardView) tab.setAttribute("aria-current", "page");
      tab.append(el("span", "", name), el("span", "directory-count", String(groups.get(key).length)));
      tabs.append(tab);
    }
    const layoutLink = el("a", "directory-layout-link");
    layoutLink.href = "/#brokers?f=" + filter + (boardView ? "" : "&layout=board");
    layoutLink.append(icon(boardView ? "list" : "overview"), el("span", "", boardView ? "Directory view" : "Board view"));
    toolbar.append(tabs, layoutLink);
    content.append(toolbar);

    const list = groups.get(filter);
    const nextDates = nextBrokerFollowUps();
    const renderCard = broker => brokerCard(broker, nextDates.get(broker.id));
    if (boardView) {
      content.append(window.DeskBoard.render(list, renderCard, "Broker portfolios"));
    } else if (list.length) {
      const grid = el("section", "broker-directory-grid");
      grid.setAttribute("aria-label", titles[filter]);
      for (const broker of list) grid.append(renderCard(broker));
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
          const row=button("result-row",mainFollowUpTitle(task),()=>open(task.id),"task");
          box.append(row);
        }
        if(!removed.length)box.append(noRows("Trash is empty."));
        content.append(box);return;
      }
      const tasks=followUps().filter(r=>f==="open"?r.status!=="Done":f==="done"?r.status==="Done":f==="high"?r.status!=="Done"&&isUrgent(r):true).sort(taskSort);
      content.append(window.DeskBoard.renderFollowUps(tasks, taskRow, "Follow-ups", undefined, mainFollowUpTitle));return;
    }
    if(view==="compliance"){
      pageTitle("Compliance register","Carrier and brokerage requirements, filing evidence, and due dates.","Add requirement",()=>newRecord("compliance"));
      content.append(filterbar(view,[["all","All items"],["urgent","High priority"],["due","Due within 30 days"],["review","Needs review"],["progress","In progress"],["complete","Complete"],["archived","Archived"]],f));
      const statusMap={review:"Needs review",progress:"In progress",complete:"Complete"};const today=todayInFL();
      const end=new Date(today+"T12:00:00Z");end.setUTCDate(end.getUTCDate()+30);
      const horizon=end.toISOString().slice(0,10);
      const archived=f==="archived";
      const filtered=sortedComp(archived).filter(r=>{
        if(f==="urgent"||f==="due"){
          if(["Complete","Not applicable"].includes(r.status))return false;
          return f==="urgent"?isUrgent(r):r.dueDate&&r.dueDate<=horizon;
        }
        return !statusMap[f]||r.status===statusMap[f];
      });if(f==="due")filtered.sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
      const ids=filtered.map(r=>r.id);
      const canManage=ids.length>0&&(f==="all"||archived);
      const box=canManage
        ? panel(ids.length+(ids.length===1?" requirement":" requirements"),archived?"Restore all":"Archive all",()=>window.DeskEditor.confirmComplianceArchive(ids,!archived))
        : el("section","panel");
      if(archived)box.append(ids.length ? registerTable(filtered) : noRows("No archived requirements."));
      else {
        if(f==="all"&&!ids.length)box.append(noRows("Your compliance register is empty."));
        box.append(window.DeskBoard.render(filtered, requirementCard, "Compliance requirements"));
      }
      content.append(box);return;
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
    const found=state.records.filter(r=>!r.archivedAt&&match(r.title,r.category,r.details,r.status,window.DeskBoard.statusLabel(r.kind,r.status),r.nextAction,r.contact));const evidence=state.evidence.filter(e=>{
      const parent=byId(e.recordId);
      return !(parent?.kind==="task"&&parent.archivedAt)&&match(e.title,e.details);
    });
    const box=panel("Matching records");
    if(!found.length)box.append(noRows("No matching records."));
    box.append(window.DeskBoard.render(found,r=>{
      const b=r.kind==="broker"?brokerLink(r,"result-row"):el("button","result-row");
      if(r.kind!=="broker")b.onclick=()=>open(r.id);
      const t=el("span","row-info");t.append(el("strong","",r.title),el("span","meta",kinds[r.kind]+" · "+window.DeskBoard.statusLabel(r.kind,r.status)));b.append(boxIcon(({broker:"broker",task:"task",compliance:"compliance"})[r.kind],"blue"),t);return b;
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
