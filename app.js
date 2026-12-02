const STORAGE_KEY = "daylight-planner-v1";
const defaultData = {
  settings: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 30,
    sessionsUntilLongBreak: 4
  },
  tasks: [],
  focusSessions: 0,
  methodPlans: {
    pomodoro: { rounds: [] },
    frog: { priorities: [] },
    blocks: { blocks: [] },
    kanban: { tasks: [] },
    gtd: { inbox: [], next: [], waiting: [], someday: [] },
    rpm: { result: "", purpose: "", actions: [] }
  }
};
const settingRanges = {
  focusMinutes: 180,
  shortBreakMinutes: 60,
  longBreakMinutes: 120,
  sessionsUntilLongBreak: 12
};

const columnNames = {
  backlog: "Backlog",
  todo: "To do",
  progress: "In progress",
  done: "Done"
};
const taskStatuses = new Set(Object.keys(columnNames));
const kanbanStatuses = new Set(["backlog", "todo", "progress", "done"]);
const gtdBuckets = new Set(["inbox", "next", "waiting", "someday"]);
const pomodoroDurations = new Set([25, 45, 50]);
const blockDurations = new Set([15, 30, 45, 60, 90, 120]);
const modes = {
  focus: { label: "TIME TO FOCUS", button: "Start focus", setting: "focusMinutes" },
  short: { label: "A MOMENT TO RESET", button: "Start break", setting: "shortBreakMinutes" },
  long: { label: "A LONGER RESET", button: "Start long break", setting: "longBreakMinutes" }
};

function loadData() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return structuredClone(defaultData);

  try {
    const parsed = JSON.parse(saved);
    const { blocks: legacyBlocks, ...savedData } = parsed;
    const strategyBlocks = Array.isArray(parsed.methodPlans?.blocks?.blocks) ? parsed.methodPlans.blocks.blocks : [];
    const previousScheduleBlocks = Array.isArray(legacyBlocks) ? legacyBlocks : [];
    const blockIds = new Set();
    const migratedBlocks = [...strategyBlocks, ...previousScheduleBlocks]
      .filter(block => block && typeof block === "object" && !Array.isArray(block))
      .map(block => {
        const id = typeof block.id === "string" && block.id && !blockIds.has(block.id) ? block.id : crypto.randomUUID();
        blockIds.add(id);
        return {
          ...block,
          id,
          title: typeof block.title === "string" ? block.title : "",
          time: isValidClockTime(block.time) ? block.time : "09:00",
          duration: Number.isInteger(block.duration) && block.duration > 0 && block.duration <= 1440 ? block.duration : 60
        };
      });
    const settings = { ...defaultData.settings };
    for (const [key, maximum] of Object.entries(settingRanges)) {
      const value = parsed.settings?.[key];
      if (Number.isInteger(value) && value > 0 && value <= maximum) settings[key] = value;
    }
    return {
      ...structuredClone(defaultData),
      ...savedData,
      settings,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks
        .filter(task => task && typeof task === "object" && !Array.isArray(task))
        .map(task => ({
          id: typeof task.id === "string" && task.id ? task.id : crypto.randomUUID(),
          title: typeof task.title === "string" ? task.title : "",
          category: typeof task.category === "string" ? task.category : "Personal",
          frog: task.frog === true,
          status: taskStatuses.has(task.status) ? task.status : "todo"
        })) : [],
      methodPlans: {
        pomodoro: {
          rounds: Array.isArray(parsed.methodPlans?.pomodoro?.rounds)
            ? parsed.methodPlans.pomodoro.rounds
              .filter(round => round && typeof round === "object" && !Array.isArray(round))
              .map(round => ({
                id: typeof round.id === "string" && round.id ? round.id : crypto.randomUUID(),
                task: typeof round.task === "string" ? round.task : "",
                duration: Number.isInteger(round.duration) && round.duration > 0 && round.duration <= 180 ? round.duration : 25,
                completed: round.completed === true
              }))
            : []
        },
        frog: {
          priorities: Array.isArray(parsed.methodPlans?.frog?.priorities)
            ? parsed.methodPlans.frog.priorities
              .filter(priority => priority && typeof priority === "object" && !Array.isArray(priority))
              .map(priority => ({
                task: typeof priority.task === "string" ? priority.task : "",
                step: typeof priority.step === "string" ? priority.step : ""
              }))
            : []
        },
        blocks: { blocks: migratedBlocks },
        kanban: {
          tasks: Array.isArray(parsed.methodPlans?.kanban?.tasks)
            ? parsed.methodPlans.kanban.tasks
              .filter(task => task && typeof task === "object" && !Array.isArray(task))
              .map(task => ({
                id: typeof task.id === "string" && task.id ? task.id : crypto.randomUUID(),
                task: typeof task.task === "string" ? task.task : "",
                status: kanbanStatuses.has(task.status) ? task.status : "todo"
              }))
            : []
        },
        gtd: {
          inbox: Array.isArray(parsed.methodPlans?.gtd?.inbox) ? parsed.methodPlans.gtd.inbox.filter(task => typeof task === "string") : [],
          next: Array.isArray(parsed.methodPlans?.gtd?.next) ? parsed.methodPlans.gtd.next.filter(task => typeof task === "string") : [],
          waiting: Array.isArray(parsed.methodPlans?.gtd?.waiting) ? parsed.methodPlans.gtd.waiting.filter(task => typeof task === "string") : [],
          someday: Array.isArray(parsed.methodPlans?.gtd?.someday) ? parsed.methodPlans.gtd.someday.filter(task => typeof task === "string") : []
        },
        rpm: {
          result: typeof parsed.methodPlans?.rpm?.result === "string" ? parsed.methodPlans.rpm.result : "",
          purpose: typeof parsed.methodPlans?.rpm?.purpose === "string" ? parsed.methodPlans.rpm.purpose : "",
          actions: Array.isArray(parsed.methodPlans?.rpm?.actions) ? parsed.methodPlans.rpm.actions.filter(action => typeof action === "string") : []
        }
      },
      focusSessions: Number.isInteger(parsed.focusSessions) && parsed.focusSessions >= 0 ? parsed.focusSessions : 0
    };
  } catch (error) {
    console.error("Could not read saved planner data.", error);
    return structuredClone(defaultData);
  }
}

const data = loadData();
let activeView = "dashboard";
let timerMode = "focus";
let timerRemaining = data.settings.focusMinutes * 60;
let timerTotal = timerRemaining;
let timerDeadline = null;
let timerInterval = null;
let timerRunning = false;
let timerMessage = "One thing at a time. You've got this.";
let focusDurationOverride = null;
let activePomodoroRoundId = null;
const timerCircumference = 2 * Math.PI * 99;

const $ = selector => document.querySelector(selector);
const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[character]);

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function formatClock(time) {
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function isValidClockTime(time) {
  return typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function minutesFromClock(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function clockAfter(time, duration) {
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes + duration, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function currentModeDuration() {
  if (timerMode === "focus" && focusDurationOverride) return focusDurationOverride * 60;
  return data.settings[modes[timerMode].setting] * 60;
}

function renderTimer() {
  const total = timerTotal;
  $("#timer-display").textContent = formatTime(timerRemaining);
  $("#timer-mode-label").textContent = timerRunning ? "STAY WITH THIS MOMENT" : modes[timerMode].label;
  $("#timer-toggle").textContent = timerRunning ? "Pause" : modes[timerMode].button;
  const sessionsInCycle = data.focusSessions % data.settings.sessionsUntilLongBreak;
  const sessionCount = sessionsInCycle || (timerMode === "long" ? data.settings.sessionsUntilLongBreak : 0);
  $("#timer-session").textContent = `${sessionCount} of ${data.settings.sessionsUntilLongBreak} sessions`;
  $("#timer-hint").textContent = timerMessage;
  $("#timer-progress").style.strokeDasharray = `${timerCircumference}`;
  $("#timer-progress").style.strokeDashoffset = `${timerCircumference * (1 - timerRemaining / total)}`;
  document.title = timerRunning ? `${formatTime(timerRemaining)} — Daylight` : "Daylight — make time for what matters";
  document.querySelectorAll(".timer-tab").forEach(button => {
    const selected = button.dataset.mode === timerMode;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  timerRunning = false;
  timerDeadline = null;
}

function switchMode(mode, message = "One thing at a time. You've got this.", preservePlannedRound = false) {
  stopTimer();
  if (!preservePlannedRound) {
    activePomodoroRoundId = null;
    focusDurationOverride = null;
  }
  timerMode = mode;
  timerRemaining = currentModeDuration();
  timerTotal = timerRemaining;
  timerMessage = message;
  renderTimer();
}

function finishTimer() {
  const finishedMode = timerMode;
  stopTimer();
  timerRemaining = 0;
  if (finishedMode === "focus") {
    data.focusSessions += 1;
    const round = data.methodPlans.pomodoro.rounds.find(item => item.id === activePomodoroRoundId);
    if (round) round.completed = true;
    activePomodoroRoundId = null;
    focusDurationOverride = null;
    saveData();
    const longBreakDue = data.focusSessions % data.settings.sessionsUntilLongBreak === 0;
    switchMode(longBreakDue ? "long" : "short", longBreakDue
      ? "Lovely work. You've earned a longer break."
      : "Focus session complete. Take a short break.");
  } else {
    switchMode("focus", "Break's over. Ready when you are.");
  }
}

function tickTimer() {
  timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
  if (timerRemaining === 0) {
    finishTimer();
    return;
  }
  renderTimer();
}

function toggleTimer() {
  if (timerRunning) {
    timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    stopTimer();
    timerMessage = "Paused. Take your time.";
  } else {
    if (timerRemaining <= 0) timerRemaining = currentModeDuration();
    timerDeadline = Date.now() + timerRemaining * 1000;
    timerRunning = true;
    timerMessage = "One thing at a time. You've got this.";
    timerInterval = setInterval(tickTimer, 250);
  }
  renderTimer();
}

function renderTasks() {
  const columns = Object.keys(columnNames);
  $("#board-columns").innerHTML = columns.map(status => {
    const tasks = data.tasks.filter(task => task.status === status);
    return `<section class="board-column" aria-label="${columnNames[status]}">
      <div class="column-heading"><h2>${columnNames[status].toUpperCase()}</h2><span class="column-count">${tasks.length}</span></div>
      ${tasks.length ? tasks.map(task => `<article class="board-task">
        <p class="board-task-title">${escapeHTML(task.title)}</p>
        <div class="board-task-meta"><span class="task-tag">${escapeHTML(task.category)}</span>${task.frog ? '<span class="frog-badge">✳ FROG</span>' : ""}</div>
        <div class="board-task-meta">
          <label class="sr-only" for="status-${escapeHTML(task.id)}">Move ${escapeHTML(task.title)}</label>
          <select id="status-${escapeHTML(task.id)}" data-task-status="${escapeHTML(task.id)}" aria-label="Move task">
            ${columns.map(option => `<option value="${option}" ${task.status === option ? "selected" : ""}>${columnNames[option]}</option>`).join("")}
          </select>
          <button class="delete-task" type="button" data-delete-task="${escapeHTML(task.id)}" aria-label="Delete ${escapeHTML(task.title)}">×</button>
        </div>
      </article>`).join("") : '<p class="empty-state">Nothing here yet.</p>'}
    </section>`;
  }).join("");

  const todayTasks = data.tasks.filter(task => task.status !== "backlog");
  const completed = data.tasks.filter(task => task.status === "done").length;
  $("#day-count").textContent = `${completed} / ${todayTasks.length}`;
  $("#day-progress").style.width = `${todayTasks.length ? completed / todayTasks.length * 100 : 0}%`;
  const frog = data.tasks.find(task => task.frog && task.status !== "done");
  $("#frog-task").textContent = frog ? frog.title : "Choose your most important task and start there.";
  $("#today-task-list").innerHTML = todayTasks.length ? todayTasks.map(task => `
    <label class="today-task-row">
      <input class="task-check" type="checkbox" data-complete-task="${escapeHTML(task.id)}" aria-label="${task.status === "done" ? "Reopen" : "Complete"} ${escapeHTML(task.title)}" ${task.status === "done" ? "checked" : ""}>
      <span class="today-task-name${task.status === "done" ? " completed" : ""}">${escapeHTML(task.title)}</span>
      <span class="task-tag">${escapeHTML(task.category)}</span>
    </label>`).join("") : '<p class="empty-state">Your day is open. Add a task when you’re ready.</p>';
}

function renderSchedule() {
  const sortedBlocks = [...data.methodPlans.blocks.blocks].sort((a, b) => a.time.localeCompare(b.time));
  const preview = sortedBlocks.slice(0, 4);
  $("#block-preview-list").innerHTML = preview.length ? preview.map(block => `
    <div class="block-chip"><span class="block-chip-time">${formatClock(block.time)}</span><span>${escapeHTML(block.title)}</span></div>
  `).join("") : '<p class="empty-state">No time blocks yet. Plan your day with the Time Blocking strategy.</p>';
}

function renderAll() {
  renderTimer();
  renderTasks();
  renderSchedule();
}

const methodPages = {
  pomodoro: {
    title: "Pomodoro session planner",
    eyebrow: "FOCUS & REST",
    description: "Plan a single task, set session rounds, and follow a focused work-and-break rhythm."
  },
  frog: {
    title: "Eat the Frog priority planner",
    eyebrow: "PRIORITIZE",
    description: "Rank your hardest or most important work, then commit to the first small next step."
  },
  blocks: {
    title: "Time Blocking planner",
    eyebrow: "MAKE A PLAN",
    description: "Turn the day's priorities into realistic start times and protected blocks."
  },
  kanban: {
    title: "Kanban flow planner",
    eyebrow: "SEE YOUR PROGRESS",
    description: "Capture work and move it through a clear visual flow."
  },
  gtd: {
    title: "Getting Things Done planner",
    eyebrow: "CLEAR YOUR HEAD",
    description: "Capture every open loop, clarify the next action, and organize what comes later."
  },
  rpm: {
    title: "Rapid Planning Method",
    eyebrow: "TURN GOALS INTO ACTION",
    description: "Connect a meaningful result to why it matters and the actions that move it forward."
  }
};

function renderMethodPage(method) {
  const meta = methodPages[method];
  if (!meta) return;
  $("#method-page-header").innerHTML = `<p class="eyebrow">${meta.eyebrow}</p><h1 id="method-page-title">${meta.title}</h1><p class="heading-copy">${meta.description}</p>`;

  if (method === "pomodoro") {
    const rounds = data.methodPlans.pomodoro.rounds;
    $("#method-page-content").innerHTML = `
      <div class="method-planner pomodoro-planner">
        <section class="method-panel pomodoro-setup">
          <h2>Plan your rounds</h2><p class="method-panel-copy">Choose one task for a focused round.</p>
          <form class="planner-form" id="pomodoro-plan-form">
            <label>Task<input name="task" type="text" maxlength="120" placeholder="What deserves one round?" required></label>
            <label>Focus length<select name="duration"><option value="25">25 minutes</option><option value="45">45 minutes</option><option value="50">50 minutes</option></select></label>
            <button class="button button-dark" type="submit">Add round</button>
          </form>
        </section>
        <section class="method-panel pomodoro-timeline">
          <div class="panel-heading"><div><h2>Today's focus rounds</h2><p class="method-panel-copy">${rounds.length} round${rounds.length === 1 ? "" : "s"} planned</p></div><span class="pomodoro-total">${rounds.reduce((total, round) => total + Number(round.duration), 0)} min</span></div>
          <div class="session-timeline">${rounds.length ? rounds.map((round, index) => `
            <div class="session-round ${round.completed ? "completed" : ""}">
              <span class="session-node">${round.completed ? "✓" : index + 1}</span>
              <div class="session-round-main"><div class="planner-item-title">${escapeHTML(round.task)}</div><div class="planner-item-meta">${round.duration}-minute focus</div></div>
              <button class="text-button session-start" type="button" data-start-pomodoro="${index}">Start</button>
              <button class="planner-delete" type="button" data-complete-method-item="pomodoro" data-index="${index}" aria-label="${round.completed ? "Mark round incomplete" : "Mark round complete"}">${round.completed ? "↺" : "✓"}</button>
              <button class="planner-delete" type="button" data-delete-method-item="pomodoro" data-index="${index}" aria-label="Delete round">×</button>
            </div>`).join("") : '<p class="empty-state">No rounds planned yet. Add one and give it a clear finish line.</p>'}</div>
        </section>
      </div>`;
  } else if (method === "frog") {
    const priorities = data.methodPlans.frog.priorities;
    $("#method-page-content").innerHTML = `
      <div class="method-planner frog-planner">
        <section class="method-panel frog-setup"><h2>Add a priority</h2><p class="method-panel-copy">What matters most today?</p>
          <form class="planner-form" id="frog-plan-form"><label>Important task<input name="task" type="text" maxlength="120" required></label><label>Small first step<input name="step" type="text" maxlength="120" placeholder="Open the document and write 3 ideas" required></label><button class="button button-dark" type="submit">Rank this task</button></form>
        </section>
        <section class="method-panel frog-order"><h2>Priority order</h2><p class="method-panel-copy">Start with number one, then move down only after it is finished.</p>
          <div class="frog-order-list">${priorities.length ? priorities.map((item, index) => `
            <div class="frog-rank ${index === 0 ? "frog-first" : ""}">
              <span class="frog-rank-number">${index + 1}</span>
              <div class="planner-item-main"><div class="planner-item-title">${escapeHTML(item.task)}</div><div class="planner-item-meta">First step: ${escapeHTML(item.step)}</div></div>
              <div class="frog-controls">
                ${index > 0 ? `<button class="planner-delete" type="button" data-move-method-item="frog-up" data-index="${index}" aria-label="Move priority up">↑</button>` : ""}
                ${index < priorities.length - 1 ? `<button class="planner-delete" type="button" data-move-method-item="frog-down" data-index="${index}" aria-label="Move priority down">↓</button>` : ""}
                <button class="planner-delete" type="button" data-delete-method-item="frog" data-index="${index}" aria-label="Delete priority">×</button>
              </div>
            </div>`).join("") : '<p class="empty-state">No priorities ranked yet.</p>'}</div>
        </section>
      </div>`;
  } else if (method === "blocks") {
    const blocks = [...data.methodPlans.blocks.blocks].sort((a, b) => a.time.localeCompare(b.time));
    let previousEnd = null;
    const timeline = blocks.map(block => {
      const start = minutesFromClock(block.time);
      const duration = Number(block.duration);
      const overlap = previousEnd !== null && start < previousEnd;
      const gap = previousEnd === null ? 0 : start - previousEnd;
      previousEnd = Math.max(previousEnd ?? start, start + duration);
      const originalIndex = data.methodPlans.blocks.blocks.findIndex(item => item.id === block.id);
      const durationScale = duration <= 30 ? "short" : duration <= 60 ? "medium" : "long";
      return { block, duration, durationScale, gap, overlap, originalIndex };
    });
    const plannedMinutes = blocks.reduce((total, block) => total + Number(block.duration), 0);
    const overlapCount = timeline.filter(item => item.overlap).length;
    $("#method-page-content").innerHTML = `
      <div class="method-planner blocks-planner">
        <section class="method-panel block-editor">
          <div class="block-editor-heading"><div><p class="eyebrow">DESIGN YOUR DAY</p><h2>Add a time block</h2><p class="method-panel-copy">Give each priority a start time, a realistic duration, and space between commitments.</p></div></div>
          <form class="planner-form compact-form block-editor-form" id="method-block-form">
            <label>Activity<input name="title" type="text" maxlength="120" placeholder="e.g. Draft project outline" required></label>
            <label>Start time<input name="time" type="time" required></label>
            <label>Duration<select name="duration"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60" selected>1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option></select></label>
            <button class="button button-dark" type="submit"><span aria-hidden="true">＋</span> Place block</button>
          </form>
        </section>
        <section class="method-panel block-agenda">
          <div class="block-agenda-heading"><div><p class="eyebrow">YOUR DAY, AT A GLANCE</p><h2>Time-block timeline</h2></div>
            <div class="block-summary"><span><strong>${blocks.length}</strong> block${blocks.length === 1 ? "" : "s"}</span><span><strong>${plannedMinutes}</strong> min planned</span>${overlapCount ? `<span class="block-conflict"><strong>${overlapCount}</strong> overlap${overlapCount === 1 ? "" : "s"}</span>` : '<span class="block-clear">No overlaps</span>'}</div>
          </div>
          <div class="day-timeline">${timeline.length ? timeline.map(({ block, duration, durationScale, gap, overlap, originalIndex }) => `
            ${gap > 0 ? `<div class="day-gap ${gap < 15 ? "day-gap-short" : ""}"><span class="day-gap-stem" aria-hidden="true"></span><p>${gap} min ${gap < 15 ? "between blocks" : "open between blocks"}</p></div>` : ""}
            <div class="timeline-block${overlap ? " timeline-block-overlap" : ""}">
              <div class="timeline-time"><time>${formatClock(block.time)}</time><span>to ${clockAfter(block.time, duration)}</span></div>
              <span class="timeline-line ${durationScale}" aria-hidden="true"></span>
              <div class="timeline-block-card"><div class="timeline-card-heading"><strong>${escapeHTML(block.title)}</strong><span>${duration} min</span></div>${overlap ? '<p class="timeline-warning">Overlaps an earlier block; consider adjusting the start time.</p>' : ""}</div>
              <button class="planner-delete" type="button" data-delete-method-item="blocks" data-index="${originalIndex}" aria-label="Delete ${escapeHTML(block.title)}">×</button>
            </div>`).join("") : '<div class="block-empty"><span class="block-empty-mark" aria-hidden="true">▦</span><p>Your day is still open.</p><span>Add your first block above to give a priority a place in your schedule.</span></div>'}</div>
        </section>
      </div>`;
  } else if (method === "kanban") {
    const tasks = data.methodPlans.kanban.tasks;
    const statuses = [["backlog", "Backlog"], ["todo", "To do"], ["progress", "In progress"], ["done", "Done"]];
    $("#method-page-content").innerHTML = `
      <div class="method-planner kanban-planner">
        <section class="method-panel"><h2>Add work to the board</h2>
          <form class="planner-form compact-form" id="kanban-plan-form"><label>Task name<input name="task" type="text" maxlength="120" required></label><label>Column<select name="status">${statuses.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><button class="button button-dark" type="submit">Add task</button></form>
        </section>
        <section class="method-panel kanban-board"><h2>Visual workflow</h2><div class="kanban-mini">${statuses.map(([status, label]) => `<div class="kanban-mini-column"><h3>${label.toUpperCase()} <span>${tasks.filter(task => task.status === status).length}</span></h3>${tasks.filter(task => task.status === status).map(task => `
          <div class="kanban-mini-task"><div>${escapeHTML(task.task)}</div><div class="kanban-card-actions"><select data-kanban-status="${escapeHTML(task.id)}" aria-label="Move task">${statuses.map(([value, name]) => `<option value="${value}" ${task.status === value ? "selected" : ""}>${name}</option>`).join("")}</select><button class="planner-delete" type="button" data-delete-kanban="${escapeHTML(task.id)}" aria-label="Delete task">×</button></div></div>`).join("") || '<p class="empty-state">Empty</p>'}</div>`).join("")}</div></section>
      </div>`;
  } else if (method === "gtd") {
    const plan = data.methodPlans.gtd;
    const organizedBuckets = [["next", "Next actions"], ["waiting", "Waiting for"], ["someday", "Someday / maybe"]];
    $("#method-page-content").innerHTML = `
      <div class="gtd-workflow">
        <ol class="gtd-steps" aria-label="Getting Things Done workflow">
          <li class="gtd-step-current"><span>1</span> Capture</li><li><span>2</span> Clarify</li><li><span>3</span> Organize</li><li><span>4</span> Reflect</li><li><span>5</span> Engage</li>
        </ol>
        <section class="method-panel gtd-capture">
          <div><p class="eyebrow">GET IT OUT OF YOUR HEAD</p><h2>Capture an open loop</h2><p class="method-panel-copy">Write it down first. Decide what it means in the inbox below.</p></div>
          <form class="gtd-capture-form" id="gtd-plan-form"><label class="sr-only" for="gtd-task">Task or idea</label><input id="gtd-task" name="task" type="text" maxlength="120" placeholder="A task, idea, or thing to remember…" required><button class="button button-dark" type="submit">Capture</button></form>
        </section>
        <section class="method-panel gtd-inbox">
          <div class="panel-heading"><div><p class="eyebrow">CLARIFY: WHAT IS THE NEXT STEP?</p><h2>Inbox <span class="gtd-count">${plan.inbox.length}</span></h2></div><p class="gtd-inbox-hint">Choose what happens next for each item.</p></div>
          <div class="gtd-inbox-list">${plan.inbox.length ? plan.inbox.map((task, index) => `
            <article class="gtd-inbox-item"><div class="gtd-inbox-task"><span class="gtd-inbox-dot" aria-hidden="true"></span><p>${escapeHTML(task)}</p></div><div class="gtd-clarify-actions"><span>Organize as</span><button class="gtd-action-button" type="button" data-gtd-clarify="next" data-index="${index}">Next action</button><button class="gtd-action-button" type="button" data-gtd-clarify="waiting" data-index="${index}">Waiting for</button><button class="gtd-action-button" type="button" data-gtd-clarify="someday" data-index="${index}">Someday</button><button class="planner-delete" type="button" data-delete-gtd="inbox" data-index="${index}" aria-label="Delete inbox item">×</button></div></article>`).join("") : '<p class="gtd-empty-inbox">Your inbox is clear. Capture anything on your mind above.</p>'}</div>
        </section>
        <section class="gtd-organized" aria-label="Organized lists">
          <div class="gtd-organized-heading"><div><p class="eyebrow">ORGANIZE & REVIEW</p><h2>Your action lists</h2></div><p>Keep next actions visible; park the rest until it is time to review.</p></div>
          <div class="gtd-lists">${organizedBuckets.map(([bucket, label]) => `<details class="gtd-list" open><summary>${label}<span>${plan[bucket].length}</span></summary><div class="gtd-list-items">${plan[bucket].map((task, index) => `
            <div class="gtd-list-item"><div class="gtd-list-task">${escapeHTML(task)}</div><div class="gtd-list-controls"><select data-gtd-status="${bucket}" data-index="${index}" aria-label="Move ${escapeHTML(task)}"><option value="inbox">Inbox</option><option value="next" ${bucket === "next" ? "selected" : ""}>Next action</option><option value="waiting" ${bucket === "waiting" ? "selected" : ""}>Waiting for</option><option value="someday" ${bucket === "someday" ? "selected" : ""}>Someday / maybe</option></select><button class="planner-delete" type="button" data-delete-gtd="${bucket}" data-index="${index}" aria-label="Delete ${escapeHTML(task)}">×</button></div></div>`).join("") || '<p class="gtd-list-empty">Nothing here yet.</p>'}</div></details>`).join("")}</div>
        </section>
      </div>`;
  } else if (method === "rpm") {
    const plan = data.methodPlans.rpm;
    $("#method-page-content").innerHTML = `
      <div class="method-planner rpm-planner">
        <section class="method-panel rpm-goal"><h2>1. Define the outcome</h2><form class="planner-form" id="rpm-plan-form"><label>Desired result<textarea name="result" maxlength="240" placeholder="What specific outcome do you want?">${escapeHTML(plan.result)}</textarea></label><label>Purpose<textarea name="purpose" maxlength="240" placeholder="Why does this result matter?">${escapeHTML(plan.purpose)}</textarea></label><label>Next action<input name="action" type="text" maxlength="120" placeholder="Add one concrete step"></label><button class="button button-dark" type="submit">Save and add action</button></form></section>
        <section class="method-panel rpm-canvas"><h2>2. Build the action plan</h2>${plan.result ? `<div class="rpm-result"><strong>Target result</strong><span>${escapeHTML(plan.result)}</span>${plan.purpose ? `<div class="rpm-purpose"><strong>Purpose</strong><span>${escapeHTML(plan.purpose)}</span></div>` : ""}</div>` : '<p class="empty-state">Define the result and purpose to bring this plan to life.</p>'}<div class="rpm-actions">${plan.actions.length ? plan.actions.map((action, index) => `<div class="rpm-action"><span>${index + 1}</span><div>${escapeHTML(action)}</div><button class="planner-delete" type="button" data-delete-method-item="rpm" data-index="${index}" aria-label="Delete action">×</button></div>`).join("") : '<p class="empty-state">Your concrete action steps will appear here.</p>'}</div></section>
      </div>`;
  }
}

function showView(view, method = null) {
  activeView = view;
  document.querySelectorAll(".view").forEach(section => {
    const active = section.id === `view-${view === "method" ? "method" : view}`;
    section.classList.toggle("active", active);
    section.setAttribute("aria-hidden", String(!active));
  });
  document.querySelectorAll(".nav-link[data-view]").forEach(button => {
    const active = button.dataset.view === (view === "method" ? "methods" : view);
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.querySelectorAll(".strategy-nav-link").forEach(button => {
    const active = view === "method" && button.dataset.method === method;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const strategyNav = $("#strategy-nav");
  if (strategyNav) strategyNav.open = view === "method" && !(window.matchMedia?.("(max-width: 760px)").matches ?? false);
  const names = { dashboard: "Overview", tasks: "Task board", methods: "Strategies", method: "Strategy planner" };
  $("#page-name").textContent = method ? methodPages[method]?.title || "Strategy planner" : names[view];
  if (view === "method" && method) renderMethodPage(method);
  if (view === "tasks") $("#task-title").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function addTask(form) {
  const formData = new FormData(form);
  const title = String(formData.get("title") || "").trim();
  if (!title) return;
  data.tasks.unshift({
    id: crypto.randomUUID(),
    title,
    category: String(formData.get("category") || "Personal"),
    frog: formData.get("frog") === "on",
    status: "todo"
  });
  saveData();
  form.reset();
  renderTasks();
  if (activeView === "dashboard") window.location.hash = "tasks";
}

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", () => {
    window.location.hash = button.dataset.view;
  });
});
document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    window.location.hash = button.dataset.go;
  });
});
document.querySelectorAll(".timer-tab").forEach(button => {
  button.addEventListener("click", () => switchMode(button.dataset.mode));
});
$("#timer-toggle").addEventListener("click", toggleTimer);
$("#timer-reset").addEventListener("click", () => switchMode(timerMode, "Timer reset. Start again whenever you’re ready."));

$("#task-form").addEventListener("submit", event => {
  event.preventDefault();
  addTask(event.currentTarget);
});
$("#board-columns").addEventListener("change", event => {
  const taskId = event.target.dataset.taskStatus;
  if (!taskId) return;
  const task = data.tasks.find(item => item.id === taskId);
  if (!task) return;
  if (!taskStatuses.has(event.target.value)) return;
  task.status = event.target.value;
  if (task.status === "done") task.frog = false;
  saveData();
  renderTasks();
});
$("#board-columns").addEventListener("click", event => {
  const taskId = event.target.dataset.deleteTask;
  if (!taskId) return;
  data.tasks = data.tasks.filter(task => task.id !== taskId);
  saveData();
  renderTasks();
});
$("#today-task-list").addEventListener("change", event => {
  const taskId = event.target.dataset.completeTask;
  if (!taskId) return;
  const task = data.tasks.find(item => item.id === taskId);
  if (!task) return;
  task.status = event.target.checked ? "done" : "todo";
  if (event.target.checked) task.frog = false;
  saveData();
  renderTasks();
});

$("#method-page-content").addEventListener("submit", event => {
  event.preventDefault();
  const formData = new FormData(event.target);

  if (event.target.id === "pomodoro-plan-form") {
    const task = String(formData.get("task") || "").trim();
    const duration = Number(formData.get("duration"));
    if (!task || !pomodoroDurations.has(duration)) return;
    data.methodPlans.pomodoro.rounds.push({ id: crypto.randomUUID(), task, duration, completed: false });
  } else if (event.target.id === "frog-plan-form") {
    const task = String(formData.get("task") || "").trim();
    const step = String(formData.get("step") || "").trim();
    if (!task || !step) return;
    data.methodPlans.frog.priorities.push({ task, step });
  } else if (event.target.id === "method-block-form") {
    const title = String(formData.get("title") || "").trim();
    const time = String(formData.get("time") || "");
    const duration = Number(formData.get("duration"));
    if (!title || !isValidClockTime(time) || !blockDurations.has(duration)) return;
    data.methodPlans.blocks.blocks.push({ id: crypto.randomUUID(), title, time, duration });
  } else if (event.target.id === "kanban-plan-form") {
    const task = String(formData.get("task") || "").trim();
    const status = String(formData.get("status") || "");
    if (!task || !kanbanStatuses.has(status)) return;
    data.methodPlans.kanban.tasks.push({ id: crypto.randomUUID(), task, status });
  } else if (event.target.id === "gtd-plan-form") {
    const task = String(formData.get("task") || "").trim();
    const bucket = String(formData.get("bucket") || "inbox");
    if (!task || !gtdBuckets.has(bucket)) return;
    data.methodPlans.gtd[bucket].push(task);
  } else if (event.target.id === "rpm-plan-form") {
    data.methodPlans.rpm.result = String(formData.get("result") || "").trim();
    data.methodPlans.rpm.purpose = String(formData.get("purpose") || "").trim();
    const action = String(formData.get("action") || "").trim();
    if (action) data.methodPlans.rpm.actions.push(action);
  } else {
    return;
  }

  saveData();
  renderSchedule();
  const method = Object.keys(methodPages).find(name => methodPages[name] && window.location.hash === `#method/${name}`);
  if (method) renderMethodPage(method);
});

$("#method-page-content").addEventListener("change", event => {
  const kanbanId = event.target.dataset.kanbanStatus;
  if (kanbanId) {
    const task = data.methodPlans.kanban.tasks.find(item => item.id === kanbanId);
    if (!task || !kanbanStatuses.has(event.target.value)) return;
    task.status = event.target.value;
    saveData();
    renderMethodPage("kanban");
    return;
  }

  const gtdBucket = event.target.dataset.gtdStatus;
  if (gtdBucket) {
    const destination = event.target.value;
    const index = Number(event.target.dataset.index);
    if (!gtdBuckets.has(gtdBucket) || !gtdBuckets.has(destination) || !Number.isInteger(index) || index < 0) return;
    const task = data.methodPlans.gtd[gtdBucket][index];
    if (task === undefined) return;
    data.methodPlans.gtd[gtdBucket].splice(index, 1);
    data.methodPlans.gtd[destination].push(task);
    saveData();
    renderMethodPage("gtd");
  }
});

$("#method-page-content").addEventListener("click", event => {
  const gtdDestination = event.target.dataset.gtdClarify;
  if (gtdDestination) {
    const index = Number(event.target.dataset.index);
    if (!["next", "waiting", "someday"].includes(gtdDestination) || !Number.isInteger(index) || index < 0) return;
    const task = data.methodPlans.gtd.inbox[index];
    if (task === undefined || !data.methodPlans.gtd[gtdDestination]) return;
    data.methodPlans.gtd.inbox.splice(index, 1);
    data.methodPlans.gtd[gtdDestination].push(task);
    saveData();
    renderMethodPage("gtd");
    return;
  }

  const startIndex = event.target.dataset.startPomodoro;
  if (startIndex !== undefined) {
    const index = Number(startIndex);
    if (!Number.isInteger(index) || index < 0 || index >= data.methodPlans.pomodoro.rounds.length) return;
    const round = data.methodPlans.pomodoro.rounds[index];
    if (!round) return;
    focusDurationOverride = Number(round.duration);
    activePomodoroRoundId = round.id;
    switchMode("focus", `Focus round: ${round.task}`, true);
    window.location.hash = "dashboard";
    return;
  }

  const completeIndex = event.target.dataset.completeMethodItem;
  if (completeIndex !== undefined) {
    const index = Number(event.target.dataset.index);
    if (completeIndex !== "pomodoro" || !Number.isInteger(index) || index < 0 || index >= data.methodPlans.pomodoro.rounds.length) return;
    const round = data.methodPlans.pomodoro.rounds[index];
    round.completed = !round.completed;
    saveData();
    renderMethodPage("pomodoro");
    return;
  }

  const moveItem = event.target.dataset.moveMethodItem;
  if (moveItem) {
    const index = Number(event.target.dataset.index);
    const priorities = data.methodPlans.frog.priorities;
    if (!["frog-up", "frog-down"].includes(moveItem) || !Number.isInteger(index) || index < 0 || index >= priorities.length) return;
    const target = moveItem === "frog-up" ? index - 1 : index + 1;
    if (target >= 0 && target < priorities.length) {
      [priorities[index], priorities[target]] = [priorities[target], priorities[index]];
      saveData();
      renderMethodPage("frog");
    }
    return;
  }

  const deleteKanbanId = event.target.dataset.deleteKanban;
  if (deleteKanbanId) {
    data.methodPlans.kanban.tasks = data.methodPlans.kanban.tasks.filter(task => task.id !== deleteKanbanId);
    saveData();
    renderMethodPage("kanban");
    return;
  }

  const deleteIndex = event.target.dataset.deleteMethodItem;
  if (deleteIndex !== undefined) {
    const method = event.target.dataset.deleteMethodItem;
    const lists = { pomodoro: "rounds", frog: "priorities", blocks: "blocks", rpm: "actions" };
    if (!Object.hasOwn(lists, method)) return;
    const listName = lists[method];
    const index = Number(event.target.dataset.index);
    if (!listName || !Number.isInteger(index) || index < 0 || index >= data.methodPlans[method][listName].length) return;
    data.methodPlans[method][listName].splice(index, 1);
    saveData();
    if (method === "blocks") renderSchedule();
    renderMethodPage(method);
    return;
  }

  const gtdBucket = event.target.dataset.deleteGtd;
  if (gtdBucket && gtdBuckets.has(gtdBucket)) {
    const index = Number(event.target.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= data.methodPlans.gtd[gtdBucket].length) return;
    data.methodPlans.gtd[gtdBucket].splice(index, 1);
    saveData();
    renderMethodPage("gtd");
    return;
  }

});

const settingsDialog = $("#settings-dialog");
$("#open-settings").addEventListener("click", () => {
  const form = $("#settings-form");
  for (const [key, value] of Object.entries(data.settings)) form.elements[key].value = value;
  settingsDialog.showModal();
});
$("#close-settings").addEventListener("click", () => settingsDialog.close());
$("#cancel-settings").addEventListener("click", () => settingsDialog.close());
$("#settings-form").addEventListener("submit", event => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const settings = Object.fromEntries(Object.keys(data.settings).map(key => [key, Number(formData.get(key))]));
  const valid = Object.entries(settings).every(([key, value]) => Number.isInteger(value) && value > 0 && value <= settingRanges[key]);
  if (!valid) {
    $("#timer-hint").textContent = "Choose a whole number within each setting's allowed range.";
    return;
  }
  data.settings = settings;
  saveData();
  if (!timerRunning) {
    timerRemaining = currentModeDuration();
    timerTotal = timerRemaining;
  }
  timerMessage = "Timer settings saved.";
  renderTimer();
  settingsDialog.close();
});

const today = new Date();
$("#today-date").textContent = today.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
$("#welcome-date").textContent = today.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
renderAll();

function routeFromHash() {
  const match = window.location.hash.match(/^#method\/([a-z]+)$/);
  if (match && methodPages[match[1]]) {
    showView("method", match[1]);
    return;
  }
  const view = window.location.hash.replace(/^#/, "");
  if (["dashboard", "tasks", "methods"].includes(view)) showView(view);
  else showView("dashboard");
}

window.addEventListener("hashchange", routeFromHash);
routeFromHash();
