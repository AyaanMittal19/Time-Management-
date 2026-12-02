const STORAGE_KEY = "daylight-planner-v1";
const defaultData = {
  settings: {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 30,
    sessionsUntilLongBreak: 4
  },
  tasks: [],
  blocks: [],
  focusSessions: 0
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
    const settings = { ...defaultData.settings };
    for (const [key, maximum] of Object.entries(settingRanges)) {
      const value = parsed.settings?.[key];
      if (Number.isInteger(value) && value > 0 && value <= maximum) settings[key] = value;
    }
    return {
      ...structuredClone(defaultData),
      ...parsed,
      settings,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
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
let timerDeadline = null;
let timerInterval = null;
let timerRunning = false;
let timerMessage = "One thing at a time. You've got this.";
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

function currentModeDuration() {
  return data.settings[modes[timerMode].setting] * 60;
}

function renderTimer() {
  const total = currentModeDuration();
  $("#timer-display").textContent = formatTime(timerRemaining);
  $("#timer-mode-label").textContent = timerRunning ? "STAY WITH THIS MOMENT" : modes[timerMode].label;
  $("#timer-toggle").textContent = timerRunning ? "Pause" : modes[timerMode].button;
  $("#timer-session").textContent = `${data.focusSessions % data.settings.sessionsUntilLongBreak} of ${data.settings.sessionsUntilLongBreak} sessions`;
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

function switchMode(mode, message = "One thing at a time. You've got this.") {
  stopTimer();
  timerMode = mode;
  timerRemaining = currentModeDuration();
  timerMessage = message;
  renderTimer();
}

function finishTimer() {
  const finishedMode = timerMode;
  stopTimer();
  timerRemaining = 0;
  if (finishedMode === "focus") {
    data.focusSessions += 1;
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
  const topTasks = todayTasks.filter(task => task.status !== "done").slice(0, 4);
  $("#today-task-list").innerHTML = topTasks.length ? topTasks.map(task => `
    <label class="today-task-row">
      <input class="task-check" type="checkbox" data-complete-task="${escapeHTML(task.id)}" ${task.status === "done" ? "checked" : ""}>
      <span class="today-task-name">${escapeHTML(task.title)}</span>
      <span class="task-tag">${escapeHTML(task.category)}</span>
    </label>`).join("") : '<p class="empty-state">Your day is open. Add a task when you’re ready.</p>';
}

function renderSchedule() {
  const sortedBlocks = [...data.blocks].sort((a, b) => a.time.localeCompare(b.time));
  const preview = sortedBlocks.slice(0, 4);
  $("#block-preview-list").innerHTML = preview.length ? preview.map(block => `
    <div class="block-chip"><span class="block-chip-time">${formatClock(block.time)}</span><span>${escapeHTML(block.title)}</span></div>
  `).join("") : '<p class="empty-state">No time blocks yet. Give something important a place in your day.</p>';
  $("#full-schedule-list").innerHTML = sortedBlocks.length ? sortedBlocks.map(block => `
    <div class="schedule-row">
      <span class="schedule-row-time">${formatClock(block.time)}</span>
      <span class="schedule-row-line" aria-hidden="true"></span>
      <span class="schedule-row-title">${escapeHTML(block.title)}</span>
      <span class="schedule-row-duration">${block.duration} min</span>
      <button class="schedule-delete" type="button" data-delete-block="${escapeHTML(block.id)}" aria-label="Delete ${escapeHTML(block.title)}">×</button>
    </div>
  `).join("") : '<p class="empty-state">Your schedule is clear for now. Add a block to get started.</p>';
}

function renderAll() {
  renderTimer();
  renderTasks();
  renderSchedule();
}

function showView(view) {
  activeView = view;
  document.querySelectorAll(".view").forEach(section => {
    const active = section.id === `view-${view}`;
    section.classList.toggle("active", active);
    section.setAttribute("aria-hidden", String(!active));
  });
  document.querySelectorAll(".nav-link").forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const names = { dashboard: "Overview", tasks: "Task board", schedule: "Time blocks", methods: "Strategies" };
  $("#page-name").textContent = names[view];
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
  if (activeView === "dashboard") showView("tasks");
}

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", () => showView(button.dataset.view));
});
document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => showView(button.dataset.go));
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

$("#block-form").addEventListener("submit", event => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const title = String(formData.get("title") || "").trim();
  const time = String(formData.get("time") || "");
  const duration = Number(formData.get("duration"));
  if (!title || !/^\d{2}:\d{2}$/.test(time) || !Number.isInteger(duration) || duration <= 0) return;
  data.blocks.push({ id: crypto.randomUUID(), title, time, duration });
  saveData();
  event.currentTarget.reset();
  renderSchedule();
});
$("#full-schedule-list").addEventListener("click", event => {
  const blockId = event.target.dataset.deleteBlock;
  if (!blockId) return;
  data.blocks = data.blocks.filter(block => block.id !== blockId);
  saveData();
  renderSchedule();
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
  if (!timerRunning) timerRemaining = currentModeDuration();
  timerMessage = "Timer settings saved.";
  renderTimer();
  settingsDialog.close();
});

const today = new Date();
$("#today-date").textContent = today.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
$("#welcome-date").textContent = today.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
renderAll();
