"use strict";

(() => {
  const STORAGE_KEY = "studentAttendanceDemo";
  const ATTENDANCE_KEY = "studentAttendanceRecordsDemo";
  const firstNames = ["กิตติ", "ธนกร", "ณัฐวุฒิ", "พีรพัฒน์", "ภัทร", "ปภังกร", "ศุภกร", "ธีรภัทร", "ณัฐพล", "วรเมธ", "ปุณณวิช", "ชยพล", "ธนภัทร", "กัญญารัตน์", "พิมพ์ชนก", "ณัฐธิดา", "ศิริพร", "วริศรา", "ปวีณ์นุช", "สุชาดา"];
  const lastNames = ["ใจดี", "สุขสันต์", "แสงทอง", "บุญมี", "วงศ์ดี", "ศรีสุข", "พูนทรัพย์", "มั่นคง", "แก้วประเสริฐ", "ชัยมงคล"];
  const groups = [
    { level: "ม.ต้น", color: "สีเหลือง", count: 61 },
    { level: "ม.ต้น", color: "สีแดง", count: 9 },
    { level: "ม.ปลาย", color: "สีเหลือง", count: 16 },
    { level: "ม.ปลาย", color: "สีแดง", count: 7 }
  ];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const safeGet = (key, fallback) => {
    try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
    catch { return fallback; }
  };
  const safeSet = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { showToast("บันทึกไม่สำเร็จ พื้นที่จัดเก็บของเบราว์เซอร์อาจเต็ม"); return false; }
  };
  function createDemoStudents() {
    const list = []; let id = 1;
    groups.forEach(group => {
      for (let i = 0; i < group.count; i++, id++) {
        const grade = group.level === "ม.ต้น" ? (i % 3) + 1 : (i % 3) + 4;
        list.push({ id, code: String(10000 + id), name: `${firstNames[(id - 1) % firstNames.length]} ${lastNames[(id - 1) % lastNames.length]}`, level: group.level, grade: `ม.${grade}`, room: String((i % 6) + 1), color: group.color });
      }
    });
    return list;
  }
  let students = safeGet(STORAGE_KEY, null);
  if (!Array.isArray(students)) students = createDemoStudents();
  let attendance = safeGet(ATTENDANCE_KEY, {});
  if (!attendance || typeof attendance !== "object" || Array.isArray(attendance)) attendance = {};
  attendance.__versions ||= {};
  let selectedColor = "ทั้งหมด";
  let selectedLevel = "ทั้งหมด";
  const PAGE_SIZE = 100;
  let studentPage = 0;
  let attendancePage = 0;
  let toastTimer;
  let supabaseClient = null;
  let cloudSaveQueue = Promise.resolve();
  let cloudSaveTimer = 0;
  let localSaveTimer = 0;
  const CLOUD_TABLE = "student_attendance_demo";

  function localDateString(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }
  function showToast(message) {
    const toast = $("#toast"); if (!toast) return;
    toast.textContent = message; toast.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 6500);
  }
  function saveCloudState() {
    if (!supabaseClient) return;
    clearTimeout(cloudSaveTimer);
    $("#syncStatus").innerHTML = '<span class="dot"></span> กำลังซิงก์ข้อมูล…';
    cloudSaveTimer = setTimeout(() => {
      cloudSaveQueue = cloudSaveQueue.then(async () => {
        let lastError;
        for (let attempt = 0; attempt < 3; attempt++) {
          const { error } = await supabaseClient.from(CLOUD_TABLE).upsert({ id: 1, students, attendance, updated_at: new Date().toISOString() });
          if (!error) { lastError = null; break; }
          lastError = error;
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
        }
        if (lastError) throw lastError;
        $("#syncStatus").innerHTML = '<span class="dot"></span> ซิงก์ข้อมูลแล้ว';
      }).catch(error => {
        console.error("Cloud sync failed:", error);
        $("#syncStatus").innerHTML = '<span class="dot"></span> ซิงก์ไม่สำเร็จ';
        showToast(`ซิงก์ไม่สำเร็จ: ${error?.message || "ตรวจสอบการเชื่อมต่อ"}`);
      });
    }, 350);
  }
  function saveLocally() {
    clearTimeout(localSaveTimer);
    localSaveTimer = setTimeout(() => { safeSet(STORAGE_KEY, students); safeSet(ATTENDANCE_KEY, attendance); }, 150);
  }
  function mergeAttendance(remote, updatedAt = "") {
    if (!remote || typeof remote !== "object" || Array.isArray(remote)) return;
    const merged = { ...attendance, __versions: { ...(attendance.__versions || {}) } };
    const fallback = Date.parse(updatedAt) || 0;
    Object.entries(remote).forEach(([date, remoteDay]) => {
      if (date === "__versions" || !remoteDay || typeof remoteDay !== "object" || Array.isArray(remoteDay)) return;
      merged[date] = { ...(merged[date] || {}) };
      merged.__versions[date] = { ...(merged.__versions[date] || {}) };
      Object.entries(remoteDay).forEach(([studentId, status]) => {
        const incomingTime = Number(remote.__versions?.[date]?.[studentId]) || fallback;
        const currentTime = Number(merged.__versions[date][studentId]) || 0;
        if (!(studentId in merged[date]) || incomingTime >= currentTime) {
          merged[date][studentId] = status;
          merged.__versions[date][studentId] = incomingTime;
        }
      });
    });
    attendance = merged;
  }
  window.addEventListener("pagehide", () => {
    if (localSaveTimer) { clearTimeout(localSaveTimer); safeSet(STORAGE_KEY, students); safeSet(ATTENDANCE_KEY, attendance); }
    if (cloudSaveTimer && supabaseClient) {
      clearTimeout(cloudSaveTimer);
      void supabaseClient.from(CLOUD_TABLE).upsert({ id: 1, students, attendance, updated_at: new Date().toISOString() });
    }
  });
  function saveStudents() { saveLocally(); saveCloudState(); }
  function saveAttendance(date, studentId, status) {
    if (date && studentId != null && status) {
      attendance[date] ||= {};
      attendance[date][studentId] = status;
      attendance.__versions ||= {};
      attendance.__versions[date] ||= {};
      attendance.__versions[date][studentId] = Date.now();
      // บันทึกสถานะลงเครื่องทันที เพื่อลดโอกาสหายระหว่างรอซิงก์
      safeSet(ATTENDANCE_KEY, attendance);
    }
    saveLocally(); saveCloudState();
  }
  async function connectCloud() {
    const config = window.STUDENT_APP_SUPABASE;
    if (!config || !config.url || !config.publishableKey || config.url.includes("ใส่_") || config.publishableKey.includes("ใส่_")) {
      $("#syncStatus").innerHTML = '<span class="dot"></span> ใช้ข้อมูลในเครื่อง';
      return;
    }
    if (!window.supabase?.createClient) throw new Error("โหลด Supabase client ไม่สำเร็จ");
    supabaseClient = window.supabase.createClient(config.url, config.publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
    });
    const { data, error } = await supabaseClient.from(CLOUD_TABLE).select("students, attendance").eq("id", 1).maybeSingle();
    if (error) throw error;
    if (data) {
      if (Array.isArray(data.students)) students = data.students;
      mergeAttendance(data.attendance, data.updated_at);
    } else {
      const { error: insertError } = await supabaseClient.from(CLOUD_TABLE).insert({ id: 1, students, attendance });
      if (insertError) throw insertError;
    }
    safeSet(STORAGE_KEY, students); safeSet(ATTENDANCE_KEY, attendance);
    updateDashboard(); renderStudents(); renderAttendance(); renderStatistics();
    $("#syncStatus").innerHTML = '<span class="dot"></span> เชื่อมฐานข้อมูลแล้ว';
    saveCloudState();
    supabaseClient.channel("student-attendance-demo-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: CLOUD_TABLE }, payload => {
        const remote = payload.new;
        if (!remote || remote.id !== 1) return;
        if (Array.isArray(remote.students)) students = remote.students;
        mergeAttendance(remote.attendance, remote.updated_at);
        safeSet(STORAGE_KEY, students); safeSet(ATTENDANCE_KEY, attendance);
        updateDashboard(); renderStudents(); renderAttendance(); renderStatistics();
        $("#syncStatus").innerHTML = '<span class="dot"></span> อัปเดตจากอีกเครื่องแล้ว';
      })
      .subscribe();
  }
  function statusFor(date, studentId) {
    const saved = attendance[date]?.[studentId];
    if (["ขาด", "ลาป่วย", "ลากิจ"].includes(saved)) return "ขาด";
    if (saved === "ลา") return "ลา";
    if (["สาย", "มา"].includes(saved)) return "มา";
    return saved || "ขาด";
  }
  function countStatus(date, status) { return students.filter(student => statusFor(date, student.id) === status).length; }
  function studentsAtSelectedLevel() { return students.filter(student => selectedLevel === "ทั้งหมด" || student.level === selectedLevel); }
  function updateFilterControls() {
    const levelStudents = studentsAtSelectedLevel();
    $$('[data-level]').forEach(button => button.classList.toggle("active", button.dataset.level === selectedLevel));
    $$('[data-color]').forEach(button => button.classList.toggle("active", button.dataset.color === selectedColor));
    $$('[data-color-count]').forEach(count => {
      const color = count.dataset.colorCount;
      count.textContent = color === "ทั้งหมด" ? levelStudents.length : levelStudents.filter(student => student.color === color).length;
    });
  }

  function showPage(name) {
    const pageIds = { dashboard: "dashboardPage", students: "studentsPage", attendance: "attendancePage", statistics: "statisticsPage" };
    if (!pageIds[name]) return;
    Object.entries(pageIds).forEach(([key, id]) => { const page = document.getElementById(id); if (page) page.hidden = key !== name; });
    $$("[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === name));
    $$("[data-page-link]").forEach(link => link.classList.toggle("active", link.dataset.pageLink === name));
    if (name === "students") renderStudents();
    if (name === "attendance") renderAttendance();
    if (name === "statistics") renderStatistics();
  }
  function updateDashboard() {
    $("#totalCount").textContent = students.length;
    $("#yellowCount").textContent = students.filter(s => s.color === "สีเหลือง").length;
    $("#redCount").textContent = students.filter(s => s.color === "สีแดง").length;
    $("#presentCount").textContent = countStatus(localDateString(), "มา");
    $("#gradeSummary").replaceChildren();
    ["ม.1", "ม.2", "ม.3", "ม.4", "ม.5", "ม.6"].forEach(grade => {
      const item = document.createElement("div"); item.className = "grade-item";
      const title = document.createElement("strong"); title.textContent = grade;
      const count = document.createElement("span"); count.textContent = `${students.filter(s => s.grade === grade).length} คน`;
      item.append(title, count); $("#gradeSummary").append(item);
    });
  }
  function renderStudents() {
    const query = $("#searchInput").value.trim().toLocaleLowerCase("th");
    const filtered = studentsAtSelectedLevel().filter(student => (selectedColor === "ทั้งหมด" || student.color === selectedColor) && `${student.code} ${student.name} ${student.grade} ${student.room}`.toLocaleLowerCase("th").includes(query));
    const body = $("#studentList"); const fragment = document.createDocumentFragment();
    if (filtered.length === 0) {
      const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 6; cell.textContent = "ไม่พบรายชื่อนักเรียน"; row.append(cell); fragment.append(row);
    }
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    studentPage = Math.min(studentPage, pageCount - 1);
    filtered.slice(studentPage * PAGE_SIZE, (studentPage + 1) * PAGE_SIZE).forEach(student => {
      const row = document.createElement("tr");
      [student.code, student.name, student.grade, student.room].forEach(value => { const cell = document.createElement("td"); cell.textContent = value; row.append(cell); });
      const colorCell = document.createElement("td"); const pill = document.createElement("span"); pill.className = `color-pill ${student.color === "สีแดง" ? "red" : "yellow"}`; pill.textContent = student.color; colorCell.append(pill); row.append(colorCell);
      const actions = document.createElement("td"); actions.className = "actions-heading"; const wrapper = document.createElement("div"); wrapper.className = "row-actions";
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "text-button"; edit.textContent = "แก้ไข"; edit.addEventListener("click", () => openStudentDialog(student));
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "text-button delete"; remove.textContent = "ลบ"; remove.addEventListener("click", () => deleteStudent(student));
      wrapper.append(edit, remove); actions.append(wrapper); row.append(actions); fragment.append(row);
    });
    body.replaceChildren(fragment);
    updateFilterControls();
    $("#studentResultCount").textContent = `แสดง ${filtered.length} จาก ${studentsAtSelectedLevel().length} คน`;
    $("#studentPageLabel").textContent = `${studentPage + 1} / ${pageCount}`;
    $("#studentPrev").disabled = studentPage === 0; $("#studentNext").disabled = studentPage >= pageCount - 1;
  }
  function deleteStudent(student) {
    if (!window.confirm(`ต้องการลบข้อมูลของ ${student.name} ใช่หรือไม่?`)) return;
    students = students.filter(item => item.id !== student.id);
    Object.values(attendance).forEach(day => { if (day && typeof day === "object") delete day[student.id]; });
    saveStudents(); saveAttendance(); updateDashboard(); renderStudents(); renderAttendance(); renderStatistics(); showToast("ลบข้อมูลนักเรียนแล้ว");
  }
  function updateGradeOptions() {
    const level = $("#studentLevel").value; const grades = level === "ม.ต้น" ? ["ม.1", "ม.2", "ม.3"] : ["ม.4", "ม.5", "ม.6"];
    const select = $("#studentGrade"); const current = select.value; select.replaceChildren();
    grades.forEach(grade => { const option = document.createElement("option"); option.value = grade; option.textContent = grade; select.append(option); });
    if (grades.includes(current)) select.value = current;
  }
  function openStudentDialog(student = null) {
    $("#studentForm").reset(); $("#formError").textContent = ""; $("#studentId").value = student ? String(student.id) : "";
    $("#dialogTitle").textContent = student ? "แก้ไขข้อมูลนักเรียน" : "เพิ่มนักเรียน";
    $("#studentLevel").value = student?.level || "ม.ต้น"; updateGradeOptions();
    $("#studentCode").value = student?.code || ""; $("#studentName").value = student?.name || ""; $("#studentGrade").value = student?.grade || "ม.1";
    $("#studentRoom").value = student?.room || "1"; $("#studentColor").value = student?.color || "สีเหลือง";
    $("#studentDialog").showModal();
  }
  function submitStudent(event) {
    event.preventDefault(); const idValue = $("#studentId").value; const code = $("#studentCode").value.trim(); const name = $("#studentName").value.trim(); const room = $("#studentRoom").value.trim();
    if (!code || !name || !room) { $("#formError").textContent = "กรุณากรอกข้อมูลให้ครบทุกช่อง"; return; }
    if (students.some(s => s.code.toLocaleLowerCase() === code.toLocaleLowerCase() && String(s.id) !== idValue)) { $("#formError").textContent = "เลขประจำตัวนี้มีอยู่แล้ว"; return; }
    const student = { id: idValue ? Number(idValue) : Math.max(0, ...students.map(s => Number(s.id) || 0)) + 1, code, name, level: $("#studentLevel").value, grade: $("#studentGrade").value, room, color: $("#studentColor").value };
    if (idValue) students = students.map(s => s.id === student.id ? student : s); else students.push(student);
    saveStudents(); $("#studentDialog").close(); updateDashboard(); renderStudents(); renderAttendance(); renderStatistics(); showToast(idValue ? "บันทึกการแก้ไขแล้ว" : "เพิ่มนักเรียนแล้ว");
  }
  function splitImportLine(line) {
    if (line.includes("\t")) return line.split("\t").map(value => value.trim());
    const fields = []; let value = ""; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { fields.push(value.trim()); value = ""; }
      else value += char;
    }
    fields.push(value.trim());
    return fields;
  }
  function submitBulkStudents(event) {
    event.preventDefault();
    const text = $("#bulkStudentData").value.replace(/^\uFEFF/, "");
    const rows = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const seenCodes = new Set(students.map(student => String(student.code).trim()));
    const imported = []; let duplicateCount = 0; let invalidCount = 0;
    for (const [index, line] of rows.entries()) {
      const [codeValue = "", nameValue = "", classValue = "", colorValue = ""] = splitImportLine(line);
      const code = codeValue.trim(); const name = nameValue.trim();
      if (index === 0 && /เลข|รหัส|student/i.test(code)) continue;
      const classMatch = classValue.trim().match(/^(?:ม\.?\s*)?([1-6])\s*\/\s*(\d+)$/);
      if (!code || !name || !classMatch) { invalidCount++; continue; }
      if (seenCodes.has(code)) { duplicateCount++; continue; }
      seenCodes.add(code);
      const gradeNumber = Number(classMatch[1]);
      const color = /แดง|red/i.test(colorValue) ? "สีแดง" : /เหลือง|yellow/i.test(colorValue) ? "สีเหลือง" : $("#bulkColor").value;
      imported.push({
        id: 0, code, name,
        level: gradeNumber <= 3 ? "ม.ต้น" : "ม.ปลาย",
        grade: `ม.${gradeNumber}`,
        room: classMatch[2], color
      });
    }
    if (!imported.length) {
      $("#bulkError").textContent = invalidCount ? "อ่านข้อมูลไม่สำเร็จ ตรวจรูปแบบ เลขประจำตัว [แท็บ] ชื่อ [แท็บ] ม.1/6" : "เลขประจำตัวในรายการมีอยู่ในระบบแล้ว";
      return;
    }
    if (imported.length > 3000) { $("#bulkError").textContent = "เพิ่มได้ไม่เกิน 3,000 คนต่อครั้ง กรุณาแบ่งไฟล์เป็นชุดย่อย"; return; }
    let nextId = Math.max(0, ...students.map(student => Number(student.id) || 0));
    imported.forEach(student => { student.id = ++nextId; });
    students.push(...imported);
    saveStudents(); updateDashboard(); renderStudents(); renderAttendance(); renderStatistics();
    $("#bulkStudentDialog").close();
    const notes = [];
    if (duplicateCount) notes.push(`ข้ามเลขซ้ำ ${duplicateCount} คน`);
    if (invalidCount) notes.push(`ข้ามรูปแบบไม่ถูกต้อง ${invalidCount} แถว`);
    showToast(`เพิ่ม ${imported.length} คน${notes.length ? ` · ${notes.join(" · ")}` : ""}`);
  }
  async function loadBulkFile(event) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    $("#bulkStudentData").value = await file.text();
    $("#bulkError").textContent = `อ่านไฟล์ ${file.name} แล้ว กด “เพิ่มรายชื่อ” เพื่อบันทึก`;
  }
  function renderAttendance() {
    if (!$("#attendanceDate")) return; const date = $("#attendanceDate").value || localDateString(); $("#attendanceDate").value = date;
    const body = $("#attendanceList"); const fragment = document.createDocumentFragment();
    const visibleStudents = studentsAtSelectedLevel().filter(student => selectedColor === "ทั้งหมด" || student.color === selectedColor);
    const statusOptions = [["มา", "มา", "present"], ["ขาด", "ขาด", "absent"], ["ลา", "ลา", "leave"]];
    const pageCount = Math.max(1, Math.ceil(visibleStudents.length / PAGE_SIZE));
    attendancePage = Math.min(attendancePage, pageCount - 1);
    visibleStudents.slice(attendancePage * PAGE_SIZE, (attendancePage + 1) * PAGE_SIZE).forEach((student, pageIndex) => {
      const index = attendancePage * PAGE_SIZE + pageIndex;
      const row = document.createElement("tr");
      const numberCell = document.createElement("td"); numberCell.className = "attendance-number"; numberCell.textContent = String(index + 1); row.append(numberCell);
      const codeCell = document.createElement("td"); codeCell.textContent = student.code; row.append(codeCell);
      const nameCell = document.createElement("td"); nameCell.className = "attendance-name"; nameCell.textContent = student.name; row.append(nameCell);
      const gradeCell = document.createElement("td"); gradeCell.textContent = student.grade || "—"; row.append(gradeCell);
      const roomCell = document.createElement("td"); roomCell.textContent = student.room || "—"; row.append(roomCell);
      const statusCell = document.createElement("td"); const group = document.createElement("div"); group.className = "attendance-options"; group.setAttribute("role", "group"); group.setAttribute("aria-label", `สถานะการเข้าเรียนของ ${student.name}`);
      const savedStatus = statusFor(date, student.id);
      statusOptions.forEach(([value, label, tone]) => {
        const button = document.createElement("button"); button.type = "button"; button.className = `attendance-choice ${tone}${savedStatus === value ? " is-selected" : ""}`; button.textContent = label; button.dataset.status = value; button.setAttribute("aria-pressed", String(savedStatus === value));
        button.addEventListener("click", () => {
          saveAttendance(date, student.id, value);
          $$(".attendance-choice", group).forEach(choice => { const selected = choice === button; choice.classList.toggle("is-selected", selected); choice.setAttribute("aria-pressed", String(selected)); });
          updateDashboard(); renderStatistics(); updateAttendanceSummary(date);
        });
        group.append(button);
      });
      statusCell.append(group); row.append(statusCell); fragment.append(row);
    });
    body.replaceChildren(fragment);
    $("#attendanceResultCount").textContent = `นักเรียน ${visibleStudents.length} คน`;
    $("#attendancePageLabel").textContent = `${attendancePage + 1} / ${pageCount}`;
    $("#attendancePrev").disabled = attendancePage === 0; $("#attendanceNext").disabled = attendancePage >= pageCount - 1;
    updateAttendanceSummary(date);
    updateFilterControls();
  }
  function updateAttendanceSummary(date) {
    $("#attendanceSummary").replaceChildren();
    const scope = studentsAtSelectedLevel().filter(student => selectedColor === "ทั้งหมด" || student.color === selectedColor);
    [["มา", "มา", "present"], ["ขาด", "ขาด", "absent"], ["ลา", "ลา", "leave"]].forEach(([status, label, tone]) => { const pill = document.createElement("span"); pill.className = `status-pill ${tone}`; pill.textContent = `${label} ${scope.filter(student => statusFor(date, student.id) === status).length}`; $("#attendanceSummary").append(pill); });
  }
  function renderStatistics() {
    if (!$("#statisticsDate")) return; const date = $("#statisticsDate").value || localDateString(); $("#statisticsDate").value = date;
    $("#statisticsLabel").textContent = new Date(`${date}T00:00:00`).toLocaleDateString("th-TH", { dateStyle: "long" });
    const data = [["มาเรียน", "มา", "present"], ["ขาดเรียน", "ขาด", "absent"], ["ลา", "ลา", "leave"]];
    [["ม.ต้น", "junior"], ["ม.ปลาย", "senior"]].forEach(([level, prefix]) => {
      const levelStudents = students.filter(student => student.level === level);
      const cards = $(`#${prefix}StatsCards`); const bars = $(`#${prefix}Bars`);
      cards.replaceChildren(); bars.replaceChildren();
      $(`#${prefix}Total`).textContent = `นักเรียน ${levelStudents.length} คน`;
      data.forEach(([label, status, className]) => {
        const count = levelStudents.filter(student => statusFor(date, student.id) === status).length;
        const percent = levelStudents.length ? Math.round(count / levelStudents.length * 100) : 0;
        const card = document.createElement("article"); card.className = "stat-card"; const icon = document.createElement("span"); icon.className = `stat-icon ${className === "present" ? "green" : className === "absent" ? "red" : className === "late" ? "yellow" : "blue"}`; icon.textContent = className === "present" ? "✓" : "•";
        const details = document.createElement("div"); const title = document.createElement("p"); title.textContent = label; const value = document.createElement("strong"); value.textContent = count; const suffix = document.createElement("small"); suffix.textContent = `คน · ${percent}%`; details.append(title, value, suffix); card.append(icon, details); cards.append(card);
        const row = document.createElement("div"); row.className = "bar-row"; const name = document.createElement("span"); name.textContent = label; const track = document.createElement("div"); track.className = "bar-track"; const fill = document.createElement("div"); fill.className = `bar-fill ${className}`; fill.style.width = `${percent}%`; track.append(fill); const valueText = document.createElement("span"); valueText.textContent = `${count} คน (${percent}%)`; row.append(name, track, valueText); bars.append(row);
      });
    });
  }
  async function init() {
    $("#attendanceDate").value = localDateString(); $("#statisticsDate").value = localDateString();
    $$('[data-page]').forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));
    $$('[data-page-link]').forEach(link => link.addEventListener("click", () => showPage(link.dataset.pageLink)));
    $$('[data-level]').forEach(button => button.addEventListener("click", () => { selectedLevel = button.dataset.level; studentPage = 0; attendancePage = 0; renderStudents(); renderAttendance(); }));
    $$('[data-color]').forEach(button => button.addEventListener("click", () => { selectedColor = button.dataset.color; studentPage = 0; attendancePage = 0; renderStudents(); renderAttendance(); }));
    $("#searchInput").addEventListener("input", () => { studentPage = 0; renderStudents(); });
    $("#studentPrev").addEventListener("click", () => { studentPage--; renderStudents(); });
    $("#studentNext").addEventListener("click", () => { studentPage++; renderStudents(); });
    $("#attendancePrev").addEventListener("click", () => { attendancePage--; renderAttendance(); });
    $("#attendanceNext").addEventListener("click", () => { attendancePage++; renderAttendance(); });
    $("#bulkAddButton").addEventListener("click", () => { $("#bulkStudentData").value = ""; $("#bulkError").textContent = ""; $("#bulkStudentDialog").showModal(); });
    $("#bulkStudentForm").addEventListener("submit", submitBulkStudents);
    $("#closeBulkDialogButton").addEventListener("click", () => $("#bulkStudentDialog").close());
    $("#cancelBulkDialogButton").addEventListener("click", () => $("#bulkStudentDialog").close());
    $("#chooseBulkFileButton").addEventListener("click", () => $("#bulkFileInput").click());
    $("#bulkFileInput").addEventListener("change", loadBulkFile);
    $("#addStudentButton").addEventListener("click", () => openStudentDialog()); $("#studentLevel").addEventListener("change", updateGradeOptions);
    $("#studentForm").addEventListener("submit", submitStudent); $("#closeDialogButton").addEventListener("click", () => $("#studentDialog").close()); $("#cancelDialogButton").addEventListener("click", () => $("#studentDialog").close());
    $("#attendanceDate").addEventListener("change", renderAttendance); $("#statisticsDate").addEventListener("change", renderStatistics);
    try { await connectCloud(); }
    catch (error) {
      console.error("Supabase connection failed:", error);
      supabaseClient = null;
      $("#syncStatus").innerHTML = '<span class="dot"></span> เชื่อมฐานข้อมูลไม่สำเร็จ';
      showToast(`เชื่อมต่อไม่ได้: ${error?.message || "ตรวจสอบ URL, key และการตั้งค่าตาราง"}`);
    }
    saveStudents(); saveAttendance();
    updateDashboard(); renderStudents(); renderAttendance(); renderStatistics(); showPage("dashboard");
  }
  document.addEventListener("DOMContentLoaded", init, { once: true });
})();
