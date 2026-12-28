// ==================== [BẮT ĐẦU JS 1/30 - NHÓM 1A: STATE & HẰNG SỐ] ====================
const PROJS = ["HOD Auto", "HOD Manual", "Seatheat", "Lumbar", "SBR"];
const PROJS_WITH_OTHER = ["HOD Auto", "HOD Manual", "Seatheat", "Lumbar", "SBR", "Other"];
const COLORS = ["#00f5d4", "#00bbf9", "#fee440", "#9b5de5", "#f15bb5", "#94a3b8"];
const ADMIN_EDIT_PASS = "123456";
const DEFAULT_GAS_URL ="https://script.google.com/macros/s/AKfycbywrgsExmHWU7nt2LXrpHxOs07gKZX_4cbf7As1PxWWCKRqzbWQ8zIz08f92O6_qylkiw/exec";

localStorage.removeItem("tc01_hide_other");

const state = {
  gasUrl: localStorage.getItem("tc01_gas_url") || DEFAULT_GAS_URL,
  priceMode: localStorage.getItem("tc01_price_mode") || "SCRAP_WC",
  ippmMode: localStorage.getItem("tc01_ippm_mode") || "EOL_ONLY",
  hideUnassignedOther: true,
  hiddenMonths: JSON.parse(localStorage.getItem("tc01_hidden_months") || "[]"),
  master: JSON.parse(localStorage.getItem("tc01_master") || '{"target":[],"scrap":[],"price":[]}'),
  revenue: [],
  scrap: [],
  reworks: JSON.parse(localStorage.getItem("tc01_reworks") || "[]"),
  laborRates: JSON.parse(localStorage.getItem("tc01_labor_rates") || '[{"effectiveDate":"2026-01-01","ratePerHour":3.5,"note":"Mức lương chuẩn mặc định"}]'),
  history: JSON.parse(localStorage.getItem("tc01_hist") || "[]"),
  kaizens: JSON.parse(localStorage.getItem("tc01_kaizen") || "[]"),
  auditLogs: JSON.parse(localStorage.getItem("tc01_audit_logs") || "[]"),
  staged: { master: null, revenue: null, scrap: null },
  charts: {},
  currentDeepRows: []
};
// ==================== [KẾT THÚC JS 1/30] ====================

// ==================== [BẮT ĐẦU JS 2/30 - NHÓM 1B: FILTER STATE & CACHE] ====================
const savedCustomCodes = JSON.parse(localStorage.getItem("tc01_custom_codes") || '["KT", "KS"]');
const multiFilterState = {
  months: Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")),
  weeks: Array.from({ length: 53 }, (_, i) => String(i + 1).padStart(2, "0")),
  projects: [...PROJS],
  allCodes: [...savedCustomCodes],
  codes: [...savedCustomCodes]
};

const _perfCache = {
  enrichedKey: "",
  enrichedScrap: [],
  activeKey: "",
  activeResult: null,
  renderTimer: null
};
// ==================== [KẾT THÚC JS 2/30] ====================


// ==================== [BẮT ĐẦU JS 3/30 - NHÓM 1C: KHO LƯU TRỮ INDEXEDDB] ====================
const TC01_IDB = {
  dbName: "TC01_Quality_Storage_V2",
  storeName: "kv_store",
  open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject("No IndexedDB");
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async set(key, val) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {}
  },
  async get(key) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readonly");
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (e) { return null; }
  }
};
// ==================== [KẾT THÚC JS 3/30] ====================

// ==================== [BẮT ĐẦU JS 4A/30 - NHÓM 2A: TIỆN ÍCH CHUẨN HÓA & SỬA/XÓA TRỰC TIẾP] ====================
function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { el.style.display = "none"; }, 3600);
}

function cleanPart(v) {
  return String(v || "").trim().toUpperCase().replace(/\s+/g, "");
}

function normGroup(raw) {
  const s = String(raw || "").toLowerCase().trim();
  if (s.includes("auto")) return "HOD Auto";
  if (s.includes("manual")) return "HOD Manual";
  if (s.includes("seat") || s.includes("heat")) return "Seatheat";
  if (s.includes("lumbar")) return "Lumbar";
  if (s.includes("sbr")) return "SBR";
  return "Other";
}

function getCurrentAdminPass() {
  return localStorage.getItem("tc01_admin_pass") || ADMIN_EDIT_PASS;
}

function verifyAdminEditPass() {
  const pwd = prompt("🔒 Nhập MẬT KHẨU QUẢN TRỊ để thực hiện thao tác này:");
  if (pwd === null) return false;
  if (pwd.trim() !== getCurrentAdminPass()) {
    alert("❌ Sai mật khẩu! Thao tác bị từ chối.");
    return false;
  }
  return true;
}

window.handleDirectRowAction = async function(op, prodDate, partNo, wc, scrapQty, reason) {
  if (!verifyAdminEditPass()) return;
  const cleanP = cleanPart(partNo);
  const wcNum = Number(wc || 0);

  if (op === "edit") {
    const curRow = state.scrap.find(r => cleanPart(r.partNo) === cleanP && Number(r.wc || 0) === wcNum)
      || state.revenue.find(r => cleanPart(r.partNo) === cleanP);
    const curProj = curRow ? normGroup(curRow.type) : "Other";
    const curPrice = lookupEffectiveUnitPrice(cleanP, wcNum, prodDate, state.priceMode);

    const newProjRaw = prompt(
      `✏️ GÁN DỰ ÁN CHO MÃ [${cleanP}] (WC ${wcNum}):\nNhập 1 trong 5 tên: HOD Auto | HOD Manual | Seatheat | Lumbar | SBR`,
      curProj
    );
    if (newProjRaw === null) return;
    const newType = normGroup(newProjRaw);

    const newPriceRaw = prompt(
      `💲 ĐƠN GIÁ SCRAP ($) CHO [${cleanP}] (WC ${wcNum}) — Để nguyên nếu không đổi:`,
      String(curPrice || 0)
    );
    if (newPriceRaw === null) return;
    const newPrice = Number(newPriceRaw) || 0;
    const effDate = prodDate || new Date().toISOString().slice(0, 10);

    // Cập nhật trên Web (Master + Revenue + Scrap)
    let foundMs = false;
    (state.master.scrap || []).forEach(s => {
      if (cleanPart(s.partNo) === cleanP && (Number(s.wc || 0) === wcNum || wcNum === 0)) {
        s.type = newType;
        if (newPrice > 0) { s.scrapPrice = newPrice; s.effectiveDate = effDate; }
        foundMs = true;
      }
    });
    if (!foundMs) {
      if (!Array.isArray(state.master.scrap)) state.master.scrap = [];
      state.master.scrap.push({ projectCode: "", partNo: cleanP, type: newType, wc: wcNum, scrapPrice: newPrice, effectiveDate: effDate });
    }

    state.revenue.forEach(r => { if (cleanPart(r.partNo) === cleanP) r.type = newType; });
    state.scrap.forEach(s => { if (cleanPart(s.partNo) === cleanP) s.type = newType; });

    _perfCache.enrichedKey = "";
    _perfCache.activeKey = "";
    saveCache();
    if (typeof recordIsoAudit === "function") {
      recordIsoAudit("ISO 7.5 • Gán Dự án", `Gán mã [${cleanP}] -> ${newType} (Giá: $${newPrice})`, cleanP);
    }
    renderAll();
    toast(`✅ Đã gán [${cleanP}] vào dự án ${newType}!`);

    if (state.gasUrl && state.gasUrl.startsWith("http")) {
      await fetch(state.gasUrl, {
        method: "POST", mode: "no-cors",
        body: JSON.stringify({ action: "updateSummaryRow", op: "edit", prodDate, partNo: cleanP, wc: wcNum, reason, newType, newPrice, effDate })
      });
    }
  } else if (op === "delete") {
    if (!confirm(`⚠️ Xác nhận XÓA dòng lỗi [${cleanP} - Ngày ${prodDate}]?`)) return;
    state.scrap = state.scrap.filter(r => !(
      r.prodDate === prodDate && cleanPart(r.partNo) === cleanP && Number(r.wc || 0) === wcNum &&
      (!reason || String(r.reason || "").trim() === String(reason).trim())
    ));

    _perfCache.enrichedKey = "";
    _perfCache.activeKey = "";
    saveCache();
    if (typeof recordIsoAudit === "function") {
      recordIsoAudit("ISO 7.5 • Xóa dòng dữ liệu", `Xóa dòng [${cleanP}] ngày ${prodDate}`, cleanP);
    }
    renderAll();
    toast(`🗑️ Đã xóa dòng [${cleanP}]!`);

    if (state.gasUrl && state.gasUrl.startsWith("http")) {
      await fetch(state.gasUrl, {
        method: "POST", mode: "no-cors",
        body: JSON.stringify({ action: "updateSummaryRow", op: "delete", prodDate, partNo: cleanP, wc: wcNum, reason })
      });
    }
  }
};

// ==================== [BẮT ĐẦU JS 4B/30 - NHÓM 2B: REWORK HÒA VỐN TỰ ĐỘNG & XÓA HÀNG LOẠT] ====================
function getEffectiveLaborRate(targetDate) {
  const dt = String(targetDate || "9999-12-31").slice(0, 10);
  const list = Array.isArray(state.laborRates) && state.laborRates.length
    ? state.laborRates.slice()
    : [{ effectiveDate: "1900-01-01", ratePerHour: 3.5, note: "Mặc định" }];

  list.sort((a, b) => String(a.effectiveDate || "1900-01-01").localeCompare(String(b.effectiveDate || "1900-01-01")));
  let best = list[0];
  for (const item of list) {
    if (String(item.effectiveDate || "1900-01-01").slice(0, 10) <= dt) {
      best = item;
    }
  }
  return Number(best?.ratePerHour || 3.5);
}

window.handleReworkRowAction = async function(prodDate, partNo, wc, currentScrapQty, reason) {
  if (!verifyAdminEditPass()) return;

  const cleanP = cleanPart(partNo);
  const maxQty = Number(currentScrapQty || 0);
  if (maxQty <= 0) return toast("⚠️ Dòng này không còn số lượng Scrap để Rework!");

  const sampleRow = state.scrap.find(r => r.prodDate === prodDate && cleanPart(r.partNo) === cleanP && Number(r.wc) === Number(wc));
  const estUnitPrice = (sampleRow && Number(sampleRow.scrapQty || 0) > 0)
    ? (Number(sampleRow.scrapCost || 0) / Number(sampleRow.scrapQty))
    : lookupEffectiveUnitPrice(cleanP, wc, prodDate);
  const todayIso = new Date().toISOString().slice(0, 10);
  const curLaborRate = getEffectiveLaborRate(todayIso);
  const breakEvenSec = curLaborRate > 0 ? Math.floor((estUnitPrice / curLaborRate) * 3600) : 0;

  const inpQty = prompt(
    `🔧 BƯỚC 1/4 — NHẬP SỐ LƯỢNG REWORK ĐƯỢC (Tối đa ${maxQty} pcs) cho [${cleanP}]:\n` +
    `💡 Đơn giá Scrap: $${estUnitPrice.toFixed(3)}/pc | Lương công: $${curLaborRate.toFixed(2)}/h\n` +
    `⏱️ Điểm hòa vốn tối đa: ${breakEvenSec} giây/pc (Sửa dưới ${breakEvenSec}s mới CÓ LỢI)`,
    String(maxQty)
  );
  if (inpQty === null) return;
  const rwQty = Number(inpQty);
  if (isNaN(rwQty) || rwQty <= 0 || rwQty > maxQty) {
    return alert(`❌ Số lượng Rework phải nằm trong khoảng từ 1 đến ${maxQty} pcs!`);
  }

  const defaultSec = breakEvenSec > 0 ? Math.min(30, Math.max(5, Math.floor(breakEvenSec * 0.5))) : 30;
  const inpSec = prompt(
    `⏱️ BƯỚC 2/4 — THỜI GIAN TIÊU CHUẨN REWORK (Giây / 1 pcs) cho [${cleanP}]:\n` +
    `⚠️ Ngưỡng hòa vốn: ${breakEvenSec} giây/pc (Nhập > ${breakEvenSec}s sẽ bị LỖ tiền công!)`,
    String(defaultSec)
  );
  if (inpSec === null) return;
  const secPerPc = Number(inpSec);
  if (isNaN(secPerPc) || secPerPc < 0) {
    return alert("❌ Thời gian tiêu chuẩn (giây/pcs) phải >= 0!");
  }

  const inpPic = prompt("👤 BƯỚC 3/4 — Nhập tên / mã Người thực hiện Rework (PIC):", "");
  if (inpPic === null || !inpPic.trim()) return alert("❌ Bắt buộc nhập Người thực hiện Rework!");

  const inpDate = prompt("📅 BƯỚC 4/4 — Nhập Ngày sửa Rework (YYYY-MM-DD):", todayIso);
  if (inpDate === null || !inpDate.trim()) return;
  const rwDate = inpDate.trim();

  const laborRate = getEffectiveLaborRate(rwDate);
  let updatedUnitPrice = estUnitPrice;
  let projGroup = "Other";

  state.scrap.forEach(r => {
    if (r.prodDate === prodDate && cleanPart(r.partNo) === cleanP && Number(r.wc) === Number(wc) && (!reason || String(r.reason || "").trim() === reason)) {
      const oldQty = Number(r.scrapQty || 0);
      updatedUnitPrice = oldQty > 0 ? (Number(r.scrapCost || 0) / oldQty) : estUnitPrice;
      projGroup = normGroup(r.type);
      const remainScrap = Math.max(0, oldQty - rwQty);
      r.scrapQty = remainScrap;
      r.reworkQty = (Number(r.reworkQty || 0)) + rwQty;
      r.reworkPic = inpPic.trim();
      r.reworkDate = rwDate;
      r.scrapCost = remainScrap * updatedUnitPrice;
    }
  });

  const scrapSaved = Number((rwQty * updatedUnitPrice).toFixed(4));
  const totalHours = Number(((rwQty * secPerPc) / 3600).toFixed(4));
  const reworkCost = Number((totalHours * laborRate).toFixed(4));
  const netBenefit = Number((scrapSaved - reworkCost).toFixed(4));

  const rwRecord = {
    id: String(Date.now()),
    reworkDate: rwDate,
    prodDate,
    partNo: cleanP,
    project: projGroup,
    wc: Number(wc),
    reason: reason || "",
    reworkQty: rwQty,
    unitScrapPrice: Number(updatedUnitPrice.toFixed(4)),
    secPerPc,
    laborRatePerHour: laborRate,
    scrapSaved,
    reworkCost,
    netBenefit,
    pic: inpPic.trim()
  };

  state.reworks.unshift(rwRecord);
  localStorage.setItem("tc01_reworks", JSON.stringify(state.reworks));

  _perfCache.enrichedKey = "";
  _perfCache.activeKey = "";
  saveCache();

  const evalLabel = netBenefit >= 0 ? `CÓ LỢI +$${netBenefit.toFixed(2)}` : `KHÔNG LỢI -$${Math.abs(netBenefit).toFixed(2)}`;
  if (typeof recordIsoAudit === "function") {
    recordIsoAudit("ISO 8.7 • Rework & Hiệu quả", `Rework ${rwQty} pcs [${cleanP}] (${secPerPc}s/pc vs Hòa vốn ${breakEvenSec}s) -> ${evalLabel}`, cleanP);
  }
  renderAll();
  toast(`✅ Rework ${rwQty} pcs [${cleanP}]: Cứu $${scrapSaved.toFixed(2)} - Công $${reworkCost.toFixed(2)} = ${evalLabel}`);

  if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
    await fetch(state.gasUrl, {
      method: "POST", mode: "no-cors",
      body: JSON.stringify({
        action: "updateSummaryRow", op: "rework",
        prodDate, partNo: cleanP, wc: Number(wc), reason,
        reworkQty: rwQty, reworkPic: inpPic.trim(), reworkDate: rwDate,
        reworkRecord: rwRecord
      })
    });
  }
};

window.handleBulkDeleteDeepRows = async function() {
  const checkedBoxes = Array.from(document.querySelectorAll(".deep-row-chk:checked"));
  if (!checkedBoxes.length) return toast("⚠️ Vui lòng tích chọn ít nhất 1 dòng cần xóa!");

  if (!verifyAdminEditPass()) return;
  if (!confirm(`⚠️ Xác nhận XÓA VĨNH VIỄN ${checkedBoxes.length} dòng đã chọn khỏi Dashboard & Google Sheet?`)) return;

  const targets = checkedBoxes.map(cb => ({
    prodDate: cb.dataset.date,
    partNo: cleanPart(cb.dataset.part),
    wc: Number(cb.dataset.wc || 0),
    reason: cb.dataset.reason || ""
  }));

  state.scrap = state.scrap.filter(r => {
    const rPart = cleanPart(r.partNo);
    const rWc = Number(r.wc || 0);
    const rReason = String(r.reason || "").trim();
    return !targets.some(t => t.prodDate === r.prodDate && t.partNo === rPart && t.wc === rWc && (!t.reason || t.reason === rReason));
  });

  _perfCache.enrichedKey = "";
  _perfCache.activeKey = "";
  saveCache();
  if (typeof recordIsoAudit === "function") {
    recordIsoAudit("ISO 7.5 • Xóa hàng loạt", `Xóa ${targets.length} dòng dữ liệu từ bảng phân tích`, `${targets.length} dòng`);
  }
  document.getElementById("eventDeepModal").style.display = "none";
  renderAll();
  toast(`🗑️ Đã xóa ${targets.length} dòng đã chọn!`);

  if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
    await fetch(state.gasUrl, {
      method: "POST", mode: "no-cors",
      body: JSON.stringify({
        action: "updateSummaryRow", op: "bulkDelete", items: targets
      })
    });
  }
};
// ==================== [KẾT THÚC JS 4B/30] ====================
// ==================== [BẮT ĐẦU JS 5/30 - ĐỒNG BỘ 15 PHÚT, CHECK DỮ LIỆU MỚI & BỘ LỌC] ====================
const SYNC_INTERVAL_SEC = 15 * 60;
let _syncCountdown = SYNC_INTERVAL_SEC;
let _lastSheetFingerprint = "";
let _isSyncingNow = false;
let _filterSyncCooldown = 0;

function computeDataFingerprint(payload) {
  if (!payload) return "";
  const revLen = Array.isArray(payload.revenue) ? payload.revenue.length : 0;
  const scrLen = Array.isArray(payload.scrap) ? payload.scrap.length : 0;
  const kzLen  = Array.isArray(payload.kaizens) ? payload.kaizens.length : 0;
  const lastRev = revLen ? JSON.stringify(payload.revenue[revLen - 1]) : "";
  const lastScr = scrLen ? JSON.stringify(payload.scrap[scrLen - 1]) : "";
  return `${revLen}|${scrLen}|${kzLen}|${lastRev}|${lastScr}`;
}

async function checkSheetHasNewData() {
  if (_isSyncingNow || !state.gasUrl) return;
  try {
    const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
    const sep = state.gasUrl.includes("?") ? "&" : "?";
    const res = await fetch(`${state.gasUrl}${sep}action=getAll&year=${encodeURIComponent(yr)}&t=${Date.now()}`, { redirect: "follow" });
    if (!res.ok) return;
    const data = await res.json();
    if (!data || data.status !== "success") return;

    const newFp = computeDataFingerprint(data);
    if (_lastSheetFingerprint && newFp !== _lastSheetFingerprint) {
      _lastSheetFingerprint = newFp;
      syncSheet(false);
      _syncCountdown = SYNC_INTERVAL_SEC;
      toast("🔔 Phát hiện dữ liệu mới từ Google Sheet — Đã tự động cập nhật!");
    } else if (!_lastSheetFingerprint) {
      _lastSheetFingerprint = newFp;
    }
  } catch (_) {}
}

function triggerSmartFilterSync() {
  const now = Date.now();
  if (now - _filterSyncCooldown < 15000) return;
  _filterSyncCooldown = now;
  checkSheetHasNewData();
}

function startClockAndSyncTimer() {
  if (window._tc01ClockTimer) clearInterval(window._tc01ClockTimer);
  _syncCountdown = SYNC_INTERVAL_SEC;

  window._tc01ClockTimer = setInterval(() => {
    const now = new Date();
    const clockEl = document.getElementById("liveClock");
    if (clockEl) clockEl.textContent = now.toLocaleTimeString("vi-VN");

    _syncCountdown--;
    const mm = String(Math.floor(Math.max(0, _syncCountdown) / 60)).padStart(2, "0");
    const ss = String(Math.max(0, _syncCountdown) % 60).padStart(2, "0");
    const statusEl = document.getElementById("syncStatusText") || document.getElementById("lblSyncStatus");
    if (statusEl && !_isSyncingNow) {
      statusEl.textContent = `🔄 Tự động sau ${mm}:${ss}`;
    }

    if (_syncCountdown > 0 && _syncCountdown % 60 === 0) {
      checkSheetHasNewData();
    }

    if (_syncCountdown <= 0) {
      _syncCountdown = SYNC_INTERVAL_SEC;
      syncSheet(true);
    }
  }, 1000);
}
// ==================== [KẾT THÚC JS 5/30] ====================

// ==================== [BẮT ĐẦU JS 6/30 - NHÓM 2C: CACHE, XLSX, THEME & HIỆU ỨNG BIỂU ĐỒ] ====================
function saveCache() {
  clearTimeout(window._saveCacheTimer);
  window._saveCacheTimer = setTimeout(async () => {
    await TC01_IDB.set("tc01_full_snapshot", {
      master: state.master,
      revenue: state.revenue,
      scrap: state.scrap,
      reworks: state.reworks,
      laborRates: state.laborRates,
      history: state.history,
      kaizens: state.kaizens,
      auditLogs: state.auditLogs
    });
    try {
      localStorage.setItem("tc01_master", JSON.stringify(state.master));
      localStorage.setItem("tc01_reworks", JSON.stringify(state.reworks));
      localStorage.setItem("tc01_labor_rates", JSON.stringify(state.laborRates));
      localStorage.setItem("tc01_hist", JSON.stringify(state.history.slice(0, 30)));
      localStorage.setItem("tc01_kaizen", JSON.stringify(state.kaizens));
      localStorage.setItem("tc01_audit_logs", JSON.stringify(state.auditLogs));
    } catch (e) {}
  }, 250);
}

async function ensureXlsxLoaded() {
  if (typeof XLSX !== "undefined") return;
  const cdns = [
    "https://jsdelivr.net",
    "https://cloudflare.com"
  ];
  for (const url of cdns) {
    try {
      await new Promise((resolve, reject) => {
        const sc = document.createElement("script");
        sc.src = url;
        sc.onload = resolve;
        sc.onerror = reject;
        document.head.appendChild(sc);
      });
      if (typeof XLSX !== "undefined") return;
    } catch (e) {}
  }
  throw new Error("Không tải được thư viện Excel (XLSX). Vui lòng kiểm tra mạng!");
}

function applyTheme(mode) {
  const isLight = mode === "light";
  document.body.classList.toggle("light-theme", isLight);
  localStorage.setItem("tc01_theme", mode);
  const iconEl = document.getElementById("themeIcon");
  const lblEl  = document.getElementById("themeLabel");
  if (iconEl) iconEl.textContent = isLight ? "🌙" : "☀️";
  if (lblEl)  lblEl.textContent  = isLight ? "Tối" : "Sáng";
  if (typeof Chart !== "undefined") {
    Chart.defaults.color = isLight ? "#1e293b" : "#e2e8f0";
    Chart.defaults.borderColor = isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(56, 189, 248, 0.15)";
  }
  if (typeof renderAll === "function") renderAll();
}

function formatChartDateShort(isoStr) {
  const m = String(isoStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoStr;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])}/${months[Number(m[2]) - 1] || m[2]}`;
}

if (typeof Chart !== "undefined") {
  Chart.register({
    id: "modernAreaLineStyler",
    beforeUpdate(chart) {
      const xScale = chart?.options?.scales?.x;
      if (xScale) {
        if (!xScale.ticks) xScale.ticks = {};
        if (!xScale.ticks._shortDatePatched) {
          xScale.ticks.callback = function(val) {
            const rawLabel = this.getLabelForValue ? this.getLabelForValue(val) : val;
            return formatChartDateShort(rawLabel);
          };
          xScale.ticks.maxRotation = 0;
          xScale.ticks.autoSkipPadding = 10;
          xScale.ticks._shortDatePatched = true;
        }
      }
      const datasets = chart?.data?.datasets || [];
      datasets.forEach((ds, idx) => {
        const isLine = ds.type === "line" || chart.config.type === "line";
        const isDashedLimit = Array.isArray(ds.borderDash) && ds.borderDash.length > 0;
        if (!isLine || isDashedLimit) return;
        const palette = [
          { line: "#00f5d4", top: "rgba(0, 245, 212, 0.42)", mid: "rgba(0, 187, 249, 0.14)", bot: "rgba(0, 245, 212, 0.0)" },
          { line: "#8b5cf6", top: "rgba(139, 92, 246, 0.38)", mid: "rgba(168, 85, 247, 0.12)", bot: "rgba(139, 92, 246, 0.0)" },
          { line: "#38bdf8", top: "rgba(56, 189, 248, 0.36)", mid: "rgba(56, 189, 248, 0.10)", bot: "rgba(56, 189, 248, 0.0)" }
        ];
        const theme = palette[idx % palette.length];
        ds.tension = 0.44;
        ds.borderWidth = 2.6;
        ds.borderColor = theme.line;
        ds.fill = "origin";
        ds.pointRadius = 3.5;
        ds.pointHoverRadius = 6;
        ds.pointBorderColor = "#ffffff";
        ds.pointBorderWidth = 1.6;
        if (!Array.isArray(ds.backgroundColor)) ds.pointBackgroundColor = theme.line;
        ds.backgroundColor = function(context) {
          const { ctx, chartArea } = context.chart;
          if (!chartArea) return theme.top;
          const grad = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          grad.addColorStop(0, theme.top);
          grad.addColorStop(0.55, theme.mid);
          grad.addColorStop(1, theme.bot);
          return grad;
        };
      });
    },
    afterDatasetsDraw(chart) {
      const active = chart.getActiveElements?.();
      if (!active || !active.length || !chart.chartArea) return;
      const xPos = active[0].element.x;
      chart.ctx.save();
      chart.ctx.beginPath();
      chart.ctx.moveTo(xPos, chart.chartArea.top);
      chart.ctx.lineTo(xPos, chart.chartArea.bottom);
      chart.ctx.lineWidth = 1.2;
      chart.ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      chart.ctx.stroke();
      chart.ctx.restore();
    }
  });
}
// ==================== [KẾT THÚC JS 6/30] ====================

// ==================== [BẮT ĐẦU JS 7/30 - NHÓM 3A: MULTI-SELECT DROPDOWN UI] ====================
function createMultiSelectUI(wrapId, items, stateKey, allLabel, allowCustomCode = false) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return;

  const selectedSet = new Set(multiFilterState[stateKey]);
  const validValues = items.map(x => x.value);
  const activeCount = validValues.filter(v => selectedSet.has(v)).length;

  let btnLabel = allLabel;
  if (activeCount === 0) btnLabel = `🚫 Chưa chọn (${allLabel})`;
  else if (activeCount < validValues.length) {
    btnLabel = activeCount === 1
      ? items.find(x => selectedSet.has(x.value))?.label
      : `✅ Đã chọn ${activeCount}/${validValues.length}`;
  }

  const wasOpen = wrap.querySelector(".ms-panel")?.classList.contains("open");
  wrap.innerHTML = `
    <div class="input-glass ms-trigger" onclick="toggleMsPanel('${wrapId}', event)">
      <span>${btnLabel}</span>
      <span style="font-size:10px">▼</span>
    </div>
    <div class="ms-panel ${wasOpen ? "open" : ""}" onclick="event.stopPropagation()">
      <div class="ms-actions">
        <button type="button" class="ms-btn-act" onclick="setAllMsItems('${stateKey}', true)">✅ Chọn tất cả</button>
        <button type="button" class="ms-btn-act ms-btn-clear" onclick="setAllMsItems('${stateKey}', false)">❌ Tắt tất cả</button>
      </div>
      ${allowCustomCode ? `
        <div style="padding-bottom:5px;border-bottom:1px solid rgba(255,255,255,0.12)">
          <button type="button" class="ms-btn-act" style="width:100%;font-weight:700" onclick="promptAddFilterCode()">➕ Thêm Code lỗi mới</button>
        </div>
      ` : ""}
      <div class="ms-list">
        ${items.map(it => `
          <label class="ms-item" style="justify-content:space-between">
            <span style="display:inline-flex;align-items:center;gap:8px">
              <input type="checkbox" value="${it.value}" ${selectedSet.has(it.value) ? "checked" : ""}
                onchange="onMsCheckboxChange('${stateKey}', '${it.value}', this.checked)">
              <span>${it.label}</span>
            </span>
            ${allowCustomCode && it.value !== "KT" && it.value !== "KS"
              ? `<span onclick="event.preventDefault();removeCustomFilterCode('${it.value}')" style="color:#ef4444;font-weight:800;padding:0 4px" title="Xóa code">✖</span>`
              : ""}
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

function toggleMsPanel(wrapId, e) {
  e.stopPropagation();
  const targetPanel = document.querySelector(`#${wrapId} .ms-panel`);
  const isOpening = targetPanel && !targetPanel.classList.contains("open");
  document.querySelectorAll(".ms-panel").forEach(p => p.classList.remove("open"));
  if (isOpening) targetPanel.classList.add("open");
}

document.addEventListener("click", () => {
  document.querySelectorAll(".ms-panel").forEach(p => p.classList.remove("open"));
});
// ==================== [KẾT THÚC JS 7/30] ====================

// ==================== [BẮT ĐẦU JS 8/30 - NHÓM 3B: ĐỒNG BỘ THÁNG -> TUẦN & BỘ LỌC CODE] ====================
if (typeof getIsoWeekNumber === "undefined") {
  window.getIsoWeekNumber = function(dateStr) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 1;
    const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    return Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  };
}

if (typeof getWeeksInSelectedMonths === "undefined") {
  window.getWeeksInSelectedMonths = function(yearStr, monthsArr) {
    const yr = Number(yearStr) || new Date().getFullYear();
    const weekSet = new Set();
    (monthsArr || []).forEach(mStr => {
      const m = Number(mStr);
      if (m < 1 || m > 12) return;
      const daysInMonth = new Date(yr, m, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        const dtStr = `${yr}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const w = String(getIsoWeekNumber(dtStr)).padStart(2, "0");
        weekSet.add(w);
      }
    });
    return Array.from(weekSet).sort();
  };
}

function getAvailableProjectOptions() {
  return state.hideUnassignedOther ? [...PROJS] : [...PROJS_WITH_OTHER];
}

function syncAllMultiSelectControls() {
  const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
  const monthItems = Array.from({ length: 12 }, (_, i) => ({
    value: String(i + 1).padStart(2, "0"),
    label: `Tháng ${i + 1}`
  }));
  createMultiSelectUI("msWrapMonth", monthItems, "months", "📅 Tất cả Tháng");

  const allowedWeeks = multiFilterState.months.length ? getWeeksInSelectedMonths(yr, multiFilterState.months) : [];
  const weekItems = allowedWeeks.map(w => ({ value: w, label: `Tuần ${w}` }));
  createMultiSelectUI("msWrapWeek", weekItems, "weeks", "🗓️ Tất cả Tuần");

  const availProjs = getAvailableProjectOptions();
  if (state.hideUnassignedOther) {
    multiFilterState.projects = multiFilterState.projects.filter(p => p !== "Other");
  }
  const projItems = availProjs.map(p => ({ value: p, label: p }));
  createMultiSelectUI("msWrapProject", projItems, "projects", "🏭 Tất cả Dự án");

  const projWrap = document.getElementById("msWrapProject");
  if (projWrap && !document.getElementById("msWrapCode")) {
    const codeWrap = document.createElement("div");
    codeWrap.id = "msWrapCode";
    codeWrap.className = "ms-wrap";
    projWrap.insertAdjacentElement("afterend", codeWrap);
  }
  const codeItems = multiFilterState.allCodes.map(c => ({ value: c, label: `Code: ${c}` }));
  createMultiSelectUI("msWrapCode", codeItems, "codes", "🏷️ Tất cả Code", true);
}

window.promptAddFilterCode = function() {
  const raw = prompt("🏷️ Nhập mã Code cần thêm vào bộ lọc (ví dụ: KQ, KP, 30H...):");
  if (!raw) return;
  const code = raw.trim().toUpperCase();
  if (!code) return;
  if (!multiFilterState.allCodes.includes(code)) {
    multiFilterState.allCodes.push(code);
    localStorage.setItem("tc01_custom_codes", JSON.stringify(multiFilterState.allCodes));
  }
  if (!multiFilterState.codes.includes(code)) {
    multiFilterState.codes.push(code);
  }
  syncAllMultiSelectControls();
  renderAll();
  if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
  toast(`✅ Đã thêm và chọn lọc Code [${code}]!`);
};

window.removeCustomFilterCode = function(code) {
  multiFilterState.allCodes = multiFilterState.allCodes.filter(c => c !== code);
  multiFilterState.codes = multiFilterState.codes.filter(c => c !== code);
  localStorage.setItem("tc01_custom_codes", JSON.stringify(multiFilterState.allCodes));
  syncAllMultiSelectControls();
  renderAll();
  if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
  toast(`🗑️ Đã xóa Code [${code}] khỏi danh sách lọc!`);
};

function onMsCheckboxChange(stateKey, val, isChecked) {
  const set = new Set(multiFilterState[stateKey]);
  if (isChecked) set.add(val);
  else set.delete(val);
  multiFilterState[stateKey] = Array.from(set);

  if (stateKey === "months") {
    const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
    multiFilterState.weeks = getWeeksInSelectedMonths(yr, multiFilterState.months);
  }
  const exactD = document.getElementById("selExactDate");
  if (exactD && exactD.value) exactD.value = "";

  syncAllMultiSelectControls();
  renderAll();
  if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
}

function setAllMsItems(stateKey, selectAll) {
  const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
  if (stateKey === "months") {
    multiFilterState.months = selectAll ? Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")) : [];
    multiFilterState.weeks = selectAll ? getWeeksInSelectedMonths(yr, multiFilterState.months) : [];
  } else if (stateKey === "weeks") {
    const allowedWeeks = multiFilterState.months.length ? getWeeksInSelectedMonths(yr, multiFilterState.months) : [];
    multiFilterState.weeks = selectAll ? [...allowedWeeks] : [];
  } else if (stateKey === "projects") {
    multiFilterState.projects = selectAll ? getAvailableProjectOptions() : [];
  } else if (stateKey === "codes") {
    multiFilterState.codes = selectAll ? [...multiFilterState.allCodes] : [];
  }
  const exactD = document.getElementById("selExactDate");
  if (exactD && exactD.value) exactD.value = "";

  syncAllMultiSelectControls();
  renderAll();
  if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
  toast(selectAll ? "✅ Đã chọn tất cả mục lọc!" : "❌ Đã bỏ chọn tất cả mục lọc!");
}
// ==================== [KẾT THÚC JS 8/30] ====================

// ==================== [BẮT ĐẦU JS 9/30 - NHÓM 3C: BỘ ĐỆM ĐƠN GIÁ SCRAP SIÊU TỐC O(1)] ====================
let _priceIndexCache = { sig: "", scrapMap: new Map(), stdMap: new Map() };

function getIndexedPriceMaps() {
  const sLen = state.master.scrap?.length || 0;
  const pLen = state.master.price?.length || 0;
  const sig = `${sLen}_${pLen}`;
  if (_priceIndexCache.sig === sig) return _priceIndexCache;

  const scrapMap = new Map();
  if (Array.isArray(state.master.scrap)) {
    for (let i = 0; i < state.master.scrap.length; i++) {
      const s = state.master.scrap[i];
      const pr = Number(s.scrapPrice || 0);
      if (pr <= 0) continue;
      const key = `${cleanPart(s.partNo)}_${Number(s.wc || 0)}`;
      if (!scrapMap.has(key)) scrapMap.set(key, []);
      scrapMap.get(key).push({ eff: String(s.effectiveDate || "1900-01-01").slice(0, 10), price: pr });
    }
    scrapMap.forEach(arr => arr.sort((a, b) => b.eff.localeCompare(a.eff)));
  }

  const stdMap = new Map();
  if (Array.isArray(state.master.price)) {
    for (let i = 0; i < state.master.price.length; i++) {
      const p = state.master.price[i];
      const pr = Number(p.price || 0);
      if (pr <= 0) continue;
      const key = cleanPart(p.partNo);
      if (!stdMap.has(key)) stdMap.set(key, []);
      stdMap.get(key).push({ eff: String(p.effectiveDate || "1900-01-01").slice(0, 10), price: pr });
    }
    stdMap.forEach(arr => arr.sort((a, b) => b.eff.localeCompare(a.eff)));
  }

  _priceIndexCache = { sig, scrapMap, stdMap };
  return _priceIndexCache;
}

function lookupEffectiveUnitPrice(partNo, wc, prodDate, mode = state.priceMode) {
  const cleanP = cleanPart(partNo);
  const targetDate = String(prodDate || "9999-12-31").slice(0, 10);
  const { scrapMap, stdMap } = getIndexedPriceMaps();

  const pickFast = (list) => {
    if (!list || !list.length) return 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].eff <= targetDate) return list[i].price;
    }
    return list[list.length - 1].price;
  };

  if (mode !== "PRICE_ONLY") {
    const p1 = pickFast(scrapMap.get(`${cleanP}_${Number(wc || 0)}`));
    if (p1 > 0) return p1;
  }
  return pickFast(stdMap.get(cleanP));
}

function recalculateAllRevenueByEffectiveDate() {
  if (!Array.isArray(state.revenue)) return;
  const typeMap = new Map((state.master.scrap || []).map(s => [cleanPart(s.partNo), normGroup(s.type)]));
  for (let i = 0; i < state.revenue.length; i++) {
    const r = state.revenue[i];
    const pNo = cleanPart(r.partNo);
    const uPrice = lookupEffectiveUnitPrice(pNo, 0, r.prodDate, "PRICE_ONLY");
    if (uPrice > 0) r.revenue = Number(r.qty || 0) * uPrice;
    const mapped = typeMap.get(pNo);
    if (mapped && mapped !== "Other") r.type = mapped;
  }
}

function getEnrichedScrapFast() {
  const sig = `${state.scrap.length}_${state.master.scrap?.length || 0}_${state.master.price?.length || 0}_${state.priceMode}_FAST_V3`;
  if (_perfCache.enrichedKey === sig && _perfCache.enrichedScrap.length === state.scrap.length) {
    return _perfCache.enrichedScrap;
  }

  const typeMap = new Map((state.master.scrap || []).map(s => [cleanPart(s.partNo), normGroup(s.type)]));
  const hasAnyMaster = Boolean((state.master.price && state.master.price.length) || (state.master.scrap && state.master.scrap.length));
  const list = new Array(state.scrap.length);

  for (let i = 0; i < state.scrap.length; i++) {
    const r = state.scrap[i];
    const pNo = cleanPart(r.partNo);
    const wc = Number(r.wc || 0);
    const mapped = typeMap.get(pNo);
    const grp = (mapped && mapped !== "Other") ? mapped : normGroup(r.type);
    const unitPrice = lookupEffectiveUnitPrice(pNo, wc, r.prodDate, state.priceMode);
    const scrapQty = Number(r.scrapQty || 0);
    const dynamicCost = (unitPrice > 0 || hasAnyMaster) ? scrapQty * unitPrice : Number(r.scrapCost || 0);
    const weekStr = r._wStr || (r._wStr = String(getIsoWeekNumber(r.prodDate)).padStart(2, "0"));

    list[i] = { ...r, type: grp, unitPrice, scrapCost: dynamicCost, _wStr: weekStr };
  }

  _perfCache.enrichedKey = sig;
  _perfCache.enrichedScrap = list;
  return list;
}
// ==================== [KẾT THÚC JS 9/30] ====================


// ==================== [BẮT ĐẦU JS 10/30 - NHÓM 3D: LỌC DỮ LIỆU (GIỮ NGUYÊN DOANH THU KHI ẨN OTHER)] ====================
function matchSelectedCodes(row, excludedCodes) {
  if (!excludedCodes.length) return true;
  const hay = `${row.reason || ""} ${row.partNo || ""} ${row.machine || ""} ${row.wo || ""}`.toUpperCase();
  return !excludedCodes.some(code => hay.includes(code));
}

function getActiveData() {
  const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
  const exactD = document.getElementById("selExactDate")?.value || "";
  const kwF = String(document.getElementById("selKeyword")?.value || "").trim().toLowerCase();
  const hideOther = Boolean(state.hideUnassignedOther);
  const hiddenMonthSet = new Set(state.hiddenMonths || []);

  const filterSig = [
    yr, exactD, kwF, hideOther ? "HIDE_OTHER_SCRAP_ONLY" : "SHOW_OTHER",
    (state.hiddenMonths || []).join(","),
    state.revenue.length, state.scrap.length, state.priceMode,
    multiFilterState.months.join(","), multiFilterState.weeks.join(","),
    multiFilterState.projects.join(","), multiFilterState.codes.join(",")
  ].join("|");

  if (_perfCache.activeKey === filterSig && _perfCache.activeResult) {
    return _perfCache.activeResult;
  }

  const enrichedScrap = getEnrichedScrapFast();

  // Doanh thu (revY): KHÔNG loại bỏ Other khi bật ẩn (chỉ loại khi người dùng tự lọc tay ở dropdown Dự án)
  const revY = state.revenue.filter(r => {
    if (!String(r.prodDate).startsWith(yr)) return false;
    if (hiddenMonthSet.has(String(r.prodDate).slice(5, 7))) return false;
    return true;
  });

  // Scrap (scrY): Loại trừ nhóm Other khi chế độ ẩn Other đang bật
  const scrY = enrichedScrap.filter(r => {
    if (!String(r.prodDate).startsWith(yr)) return false;
    if (hiddenMonthSet.has(String(r.prodDate).slice(5, 7))) return false;
    if (hideOther && normGroup(r.type) === "Other") return false;
    return true;
  });

  const monthSet = new Set(multiFilterState.months.filter(m => !hiddenMonthSet.has(m)));
  const weekSet  = new Set(multiFilterState.weeks);
  const projSet  = new Set(multiFilterState.projects);
  if (hideOther) {
    projSet.delete("Other");
  }

  // Nếu người dùng đang chọn tất cả 5 dự án chính (không lọc riêng 1 dự án lẻ), doanh thu vẫn bao gồm cả lô Other
  const isAllKnownProjectsSelected = PROJS.every(p => projSet.has(p));

  const activeCodeSet = new Set(multiFilterState.codes.map(c => c.toUpperCase()));
  const excludedCodes = multiFilterState.allCodes
    .map(c => c.toUpperCase())
    .filter(c => !activeCodeSet.has(c));

  const revA = [];
  for (let i = 0; i < revY.length; i++) {
    const r = revY[i];
    const rType = normGroup(r.type);
    const allowRevProj = projSet.has(rType) || (hideOther && rType === "Other" && isAllKnownProjectsSelected);
    if (!allowRevProj) continue;
    if (exactD) { if (String(r.prodDate) === exactD) revA.push({ ...r, type: rType }); continue; }
    if (!monthSet.has(String(r.prodDate).slice(5, 7))) continue;
    const wStr = r._wStr || (r._wStr = String(getIsoWeekNumber(r.prodDate)).padStart(2, "0"));
    if (!weekSet.has(wStr)) continue;
    if (kwF && !`${r.partNo} ${rType}`.toLowerCase().includes(kwF)) continue;
    revA.push({ ...r, type: rType });
  }

  const scrA = [];
  for (let i = 0; i < scrY.length; i++) {
    const r = scrY[i];
    const rType = normGroup(r.type);
    if (!projSet.has(rType)) continue;
    if (!matchSelectedCodes(r, excludedCodes)) continue;
    if (exactD) { if (String(r.prodDate) === exactD) scrA.push({ ...r, type: rType }); continue; }
    if (!monthSet.has(String(r.prodDate).slice(5, 7))) continue;
    if (!weekSet.has(r._wStr)) continue;
    if (kwF && !`${r.partNo} ${rType} ${r.reason} ${r.machine} ${r.worker} ${r.wo}`.toLowerCase().includes(kwF)) continue;
    scrA.push({ ...r, type: rType });
  }

  const moCompat = monthSet.size === 12 ? "ALL" : (multiFilterState.months.length === 1 ? multiFilterState.months[0] : "MULTI");
  const result = { yr, mo: moCompat, revY, scrY, revA, scrA };
  _perfCache.activeKey = filterSig;
  _perfCache.activeResult = result;
  return result;
}
// ==================== [KẾT THÚC JS 10/30] ====================


// ==================== [BẮT ĐẦU JS 11/30 - NHÓM 4A: PLUGIN SỐ LIỆU BIỂU ĐỒ] ====================
function registerChartDataLabelsPlugin() {
  if (typeof Chart === "undefined" || window._tc01DataLabelFixedV5) return;
  window._tc01DataLabelFixedV5 = true;

  Chart.defaults.layout = { padding: { top: 28, right: 12, left: 6, bottom: 2 } };

  Chart.register({
    id: "autoHeadroomScale",
    beforeLayout(chart) {
      if (chart.config.type === "doughnut" || chart.config.type === "pie" || chart.config.type === "scatter") return;
      if (chart.options && chart.options.scales) {
        Object.keys(chart.options.scales).forEach(axisKey => {
          const sc = chart.options.scales[axisKey];
          if (sc && axisKey.startsWith("y")) sc.grace = "25%";
        });
      }
    }
  });

  Chart.register({
    id: "datalabelsCustom",
    afterDatasetsDraw(chart, _, opts) {
      if (opts && opts.disabled) return;
      if (chart.config.type === "doughnut" || chart.config.type === "pie" || chart.config.type === "scatter") return;

      const { ctx, chartArea } = chart;
      const isLight = document.body.classList.contains("light-theme");

      ctx.save();
      ctx.font = "bold 10.5px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";

      // Vẽ CỘT trước, ĐƯỜNG sau để nhãn đường luôn nổi rõ bên trên
      const drawOrder = chart.data.datasets
        .map((ds, i) => ({ ds, i, isLine: ds.type === "line" || chart.config.type === "line" }))
        .sort((a, b) => Number(a.isLine) - Number(b.isLine));

      drawOrder.forEach(({ ds: dataset, i: dsIdx, isLine }) => {
        if (opts && opts.onlyFirstDataset && dsIdx > 0) return;
        const meta = chart.getDatasetMeta(dsIdx);
        if (!meta || meta.hidden) return;

        meta.data.forEach((element, idx) => {
          const rawVal = dataset.data[idx];
          if (rawVal === null || rawVal === undefined || Number(rawVal) === 0) return;

          const lbl = String(dataset.label || "");
          const isMoney = lbl.includes("$") || lbl.includes("Chi phí") || lbl.includes("Revenue");
          const isPct = !isMoney && (lbl.includes("%") || (dataset.yAxisID === "y1" && !lbl.includes("IPPM")));

          const formatted = isPct
            ? `${Number(rawVal).toFixed(2)}%`
            : (isMoney ? `$${Number(rawVal).toLocaleString(undefined, { maximumFractionDigits: 1 })}` : Number(rawVal).toLocaleString());

          if (!isLine) {
            // Nhãn cho CỘT (Bar)
            const barHeight = Math.abs((element.base || chartArea.bottom) - element.y);
            const insideBar = barHeight >= 26;
            const barY = insideBar ? element.y + 15 : Math.max((chartArea?.top || 16) + 12, element.y - 5);

            ctx.fillStyle = insideBar ? "#ffffff" : (isLight ? "#0284c7" : "#7dd3fc");
            ctx.textBaseline = "bottom";
            ctx.fillText(formatted, element.x, barY);
          } else {
            // Nhãn cho ĐƯỜNG (Line) - Đặt cao hơn điểm tròn + nền tách biệt
            const lineY = Math.max((chartArea?.top || 16) + 12, element.y - 11);
            const textW = ctx.measureText(formatted).width;

            ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.94)" : "rgba(15, 23, 42, 0.92)";
            ctx.fillRect(element.x - textW / 2 - 4, lineY - 12, textW + 8, 14);

            ctx.fillStyle = isLight ? "#db2777" : "#f472b6";
            ctx.textBaseline = "bottom";
            ctx.fillText(formatted, element.x, lineY);
          }
        });
      });

      ctx.restore();
    }
  });
}
// ==================== [KẾT THÚC JS 11/30] ====================

// ==================== [BẮT ĐẦU JS 12/30 - NHÓM 5A: DONUT (HIỂN THỊ ĐỦ OTHER) & XU HƯỚNG 12 THÁNG] ====================
function renderScrapChartsTop(yr, revY, scrY, scrA) {
  const totS = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);
  const allCosts = PROJS_WITH_OTHER.map(p => scrA.filter(r => normGroup(r.type) === p).reduce((s, r) => s + Number(r.scrapCost || 0), 0));
  const hasOther = allCosts[5] > 0;
  const activeLabels = hasOther ? PROJS_WITH_OTHER : PROJS;
  const activeCosts  = hasOther ? allCosts : allCosts.slice(0, 5);
  const activeColors = hasOther ? COLORS : COLORS.slice(0, 5);

  const donutTotEl = document.getElementById("donutTotal");
  if (donutTotEl) donutTotEl.textContent = `$${Math.round(totS).toLocaleString()}`;

  const donutLegEl = document.getElementById("donutLegend");
  if (donutLegEl) {
    donutLegEl.innerHTML = activeLabels.map((p, i) => {
      const pct = totS > 0 ? Math.round((activeCosts[i] / totS) * 100) : 0;
      const displayName = p === "Other" ? "Other (Chưa gán DA)" : p;
      return `
        <div class="leg-row" onclick="openEventDeepAnalysis('Dự án: ${displayName}', r => normGroup(r.type) === '${p}')">
          <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${activeColors[i]};margin-right:6px"></i>${displayName}</span>
          <span><span class="pill-sub" style="margin-right:8px">${pct}%</span><b>$${Math.round(activeCosts[i]).toLocaleString()}</b></span>
        </div>
      `;
    }).join("");
  }

  if (typeof Chart !== "undefined") {
    if (state.charts.donut) state.charts.donut.destroy();
    const cDonut = document.getElementById("chartDonutProj");
    if (cDonut) {
      state.charts.donut = new Chart(cDonut, {
        type: "doughnut",
        data: { labels: activeLabels, datasets: [{ data: activeCosts, backgroundColor: activeColors, borderWidth: 0 }] },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false, cutout: "70%",
          plugins: { legend: { display: false } },
          onClick: (_, els) => {
            if (els.length) {
              const lbl = activeLabels[els[0].index];
              openEventDeepAnalysis(`Dự án: ${lbl}`, r => normGroup(r.type) === lbl);
            }
          }
        }
      });
    }

    const mLabels = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const mRev = mLabels.map((_, idx) => {
      const mStr = String(idx + 1).padStart(2, "0");
      return Math.round(revY.filter(r => String(r.prodDate).slice(5, 7) === mStr).reduce((s, r) => s + Number(r.revenue || 0), 0));
    });
    const mRate = mLabels.map((_, idx) => {
      const mStr = String(idx + 1).padStart(2, "0");
      const sVal = scrY.filter(r => String(r.prodDate).slice(5, 7) === mStr).reduce((s, r) => s + Number(r.scrapCost || 0), 0);
      return mRev[idx] > 0 ? Number(((sVal / mRev[idx]) * 100).toFixed(3)) : 0;
    });

    if (state.charts.trend) state.charts.trend.destroy();
    const cTrend = document.getElementById("chartTrendMonth");
    if (cTrend) {
      state.charts.trend = new Chart(cTrend, {
        type: "bar",
        data: {
          labels: mLabels,
          datasets: [
            { label: "Revenue ($)", data: mRev, backgroundColor: "#38bdf8", borderRadius: 4, yAxisID: "y" },
            { label: "Scrap Rate (%)", type: "line", data: mRate, borderColor: "#f472b6", backgroundColor: "#f472b6", borderWidth: 2, pointRadius: 4, yAxisID: "y1" }
          ]
        },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els.length) {
              const mStr = String(els[0].index + 1).padStart(2, "0");
              openEventDeepAnalysis(`Chi tiết Scrap Tháng ${mStr}/${yr}`, r => String(r.prodDate).startsWith(`${yr}-${mStr}`) && Number(r.scrapQty || 0) > 0);
            }
          },
          scales: {
            y: { beginAtZero: true, ticks: { callback: v => "$" + Math.round(v / 1000) + "k" } },
            y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } }
          }
        }
      });
    }
  }
  return allCosts;
}
// ==================== [KẾT THÚC JS 12/30] ====================
// ==================== [BẮT ĐẦU JS 13/30 - NHÓM 5B: TỔNG HỢP ALL, 5 THẺ DỰ ÁN & TOP 3 LỖI TỪNG PROJECT] ====================
function renderScrapCardsTop(revA, scrA, tgts, projCosts) {
  const totS = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);
  const totR = revA.reduce((s, r) => s + Number(r.revenue || 0), 0);
  const tgtP = tgts.length ? (tgts.reduce((s, t) => s + Number(t.scrapRate || 0), 0) / tgts.length) * 100 : 0;

  const rate = totR > 0 ? (totS / totR) * 100 : 0;
  const isOver = tgtP > 0 && rate > tgtP;
  const fillRatio = tgtP > 0 ? Math.min(100, Math.round((rate / tgtP) * 100)) : (rate > 0 ? 100 : 0);
  const barColor = !isOver ? "linear-gradient(90deg, #10b981, #38bdf8)" : "linear-gradient(90deg, #f59e0b, #ef4444)";
  const modeLabel = state.priceMode === "PRICE_ONLY" ? "Sheet Price" : "Part + WC";

  const zeroCostRows = scrA.filter(r => Number(r.scrapQty || 0) > 0 && Number(r.scrapCost || 0) <= 0);
  const diagNotes = [];
  if (!state.master.scrap?.length && !state.master.price?.length) diagNotes.push("⚠️ Chưa nạp bảng giá Master.");
  if (zeroCostRows.length > 0) diagNotes.push(`🚨 Có <b>${zeroCostRows.length} dòng</b> NG bị tính <b>$0</b> do thiếu giá (Bấm để nhập giá)!`);
  if (revA.length > 0 && scrA.length === 0) diagNotes.push("⚠️ Kỳ chọn có Doanh thu nhưng chưa có file Scrap.");

  const allCard = document.getElementById("allFactoryCard");
  if (allCard) {
    allCard.classList.toggle("card-fail-border", isOver);
    const budgetUsd = totR * (tgtP / 100);
    const remainUsd = budgetUsd - totS;
    const budgetText = tgtP > 0
      ? (remainUsd >= 0
          ? `Quỹ cho phép: <b>$${Math.round(budgetUsd).toLocaleString()}</b> • Còn dư: <b class="txt-emerald">+$${Math.round(remainUsd).toLocaleString()}</b>`
          : `Quỹ cho phép: <b>$${Math.round(budgetUsd).toLocaleString()}</b> • Vượt quỹ: <b class="kpi-fail-red">-$${Math.round(Math.abs(remainUsd)).toLocaleString()}</b>`)
      : `Chế độ tính giá: <b>${modeLabel}</b>`;

    allCard.innerHTML = `
      <div class="all-hero-header">
        <div>
          <div style="font-size:13.5px;font-weight:800;letter-spacing:0.2px">Tổng Hợp Toàn Nhà Máy (All)</div>
          <div class="pill-sub">Hiệu suất Scrap Cost toàn xưởng</div>
        </div>
        <div class="all-hero-icon-badge">${isOver ? "🚨" : "🏭"}</div>
      </div>

      <div class="all-kpi-main ${isOver ? "is-fail" : ""}">
        <div class="all-kpi-num-row">
          <div id="allPct" class="all-kpi-big ${isOver ? "kpi-fail-red" : "txt-emerald"}">${rate.toFixed(2)}%</div>
          <div>${!isOver ? '<span class="badge-pass">✅ Đạt Target</span>' : `<span class="badge-fail">🚨 Vượt +${(rate - tgtP).toFixed(2)}%</span>`}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:11px" class="pill-sub">
          <span>Target TB: <b id="allTgt" style="color:inherit">${tgtP.toFixed(2)}%</b></span>
          <span>Mức sử dụng quỹ: <b class="${isOver ? "kpi-fail-red" : ""}">${fillRatio}%</b></span>
        </div>
        <div class="all-prog-track"><div class="all-prog-fill" style="width:${fillRatio}%;background:${barColor}"></div></div>
        <div class="all-budget-strip">${budgetText}</div>
      </div>

      <div class="all-sub-grid">
        <div class="all-sub-box rev-accent">
          <div class="all-sub-lbl">💰 Tổng Doanh Thu</div>
          <div id="allRev" class="all-sub-val txt-cyan">$${Math.round(totR).toLocaleString()}</div>
          <div class="pill-sub" style="font-size:10px">${revA.length.toLocaleString()} lô sản xuất</div>
        </div>
        <div class="all-sub-box scr-accent">
          <div class="all-sub-lbl">🔥 Chi Phí Scrap</div>
          <div id="allScrap" class="all-sub-val ${isOver ? "kpi-fail-red" : "txt-amber"}">$${Math.round(totS).toLocaleString()}</div>
          <div class="pill-sub" style="font-size:10px">${modeLabel}</div>
        </div>
      </div>

      ${diagNotes.length ? `<div class="lss-spc-alert" style="margin-top:0;font-size:11px">${diagNotes.join("<br>")}</div>` : ""}
    `;

    allCard.onclick = e => {
      if (e.target.closest(".lss-spc-alert") && zeroCostRows.length > 0) {
        openEventDeepAnalysis("Các dòng hàng NG đang bị tính $0 (Thiếu đơn giá)", r => Number(r.scrapQty || 0) > 0 && Number(r.scrapCost || 0) <= 0);
      } else {
        openEventDeepAnalysis("Toàn bộ dữ liệu Scrap Cost kỳ đang lọc", r => Number(r.scrapQty || 0) > 0);
      }
    };
  }

  // Hiển thị 5 thẻ dự án chính (ẩn thẻ Other)
  const kpiClasses = ["kpi-cyan", "kpi-emerald", "kpi-amber", "kpi-purple", "kpi-pink"];
  const kpiIcons   = ["🚗", "🎛️", "🔥", "💺", "🔔"];
  const gridEl = document.getElementById("proj5Grid");
  if (gridEl) {
    gridEl.style.gridTemplateColumns = "";
    gridEl.innerHTML = PROJS.map((p, idx) => {
      const pRev = revA.filter(r => normGroup(r.type) === p).reduce((s, r) => s + Number(r.revenue || 0), 0);
      const pScr = projCosts[idx] || 0;
      const pPct = pRev > 0 ? (pScr / pRev) * 100 : 0;
      const pTgtList = tgts.filter(t => normGroup(t.project) === p);
      const pTgt = pTgtList.length ? (pTgtList.reduce((s, t) => s + Number(t.scrapRate || 0), 0) / pTgtList.length) * 100 : tgtP;
      const isProjOver = pTgt > 0 && pPct > pTgt;

      return `
        <div class="card-glass ${kpiClasses[idx]} ${isProjOver ? "card-fail-border" : ""} clickable-kpi" onclick="openEventDeepAnalysis('Dự án: ${p}', r => normGroup(r.type) === '${p}')">
          <div class="kpi-head">
            <span class="kpi-lbl" style="font-weight:700">${p}</span>
            <span>${isProjOver ? "🚨" : kpiIcons[idx]}</span>
          </div>
          <div class="kpi-num ${isProjOver ? "kpi-fail-red" : ""}">${pPct.toFixed(2)}%</div>
          <div class="kpi-foot">
            <div class="kv"><span>Target: <b>${pTgt.toFixed(2)}%</b></span><span>Revenue</span></div>
            <div class="kv" style="text-align:right"><span>Scrap: <b>$${Math.round(pScr).toLocaleString()}</b></span><b>$${Math.round(pRev).toLocaleString()}</b></div>
          </div>
        </div>
      `;
    }).join("");

    // Tạo hoặc cập nhật vùng Top 3 Scrap Cost cho từng Project ngay phía dưới proj5Grid
    let top3Wrap = document.getElementById("projTop3ScrapSection");
    if (!top3Wrap) {
      top3Wrap = document.createElement("div");
      top3Wrap.id = "projTop3ScrapSection";
      top3Wrap.style.marginTop = "12px";
      gridEl.insertAdjacentElement("afterend", top3Wrap);
    }

    const activeProjCards = PROJS.map((p, idx) => {
      const rows = scrA.filter(r => normGroup(r.type) === p && Number(r.scrapCost || 0) > 0);
      if (!rows.length) return "";

      const rsnMap = {};
      rows.forEach(r => {
        const rsn = String(r.reason || "Lỗi khác").trim();
        if (!rsnMap[rsn]) rsnMap[rsn] = { cost: 0, qty: 0 };
        rsnMap[rsn].cost += Number(r.scrapCost || 0);
        rsnMap[rsn].qty += Number(r.scrapQty || 0);
      });

      const top3 = Object.entries(rsnMap).sort((a, b) => b[1].cost - a[1].cost).slice(0, 3);
      if (!top3.length) return "";
      const maxVal = top3[0][1].cost || 1;
      const totalProjCost = rows.reduce((s, r) => s + Number(r.scrapCost || 0), 0);

      return `
        <div class="card-glass" style="padding:12px">
          <div class="card-hd" style="margin-bottom:8px;font-size:13px">
            <span>${kpiIcons[idx]} Top 3 Lỗi — <b>${p}</b></span>
            <b class="txt-amber">$${Math.round(totalProjCost).toLocaleString()}</b>
          </div>
          <div class="reason-list">
            ${top3.map(([rsnName, info], rIdx) => {
              const safeRsn = rsnName.replace(/'/g, "\\'");
              const barPct = Math.max(6, Math.round((info.cost / maxVal) * 100));
              return `
                <div class="rsn-item" style="padding:5px 7px" onclick="openEventDeepAnalysis('${p} • Lỗi: ${rsnName.replace(/'/g, "")}', r => normGroup(r.type) === '${p}' && String(r.reason || '').trim() === '${safeRsn}')">
                  <div class="rsn-top" style="font-size:11.5px;gap:6px">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${rsnName}"><b>#${rIdx + 1}</b> ${rsnName}</span>
                    <span style="white-space:nowrap"><span class="pill-sub" style="margin-right:4px">(${info.qty} pcs)</span><b class="txt-amber">$${Math.round(info.cost).toLocaleString()}</b></span>
                  </div>
                  <div class="rsn-bar"><div class="rsn-fill" style="width:${barPct}%;background:${COLORS[(idx + rIdx) % COLORS.length]}"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }).filter(Boolean);

    if (activeProjCards.length > 0) {
      top3Wrap.style.display = "grid";
      top3Wrap.style.gridTemplateColumns = `repeat(${Math.min(activeProjCards.length, 5)}, minmax(0, 1fr))`;
      top3Wrap.style.gap = "10px";
      top3Wrap.innerHTML = activeProjCards.join("");
    } else {
      top3Wrap.style.display = "none";
      top3Wrap.innerHTML = "";
    }
  }
}
// ==================== [KẾT THÚC JS 13/30] ====================


// ==================== [BẮT ĐẦU JS 14/30 - NHÓM 5C: TOP NGUYÊN NHÂN (ĐÃ XÓA BIỂU ĐỒ WORK CYCLE)] ====================
function renderScrapReasonsAndWc(scrA) {
  const rsnMap = {};
  scrA.forEach(r => { if (r.scrapCost > 0) rsnMap[r.reason] = (rsnMap[r.reason] || 0) + r.scrapCost; });
  const topRsns = Object.entries(rsnMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxRsn = topRsns.length ? topRsns[0][1] : 1;

  const rsnListEl = document.getElementById("topReasonList");
  if (rsnListEl) {
    rsnListEl.innerHTML = topRsns.length ? topRsns.map(([name, cost], i) => `
      <div class="rsn-item" onclick="openEventDeepAnalysis('Lỗi: ${name.replace(/'/g, "")}', r => r.reason === '${name.replace(/'/g, "\\'")}')">
        <div class="rsn-top"><span><b>#${i + 1}</b> ${name}</span><b class="txt-amber">$${Math.round(cost).toLocaleString()}</b></div>
        <div class="rsn-bar"><div class="rsn-fill" style="width:${Math.round((cost / maxRsn) * 100)}%;background:${COLORS[i % COLORS.length]}"></div></div>
      </div>
    `).join("") : `<div class="pill-sub">Chưa phát sinh chi phí Scrap trong kỳ lọc.</div>`;
  }

  // Xóa bỏ biểu đồ và card Phân Bổ Scrap Theo Công Đoạn (Work Cycle)
  if (state.charts.wcChart) {
    state.charts.wcChart.destroy();
    delete state.charts.wcChart;
  }
  const wcCanvas = document.getElementById("chartScrapWc");
  if (wcCanvas) {
    const wcCard = wcCanvas.closest(".card-glass");
    if (wcCard) {
      const parentGrid = wcCard.parentElement;
      wcCard.remove();
      if (parentGrid && parentGrid.children.length === 1) {
        parentGrid.style.gridTemplateColumns = "1fr";
      }
    }
  }
}
// ==================== [KẾT THÚC JS 14/30] ====================

// ==================== [BẮT ĐẦU JS 15A/30 - NHÓM 6A: LAYOUT IPPM & GOOD QTY TỪ REVENUE] ====================
function isEolStationRow(r) {
  const hay = `${r.wc || ""} ${r.machine || ""} ${r.wcName || ""}`.toLowerCase().replace(/\s+/g, " ");
  return hay.includes("fa100003") || hay.includes("fa10003") || hay.includes("quality check");
}

function isPkgStationRow(r) {
  const hay = `${r.wc || ""} ${r.machine || ""} ${r.wcName || ""}`.toLowerCase().replace(/\s+/g, " ");
  return hay.includes("fa100002") || hay.includes("fa10002") || hay.includes("packaging") || hay.includes("packing");
}

function getRevenueRowQty(r) {
  return Number(r.goodQty || r.qty || r.quantity || r.shipQty || r.prodQty || r.output || 0);
}

function removeLegacyIppmElements(tabIppm) {
  const legacyPhrases = [
    "IPPM Thực Tế",
    "Tổng Sản Lượng Kiểm Tra",
    "Tổng Hàng Hư (NG)",
    "Xu Hướng IPPM Theo Ngày"
  ];

  Array.from(tabIppm.querySelectorAll("*")).forEach(el => {
    if (!document.body.contains(el)) return;
    if (el.closest("#ippmProLayoutContainer")) return;

    const txt = (el.textContent || "").trim();
    if (!legacyPhrases.some(p => txt.includes(p))) return;

    const card = el.closest(".card-glass");
    if (card && !card.closest("#ippmProLayoutContainer")) {
      const parentRow = card.parentElement;
      card.remove();
      if (parentRow && parentRow !== tabIppm && parentRow.children.length === 0) {
        parentRow.remove();
      }
    }
  });

  ["ippmActual", "ippmTotalOut", "ippmScrapQty", "chartIppmTrend"].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.closest("#ippmProLayoutContainer")) {
      const card = el.closest(".card-glass") || el;
      const parentRow = card.parentElement;
      card.remove();
      if (parentRow && parentRow !== tabIppm && parentRow.children.length === 0) {
        parentRow.remove();
      }
    }
  });

  tabIppm.querySelectorAll("#selIppmMode").forEach(sel => {
    if (!sel.closest("#ippmProLayoutContainer")) {
      sel.closest(".card-glass")?.remove();
    }
  });
}

function ensureIppmDashboardLayout() {
  const tabIppm = document.getElementById("tab-ippm");
  if (!tabIppm) return;

  removeLegacyIppmElements(tabIppm);

  if (tabIppm.dataset.proLayoutV8 === "1") return;

  const wrapper = document.createElement("div");
  wrapper.id = "ippmProLayoutContainer";
  wrapper.innerHTML = `
    <div class="card-glass" style="margin-bottom:12px;padding:10px 14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:12.5px;font-weight:800">🎯 Điều kiện tính IPPM:</span>
        <select id="selIppmMode" class="input-glass" style="min-width:340px;font-weight:700">
          <option value="ALL_SCRAP_PKG_GOOD">1️⃣ Toàn bộ Scrap (Mọi trạm) / Good từ Revenue</option>
          <option value="EOL_ONLY">2️⃣ Chỉ Scrap tại FA100003 (Quality check) / Good từ Revenue</option>
        </select>
      </div>
      <div id="ippmFilterBadge" class="pill-sub" style="font-weight:600">Đang khởi tạo dữ liệu IPPM...</div>
    </div>

    <div class="dash-top-grid">
      <div class="card-glass">
        <div class="card-hd">
          <span>🍩 Phân Bổ Lỗi NG Theo Dự Án</span>
          <button type="button" class="lss-info-btn" onclick="openLssGuideModal('ippmOverview')">Giải thích</button>
        </div>
        <div class="donut-box">
          <canvas id="chartIppmDonutProj"></canvas>
          <div class="donut-mid">
            <strong id="ippmDonutTotal">0</strong>
            <span>Tổng NG (pcs)</span>
          </div>
        </div>
        <div id="ippmDonutLegend" class="legend-wrap"></div>
      </div>

      <div class="card-glass">
        <div class="card-hd">
          <span>📈 Xu Hướng Sản Lượng &amp; IPPM Theo Tháng</span>
          <button type="button" class="lss-info-btn" onclick="openLssGuideModal('ippmOverview')">Giải thích</button>
        </div>
        <div class="chart-area">
          <canvas id="chartIppmTrendMonth"></canvas>
        </div>
      </div>

      <div id="allIppmFactoryCard" class="card-glass all-kpi-hero clickable-kpi"></div>
    </div>

    <div id="ippmProj5Grid" class="proj-5-grid" style="margin-bottom:12px"></div>
    <div id="ippmProjTop3Section" style="margin-bottom:12px;display:none"></div>
  `;

  document.getElementById("ippmProLayoutContainer")?.remove();
  tabIppm.insertAdjacentElement("afterbegin", wrapper);

  const newSel = document.getElementById("selIppmMode");
  if (newSel) {
    if (state.ippmMode !== "ALL_SCRAP_PKG_GOOD" && state.ippmMode !== "EOL_ONLY") {
      state.ippmMode = "ALL_SCRAP_PKG_GOOD";
    }
    newSel.value = state.ippmMode;
    newSel.addEventListener("change", () => {
      state.ippmMode = newSel.value;
      localStorage.setItem("tc01_ippm_mode", state.ippmMode);
      renderAll();
    });
  }

  tabIppm.dataset.proLayoutV8 = "1";
}

function buildIppmMappedRows(scrRows, revRows, mode) {
  const isEolOnly = mode === "EOL_ONLY";

  const scrapPart = (scrRows || []).map(r => {
    const s = Number(r.scrapQty || 0);
    return {
      ...r,
      _ippmGood: 0,
      _ippmScrap: isEolOnly ? (isEolStationRow(r) ? s : 0) : s
    };
  }).filter(r => r._ippmScrap > 0);

  const goodPart = (revRows || []).map(r => ({
    ...r,
    _ippmGood: getRevenueRowQty(r),
    _ippmScrap: 0
  })).filter(r => r._ippmGood > 0);

  return [...goodPart, ...scrapPart];
}
// ==================== [KẾT THÚC JS 15A/30] ====================


// ==================== [BẮT ĐẦU JS 15B/30 - NHÓM 6B: THẺ TỔNG HỢP NEON & KPI DỰ ÁN IPPM] ====================
function renderIppmCardsAndTop3(ippmRows, tgts, isEolOnly) {
  const sQty = ippmRows.reduce((s, r) => s + r._ippmScrap, 0);
  const gQty = ippmRows.reduce((s, r) => s + r._ippmGood, 0);
  const tOut = gQty + sQty;
  const ippm = tOut > 0 ? Math.round((sQty / tOut) * 1000000) : 0;
  const iTgt = tgts.length ? Math.round(tgts.reduce((s, t) => s + Number(t.ippm || 0), 0) / tgts.length) : 0;
  const isIppmOver = iTgt > 0 && ippm > iTgt;
  const fillRatio = iTgt > 0 ? Math.min(100, Math.round((ippm / iTgt) * 100)) : (ippm > 0 ? 100 : 0);
  const barColor = !isIppmOver ? "linear-gradient(90deg, #10b981, #38bdf8)" : "linear-gradient(90deg, #f59e0b, #ef4444)";
  const defectPct = tOut > 0 ? ((sQty / tOut) * 100).toFixed(3) : "0.000";

  const allIppmCard = document.getElementById("allIppmFactoryCard");
  if (allIppmCard) {
    allIppmCard.classList.toggle("card-fail-border", isIppmOver);
    const allowedNg = Math.round(tOut * (iTgt / 1000000));
    const remainNg  = allowedNg - sQty;
    const budgetText = iTgt > 0
      ? (remainNg >= 0
          ? `NG cho phép: <b>${allowedNg.toLocaleString()} pcs</b> • Còn dư: <b class="txt-emerald">+${remainNg.toLocaleString()} pcs</b>`
          : `NG cho phép: <b>${allowedNg.toLocaleString()} pcs</b> • Vượt: <b class="kpi-fail-red">-${Math.abs(remainNg).toLocaleString()} pcs</b>`)
      : `Tỷ lệ lỗi thực tế: <b>${defectPct}%</b>`;

    allIppmCard.innerHTML = `
      <div class="all-hero-header">
        <div>
          <div style="font-size:13.5px;font-weight:800;letter-spacing:0.2px">Tổng Hợp IPPM Toàn Nhà Máy (All)</div>
          <div class="pill-sub">${isEolOnly ? "NG: FA100003 • Good: FA100002" : "NG: Toàn xưởng • Good: FA100002"}</div>
        </div>
        <div class="all-hero-icon-badge">${isIppmOver ? "🚨" : "⚡"}</div>
      </div>

      <div class="all-kpi-main ${isIppmOver ? "is-fail" : ""}">
        <div class="all-kpi-num-row">
          <div class="all-kpi-big ${isIppmOver ? "kpi-fail-red" : "txt-emerald"}">${ippm.toLocaleString()}</div>
          <div>${!isIppmOver ? '<span class="badge-pass">✅ Đạt Target</span>' : `<span class="badge-fail">🚨 Vượt +${(ippm - iTgt).toLocaleString()}</span>`}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:11px" class="pill-sub">
          <span>Target TB: <b style="color:inherit">${iTgt.toLocaleString()} IPPM</b></span>
          <span>Mức sử dụng quỹ: <b class="${isIppmOver ? "kpi-fail-red" : ""}">${fillRatio}%</b></span>
        </div>
        <div class="all-prog-track"><div class="all-prog-fill" style="width:${fillRatio}%;background:${barColor}"></div></div>
        <div class="all-budget-strip">${budgetText}</div>
      </div>

      <div class="all-sub-grid">
        <div class="all-sub-box rev-accent">
          <div class="all-sub-lbl">📦 Tổng Sản Lượng</div>
          <div class="all-sub-val txt-cyan">${tOut.toLocaleString()}</div>
          <div class="pill-sub" style="font-size:10px">Good: ${gQty.toLocaleString()} pcs</div>
        </div>
        <div class="all-sub-box scr-accent">
          <div class="all-sub-lbl">❌ Tổng Hàng Hư (NG)</div>
          <div class="all-sub-val ${isIppmOver ? "kpi-fail-red" : "txt-amber"}">${sQty.toLocaleString()}</div>
          <div class="pill-sub" style="font-size:10px">Tỷ lệ: ${defectPct}%</div>
        </div>
      </div>
    `;

    allIppmCard.onclick = () => {
      openEventDeepAnalysis(
        isEolOnly ? "Chi tiết IPPM (NG tại FA100003)" : "Chi tiết IPPM (Toàn bộ NG)",
        r => Number(r.scrapQty || 0) > 0 && (!isEolOnly || isEolStationRow(r))
      );
    };
  }

  const projNgList = PROJS.map(p => ippmRows.filter(r => normGroup(r.type) === p).reduce((s, r) => s + r._ippmScrap, 0));
  const donutTotEl = document.getElementById("ippmDonutTotal");
  if (donutTotEl) donutTotEl.textContent = sQty.toLocaleString();

  const donutLegEl = document.getElementById("ippmDonutLegend");
  if (donutLegEl) {
    donutLegEl.innerHTML = PROJS.map((p, i) => {
      const pct = sQty > 0 ? Math.round((projNgList[i] / sQty) * 100) : 0;
      return `
        <div class="leg-row" onclick="openEventDeepAnalysis('IPPM Dự án: ${p}', r => normGroup(r.type) === '${p}' && Number(r.scrapQty || 0) > 0 && (!${isEolOnly} || isEolStationRow(r)))">
          <span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COLORS[i]};margin-right:6px"></i>${p}</span>
          <span><span class="pill-sub" style="margin-right:8px">${pct}%</span><b>${projNgList[i].toLocaleString()} pcs</b></span>
        </div>
      `;
    }).join("");
  }

  const kpiClasses = ["kpi-cyan", "kpi-emerald", "kpi-amber", "kpi-purple", "kpi-pink"];
  const kpiIcons   = ["🚗", "🎛️", "🔥", "💺", "🔔"];
  const projGridEl = document.getElementById("ippmProj5Grid");
  if (projGridEl) {
    projGridEl.innerHTML = PROJS.map((p, idx) => {
      const pRows = ippmRows.filter(r => normGroup(r.type) === p);
      const pNg   = pRows.reduce((s, r) => s + r._ippmScrap, 0);
      const pGood = pRows.reduce((s, r) => s + r._ippmGood, 0);
      const pOut  = pGood + pNg;
      const pIppm = pOut > 0 ? Math.round((pNg / pOut) * 1000000) : 0;

      const pTgtList = tgts.filter(t => normGroup(t.project) === p && Number(t.ippm || 0) > 0);
      const pTgt = pTgtList.length ? Math.round(pTgtList.reduce((s, t) => s + Number(t.ippm || 0), 0) / pTgtList.length) : iTgt;
      const isProjOver = pTgt > 0 && pIppm > pTgt;

      return `
        <div class="card-glass ${kpiClasses[idx]} ${isProjOver ? "card-fail-border" : ""} clickable-kpi" onclick="openEventDeepAnalysis('IPPM Dự án: ${p}', r => normGroup(r.type) === '${p}' && Number(r.scrapQty || 0) > 0 && (!${isEolOnly} || isEolStationRow(r)))">
          <div class="kpi-head">
            <span class="kpi-lbl" style="font-weight:700">${p}</span>
            <span>${isProjOver ? "🚨" : kpiIcons[idx]}</span>
          </div>
          <div class="kpi-num ${isProjOver ? "kpi-fail-red" : ""}">${pIppm.toLocaleString()}</div>
          <div class="kpi-foot">
            <div class="kv"><span>Target: <b>${pTgt.toLocaleString()}</b></span><span>Output</span></div>
            <div class="kv" style="text-align:right"><span>NG: <b>${pNg.toLocaleString()} pcs</b></span><b>${pOut.toLocaleString()}</b></div>
          </div>
        </div>
      `;
    }).join("");
  }

  const top3Wrap = document.getElementById("ippmProjTop3Section");
  if (top3Wrap) {
    const activeProjCards = PROJS.map((p, idx) => {
      const rows = ippmRows.filter(r => normGroup(r.type) === p && r._ippmScrap > 0);
      if (!rows.length) return "";

      const rsnMap = {};
      rows.forEach(r => {
        const rsn = String(r.reason || "Lỗi khác").trim();
        rsnMap[rsn] = (rsnMap[rsn] || 0) + r._ippmScrap;
      });

      const top3 = Object.entries(rsnMap).sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (!top3.length) return "";
      const maxVal = top3[0][1] || 1;
      const totalProjNg = rows.reduce((s, r) => s + r._ippmScrap, 0);

      return `
        <div class="card-glass" style="padding:12px">
          <div class="card-hd" style="margin-bottom:8px;font-size:13px">
            <span>${kpiIcons[idx]} Top 3 NG — <b>${p}</b></span>
            <b class="txt-amber">${totalProjNg.toLocaleString()} pcs</b>
          </div>
          <div class="reason-list">
            ${top3.map(([rsnName, ngQty], rIdx) => {
              const safeRsn = rsnName.replace(/'/g, "\\'");
              const barPct = Math.max(6, Math.round((ngQty / maxVal) * 100));
              return `
                <div class="rsn-item" style="padding:5px 7px" onclick="openEventDeepAnalysis('${p} • Lỗi: ${rsnName.replace(/'/g, "")}', r => normGroup(r.type) === '${p}' && String(r.reason || '').trim() === '${safeRsn}' && (!${isEolOnly} || isEolStationRow(r)))">
                  <div class="rsn-top" style="font-size:11.5px;gap:6px">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${rsnName}"><b>#${rIdx + 1}</b> ${rsnName}</span>
                    <b class="txt-amber" style="white-space:nowrap">${ngQty.toLocaleString()} pcs</b>
                  </div>
                  <div class="rsn-bar"><div class="rsn-fill" style="width:${barPct}%;background:${COLORS[(idx + rIdx) % COLORS.length]}"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }).filter(Boolean);

    if (activeProjCards.length > 0) {
      top3Wrap.style.display = "grid";
      top3Wrap.style.gridTemplateColumns = `repeat(${Math.min(activeProjCards.length, 5)}, minmax(0, 1fr))`;
      top3Wrap.style.gap = "10px";
      top3Wrap.innerHTML = activeProjCards.join("");
    } else {
      top3Wrap.style.display = "none";
      top3Wrap.innerHTML = "";
    }
  }

  return { iTgt, projNgList };
}
// ==================== [KẾT THÚC JS 15B/30] ====================
// ==================== [BẮT ĐẦU JS 15C/30 - NHÓM 6C: ĐIỀU PHỐI & BIỂU ĐỒ IPPM] ====================
function renderIppmSection(revA, scrA, tgts) {
  ensureIppmDashboardLayout();

  if (state.ippmMode !== "ALL_SCRAP_PKG_GOOD" && state.ippmMode !== "EOL_ONLY") {
    state.ippmMode = "ALL_SCRAP_PKG_GOOD";
  }
  const isEolOnly = state.ippmMode === "EOL_ONLY";
  const modeSel = document.getElementById("selIppmMode");
  if (modeSel && modeSel.value !== state.ippmMode) modeSel.value = state.ippmMode;

  const { yr, revY, scrY } = getActiveData();
  const ippmRows = buildIppmMappedRows(scrA, revA, state.ippmMode);
  const ippmYearRows = buildIppmMappedRows(scrY, revY, state.ippmMode);

  const badgeEl = document.getElementById("ippmFilterBadge");
  if (badgeEl) {
    const ngCount = ippmRows.filter(r => r._ippmScrap > 0).length;
    const revCount = ippmRows.filter(r => r._ippmGood > 0).length;
    badgeEl.textContent = isEolOnly
      ? `🎯 Chế độ 2: Scrap FA100003 (${ngCount} dòng) / Good từ Revenue (${revCount} dòng)`
      : `🌐 Chế độ 1: Toàn bộ Scrap (${ngCount} dòng) / Good từ Revenue (${revCount} dòng)`;
  }

  const { iTgt, projNgList } = renderIppmCardsAndTop3(ippmRows, tgts, isEolOnly);

  if (state.charts.ippmTrend) {
    state.charts.ippmTrend.destroy();
    delete state.charts.ippmTrend;
  }

  if (typeof Chart !== "undefined") {
    if (state.charts.ippmDonut) state.charts.ippmDonut.destroy();
    const cDonut = document.getElementById("chartIppmDonutProj");
    if (cDonut) {
      state.charts.ippmDonut = new Chart(cDonut, {
        type: "doughnut",
        data: { labels: PROJS, datasets: [{ data: projNgList, backgroundColor: COLORS.slice(0, 5), borderWidth: 0 }] },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false, cutout: "70%",
          plugins: { legend: { display: false } },
          onClick: (_, els) => {
            if (els.length) {
              const p = PROJS[els[0].index];
              openEventDeepAnalysis(`IPPM Dự án: ${p}`, r => normGroup(r.type) === p && Number(r.scrapQty || 0) > 0 && (!isEolOnly || isEolStationRow(r)));
            }
          }
        }
      });
    }

    const mLabels = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const mOut = mLabels.map((_, idx) => {
      const mStr = String(idx + 1).padStart(2, "0");
      return ippmYearRows
        .filter(r => String(r.prodDate).slice(5, 7) === mStr)
        .reduce((s, r) => s + r._ippmGood + r._ippmScrap, 0);
    });
    const mIppm = mLabels.map((_, idx) => {
      const mStr = String(idx + 1).padStart(2, "0");
      const ng = ippmYearRows
        .filter(r => String(r.prodDate).slice(5, 7) === mStr)
        .reduce((s, r) => s + r._ippmScrap, 0);
      return mOut[idx] > 0 ? Math.round((ng / mOut[idx]) * 1000000) : 0;
    });

    if (state.charts.ippmMonth) state.charts.ippmMonth.destroy();
    const cMonth = document.getElementById("chartIppmTrendMonth");
    if (cMonth) {
      state.charts.ippmMonth = new Chart(cMonth, {
        type: "bar",
        data: {
          labels: mLabels,
          datasets: [
            { label: "Sản lượng (pcs)", data: mOut, backgroundColor: "#38bdf8", borderRadius: 4, yAxisID: "y" },
            { label: "IPPM", type: "line", data: mIppm, borderColor: "#f472b6", backgroundColor: "#f472b6", borderWidth: 2, pointRadius: 4, yAxisID: "y1" }
          ]
        },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els.length) {
              const mStr = String(els[0].index + 1).padStart(2, "0");
              openEventDeepAnalysis(`Chi tiết IPPM Tháng ${mStr}/${yr}`, r => String(r.prodDate).startsWith(`${yr}-${mStr}`) && Number(r.scrapQty || 0) > 0 && (!isEolOnly || isEolStationRow(r)));
            }
          },
          scales: {
            y: { beginAtZero: true, ticks: { callback: v => Math.round(v / 1000) + "k" } },
            y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false } }
          }
        }
      });
    }
  }

  return ippmRows;
}
// ==================== [KẾT THÚC JS 15C/30] ====================


// ==================== [BẮT ĐẦU JS 16/30 - NHÓM 6D: 4 BIỂU ĐỒ PARETO SCRAP & IPPM (ĐỒNG BỘ 2 CHẾ ĐỘ)] ====================
function buildParetoSeries(rows, keyFn, valFn, limit = 10) {
  const map = {};
  rows.forEach(r => {
    const v = Number(valFn(r) || 0);
    if (v <= 0) return;
    const k = keyFn(r) || "(Khác)";
    map[k] = (map[k] || 0) + v;
  });
  const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
  const grandTotal = sorted.reduce((s, x) => s + x[1], 0);
  const top = sorted.slice(0, limit);
  let cum = 0;

  return top.map(([label, val]) => {
    cum += val;
    return {
      fullLabel: label,
      shortLabel: label.length > 18 ? label.slice(0, 18) + "…" : label,
      val: Number(val.toFixed(1)),
      cumPct: grandTotal > 0 ? Number(((cum / grandTotal) * 100).toFixed(1)) : 0
    };
  });
}

function drawSingleParetoChart(canvasId, chartKey, series, barLabel, barColor, onClickItem) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || typeof Chart === "undefined") return;
  if (state.charts[chartKey]) state.charts[chartKey].destroy();

  state.charts[chartKey] = new Chart(canvas, {
    type: "bar",
    data: {
      labels: series.map(x => x.shortLabel),
      datasets: [
        { label: barLabel, data: series.map(x => x.val), backgroundColor: barColor, borderRadius: 5, yAxisID: "y" },
        { label: "Tích lũy (%)", type: "line", data: series.map(x => x.cumPct), borderColor: "#f59e0b", backgroundColor: "#f59e0b", borderWidth: 2, pointRadius: 4, yAxisID: "y1" }
      ]
    },
    options: {
      animation: false, responsive: true, maintainAspectRatio: false,
      plugins: { tooltip: { callbacks: { title: items => series[items[0].dataIndex]?.fullLabel || "" } } },
      onClick: (_, els) => { if (els.length && onClickItem) onClickItem(series[els[0].index]); },
      scales: {
        y: { beginAtZero: true },
        y1: { position: "right", min: 0, max: 105, grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } }
      }
    }
  });
}

function renderAllParetoCharts(scrA, ippmRows) {
  const isEolOnly = state.ippmMode === "EOL_ONLY";

  // Ẩn card biểu đồ cột dự án IPPM cũ (vì đã có 5 thẻ KPI Neon phía trên)
  if (state.charts.ippmProj) {
    state.charts.ippmProj.destroy();
    delete state.charts.ippmProj;
  }
  const oldProjCanvas = document.getElementById("chartIppmProj");
  if (oldProjCanvas) {
    const oldCard = oldProjCanvas.closest(".card-glass");
    if (oldCard) {
      const parentGrid = oldCard.parentElement;
      oldCard.remove();
      if (parentGrid && parentGrid.children.length === 1) {
        parentGrid.style.gridTemplateColumns = "1fr";
      }
    }
  }

  // 2 Biểu đồ Pareto bên Tab Scrap Cost
  drawSingleParetoChart(
    "chartScrapParetoReason", "scrapParRsn",
    buildParetoSeries(scrA, r => r.reason, r => r.scrapCost),
    "Chi phí Scrap ($)", "#00c4a7",
    item => openEventDeepAnalysis(`Pareto Scrap Lỗi: ${item.fullLabel}`, r => r.reason === item.fullLabel)
  );
  drawSingleParetoChart(
    "chartScrapParetoPart", "scrapParPart",
    buildParetoSeries(scrA, r => r.partNo, r => r.scrapCost),
    "Chi phí Scrap ($)", "#38bdf8",
    item => openEventDeepAnalysis(`Pareto Scrap Mã hàng: ${item.fullLabel}`, r => r.partNo === item.fullLabel)
  );

  // 2 Biểu đồ Pareto bên Tab IPPM (tự động chạy theo đúng bộ lọc 1 hoặc 2)
  const ippmNgOnly = (ippmRows || []).filter(r => Number(r._ippmScrap || 0) > 0);
  drawSingleParetoChart(
    "chartIppmParetoReason", "ippmParRsn",
    buildParetoSeries(ippmNgOnly, r => r.reason, r => r._ippmScrap),
    "SL Hàng Hư (pcs)", "#10b981",
    item => openEventDeepAnalysis(`Pareto IPPM Lỗi: ${item.fullLabel}`, r => r.reason === item.fullLabel && (!isEolOnly || isEolStationRow(r)))
  );
  drawSingleParetoChart(
    "chartIppmParetoStation", "ippmParSt",
    buildParetoSeries(ippmNgOnly, r => r.wcName || (r.machine ? `${r.machine} (WC${r.wc})` : `WC ${r.wc}`), r => r._ippmScrap),
    "SL Hàng Hư (pcs)", "#8b5cf6",
    item => openEventDeepAnalysis(`Pareto IPPM Trạm: ${item.fullLabel}`, r => (r.wcName || (r.machine ? `${r.machine} (WC${r.wc})` : `WC ${r.wc}`)) === item.fullLabel && (!isEolOnly || isEolStationRow(r)))
  );
}
// ==================== [KẾT THÚC JS 16/30] ====================

// ==================== [BẮT ĐẦU JS 17/30 - NHÓM 7A: TOÁN HỌC LEAN SIX SIGMA] ====================
function calcSigmaLevel(dpmo) {
  if (dpmo <= 0) return 6.0;
  if (dpmo >= 933193) return 0.0;
  const p = dpmo / 1000000;
  const c0 = 2.515517, c1 = 0.802853, c2 = 0.010328;
  const d1 = 1.432788, d2 = 0.189269, d3 = 0.001308;
  const q = p < 0.5 ? p : 1 - p;
  const t = Math.sqrt(-2 * Math.log(q));
  let z = t - (c0 + c1 * t + c2 * t * t) / (1 + d1 * t + d2 * t * t + d3 * t * t * t);
  if (p > 0.5) z = -z;
  return Math.max(0, Math.min(6, Number((z + 1.5).toFixed(2))));
}

function computeLeanSixSigmaMetrics(revA, scrA) {
  const sQty = scrA.reduce((s, r) => s + Number(r.scrapQty || 0), 0);
  const gQty = scrA.reduce((s, r) => s + Number(r.goodQty || 0), 0);
  const tOut = gQty > 0 ? gQty + sQty : revA.reduce((s, r) => s + Number(r.qty || 0), 0);
  const totS = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);
  const totR = revA.reduce((s, r) => s + Number(r.revenue || 0), 0);

  const dpmo = tOut > 0 ? Math.round((sQty / tOut) * 1000000) : 0;
  const fty = tOut > 0 ? ((tOut - sQty) / tOut) * 100 : 100;
  const sigma = calcSigmaLevel(dpmo);
  const copqPct = totR > 0 ? (totS / totR) * 100 : 0;

  const dayMap = {};
  scrA.forEach(r => {
    if (!dayMap[r.prodDate]) dayMap[r.prodDate] = { out: 0, ng: 0 };
    dayMap[r.prodDate].out += Number(r.goodQty || 0) + Number(r.scrapQty || 0);
    dayMap[r.prodDate].ng += Number(r.scrapQty || 0);
  });
  const dKeys = Object.keys(dayMap).sort();
  const dRates = dKeys.map(d => dayMap[d].out > 0 ? (dayMap[d].ng / dayMap[d].out) * 100 : 0);
  const meanRate = dRates.length ? dRates.reduce((a, b) => a + b, 0) / dRates.length : 0;
  let mrSum = 0;
  for (let i = 1; i < dRates.length; i++) mrSum += Math.abs(dRates[i] - dRates[i - 1]);
  const sigmaEst = (dRates.length > 1 ? mrSum / (dRates.length - 1) : 0) / 1.128;
  const ucl = meanRate + 3 * sigmaEst;
  const outOfControlDays = dKeys.filter((_, idx) => dRates[idx] > ucl && ucl > 0);

  const rsnMap = {};
  scrA.forEach(r => {
    if (r.scrapCost <= 0 && r.scrapQty <= 0) return;
    if (!rsnMap[r.reason]) rsnMap[r.reason] = { reason: r.reason, cost: 0, qty: 0 };
    rsnMap[r.reason].cost += Number(r.scrapCost || 0);
    rsnMap[r.reason].qty += Number(r.scrapQty || 0);
  });
  const paretoArr = Object.values(rsnMap).sort((a, b) => b.cost - a.cost);
  let cumCost = 0;
  paretoArr.forEach((item, idx) => {
    cumCost += item.cost;
    item.cumPct = totS > 0 ? (cumCost / totS) * 100 : 0;
    item.isVital = item.cumPct <= 80 || idx === 0;
  });

  const m4Map = {};
  scrA.forEach(r => {
    if (r.scrapCost <= 0 && r.scrapQty <= 0) return;
    const mach = r.machine || "Chưa gán máy";
    const wk = r.worker || "Chưa gán CN";
    const key = `${mach}|WC${r.wc}|${wk}`;
    if (!m4Map[key]) m4Map[key] = { machine: mach, wc: r.wc, worker: wk, qty: 0, cost: 0, topRsn: r.reason };
    m4Map[key].qty += Number(r.scrapQty || 0);
    m4Map[key].cost += Number(r.scrapCost || 0);
  });
  const top4M = Object.values(m4Map).sort((a, b) => b.cost - a.cost).slice(0, 12);

  const partRisk = {};
  scrA.forEach(r => {
    if (r.scrapCost <= 0 && r.scrapQty <= 0) return;
    if (!partRisk[r.partNo]) partRisk[r.partNo] = { partNo: r.partNo, project: r.type, cost: 0, qty: 0, days: new Set(), reasons: new Set() };
    partRisk[r.partNo].cost += Number(r.scrapCost || 0);
    partRisk[r.partNo].qty += Number(r.scrapQty || 0);
    partRisk[r.partNo].days.add(r.prodDate);
    partRisk[r.partNo].reasons.add(r.reason);
  });
  const rpnList = Object.values(partRisk).map(p => {
    const sev = Math.min(10, Math.max(1, Math.ceil(p.cost / 25)));
    const occ = Math.min(10, Math.max(1, p.days.size * 2));
    const det = Math.min(10, Math.max(2, p.reasons.size * 3));
    return { ...p, daysCount: p.days.size, sev, occ, det, rpn: sev * occ * det };
  }).sort((a, b) => b.rpn - a.rpn).slice(0, 12);

  return { dpmo, fty, sigma, copqPct, totS, totR, spc: { dKeys, dRates, meanRate, ucl, outOfControlDays }, paretoArr, top4M, rpnList };
}
// ==================== [KẾT THÚC JS 17/30] ====================

// ==================== [BẮT ĐẦU JS 18A/30 - NHÓM 7B: GIẢI THÍCH, WHAT-IF & KPI LEAN SIX SIGMA] ====================
function injectLssExplanations() {
  const tabLss = document.getElementById("tab-lss");
  if (!tabLss || tabLss.dataset.lssExplained === "1") return;

  const guides = [
    {
      elId: "lssSigmaVal",
      note: "📘 Ý nghĩa: Đo độ ổn định quy trình (6σ = 3.4 lỗi/triệu sp). Dưới 4.0σ cảnh báo đỏ cần cải tiến ngay."
    },
    {
      elId: "lssFtyVal",
      note: "📘 Ý nghĩa: Tỷ lệ sản phẩm đạt chuẩn ngay lần đầu không cần sửa lại (First Time Yield)."
    },
    {
      elId: "lssCopqVal",
      note: "📘 Ý nghĩa: Tổng tiền thiệt hại trực tiếp do phế phẩm gây ra (Cost of Poor Quality)."
    },
    {
      elId: "lssVitalCount",
      note: "📘 Ý nghĩa: Quy luật 80/20 — Nhóm ít nguyên nhân cốt lõi nhưng gây ra 80% tổng thiệt hại."
    }
  ];

  guides.forEach(g => {
    const card = document.getElementById(g.elId)?.closest(".card-glass");
    if (card && !card.querySelector(".lss-meaning-sub")) {
      const p = document.createElement("div");
      p.className = "pill-sub lss-meaning-sub";
      p.style.cssText = "margin-top:6px;padding-top:5px;border-top:1px dashed rgba(148,163,184,0.25);font-size:10.5px;line-height:1.4";
      p.textContent = g.note;
      card.appendChild(p);
    }
  });

  const addSectionNote = (targetElId, text) => {
    const card = document.getElementById(targetElId)?.closest(".card-glass");
    if (card && !card.querySelector(".lss-section-explain")) {
      const box = document.createElement("div");
      box.className = "pill-sub lss-section-explain";
      box.style.cssText = "margin-bottom:8px;padding:7px 11px;border-radius:8px;background:rgba(56,189,248,0.08);border-left:3px solid #38bdf8;font-size:11.5px;line-height:1.5";
      box.innerHTML = text;
      const hd = card.querySelector(".card-hd");
      if (hd) hd.insertAdjacentElement("afterend", box);
      else card.insertAdjacentElement("afterbegin", box);
    }
  };

  addSectionNote("chartLssSpc", "💡 <b>Cách đọc SPC:</b> Đường xanh là tỷ lệ lỗi từng ngày; đường đỏ <b>UCL (+3σ)</b> là giới hạn kiểm soát trên. Điểm vượt UCL báo hiệu quy trình mất kiểm soát do nguyên nhân bất thường.");
  addSectionNote("chartLssPareto", "💡 <b>Cách đọc Pareto 80/20:</b> Các cột màu đỏ là nhóm lỗi trọng yếu chiếm 80% thiệt hại. Tập trung xử lý dứt điểm 2–3 cột đầu tiên sẽ giảm nhanh nhất chi phí Scrap.");
  addSectionNote("tbLss4M", "💡 <b>Cách đọc Ma Trận 4M:</b> Gom nhóm thiệt hại theo <b>Máy × Công đoạn × Người vận hành</b> để khoanh vùng chính xác lỗi do thiết bị/khuôn hay do thao tác con người.");
  addSectionNote("tbLssRpn", "💡 <b>Cách đọc FMEA / RPN:</b> Điểm <b>RPN = Mức nghiêm trọng (S) × Tần suất lặp (O) × Khả năng phát hiện (D)</b>. Mã hàng ≥ 150 điểm (nhãn đỏ) có rủi ro tái diễn cao, bắt buộc lập phiếu 8D.");

  tabLss.dataset.lssExplained = "1";
}

function renderLeanSixSigmaTab() {
  if (typeof renderWhatIfSimulator === "function") renderWhatIfSimulator();
  injectLssExplanations();
  if (typeof ensure7QcExtraChartsContainer === "function") ensure7QcExtraChartsContainer();

  const { revA, scrA } = getActiveData();
  const m = computeLeanSixSigmaMetrics(revA, scrA);

  const sigmaEl = document.getElementById("lssSigmaVal");
  if (sigmaEl) {
    sigmaEl.textContent = `${m.sigma.toFixed(2)} σ`;
    const isSigFail = m.sigma > 0 && m.sigma < 4.0;
    sigmaEl.classList.toggle("kpi-fail-red", isSigFail);
    sigmaEl.closest(".card-glass")?.classList.toggle("card-fail-border", isSigFail);
    document.getElementById("lssSigmaNote").textContent = !isSigFail ? "✅ Quy trình kiểm soát tốt (≥ 4σ)" : "🚨 Chưa đạt chuẩn (< 4σ) — Cần cải tiến";
  }

  const ftyEl = document.getElementById("lssFtyVal");
  if (ftyEl) {
    ftyEl.textContent = `${m.fty.toFixed(2)}%`;
    const isFtyFail = m.fty < 99.5;
    ftyEl.classList.toggle("kpi-fail-red", isFtyFail);
    ftyEl.closest(".card-glass")?.classList.toggle("card-fail-border", isFtyFail);
    document.getElementById("lssDpmoNote").textContent = `DPMO / IPPM: ${m.dpmo.toLocaleString()} lỗi / 1 triệu sp`;
  }

  if (document.getElementById("lssCopqVal")) document.getElementById("lssCopqVal").textContent = `$${Math.round(m.totS).toLocaleString()}`;
  if (document.getElementById("lssCopqPct")) document.getElementById("lssCopqPct").textContent = `Chiếm ${m.copqPct.toFixed(2)}% doanh thu`;

  const vitalItems = m.paretoArr.filter(x => x.isVital);
  if (document.getElementById("lssVitalCount")) document.getElementById("lssVitalCount").textContent = `${vitalItems.length} / ${m.paretoArr.length} lỗi`;
  if (document.getElementById("lssVitalNote")) document.getElementById("lssVitalNote").textContent = vitalItems.length ? `Trọng tâm: ${vitalItems.slice(0, 2).map(x => x.reason).join(", ")}` : "Chưa có lỗi";

  const spcBox = document.getElementById("lssSpcAlertBox");
  if (spcBox) {
    if (m.spc.outOfControlDays.length) {
      const dayLinks = m.spc.outOfControlDays
        .map(d => `<span class="lss-spc-day-link" onclick="openEventDeepAnalysis('SPC Ngày vượt ngưỡng: ${d}', r => r.prodDate === '${d}')">${d}</span>`)
        .join("");
      spcBox.innerHTML = `🚨 <b>Phát hiện ${m.spc.outOfControlDays.length} ngày vượt UCL (${m.spc.ucl.toFixed(2)}%) — Bấm vào ngày để phân tích sâu:</b> ${dayLinks}`;
    } else {
      spcBox.innerHTML = `✅ <b>Quy trình ổn định thống kê (In-Control):</b> Toàn bộ các ngày đều nằm dưới UCL (${m.spc.ucl.toFixed(2)}%).`;
    }
  }

  renderLeanSixSigmaChartsAndTables(m);
}
// ==================== [KẾT THÚC JS 18A/30] ====================
// ==================== [BẮT ĐẦU JS 18B/30 - NHÓM 7C: BIỂU ĐỒ & BẢNG LEAN SIX SIGMA] ====================
function renderLeanSixSigmaChartsAndTables(m) {
  if (typeof Chart !== "undefined") {
    const spcCanvas = document.getElementById("chartLssSpc") || document.getElementById("chartSpcControl");
    if (spcCanvas) {
      if (state.charts.lssSpc) state.charts.lssSpc.destroy();
      state.charts.lssSpc = new Chart(spcCanvas, {
        type: "line",
        data: {
          labels: m.spc.dKeys,
          datasets: [
            { label: "Tỷ lệ NG (%)", data: m.spc.dRates.map(v => Number(v.toFixed(3))), borderColor: "#38bdf8", backgroundColor: m.spc.dRates.map(v => v > m.spc.ucl && m.spc.ucl > 0 ? "#ef4444" : "#38bdf8"), pointRadius: 4, tension: 0.2 },
            { label: `UCL (${m.spc.ucl.toFixed(2)}%)`, data: m.spc.dKeys.map(() => Number(m.spc.ucl.toFixed(3))), borderColor: "#ef4444", borderDash: new Array(6, 4), pointRadius: 0 },
            { label: `CL (${m.spc.meanRate.toFixed(2)}%)`, data: m.spc.dKeys.map(() => Number(m.spc.meanRate.toFixed(3))), borderColor: "#10b981", borderDash: new Array(4, 4), pointRadius: 0 }
          ]
        },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false,
          plugins: { datalabelsCustom: { onlyFirstDataset: true } },
          onClick: (_, els) => {
            if (els.length) {
              const dt = m.spc.dKeys[els[0].index];
              openEventDeepAnalysis(`SPC Ngày ${dt}`, r => r.prodDate === dt);
            }
          }
        }
      });
    }

    const top10P = m.paretoArr.slice(0, 10);
    if (state.charts.lssPareto) state.charts.lssPareto.destroy();
    if (document.getElementById("chartLssPareto")) {
      state.charts.lssPareto = new Chart(document.getElementById("chartLssPareto"), {
        type: "bar",
        data: {
          labels: top10P.map(x => x.reason.length > 22 ? x.reason.slice(0, 22) + "…" : x.reason),
          datasets: [
            { label: "Chi phí ($)", data: top10P.map(x => Number(x.cost.toFixed(1))), backgroundColor: top10P.map(x => x.isVital ? "#f43f5e" : "#38bdf8"), borderRadius: 4, yAxisID: "y" },
            { label: "Tích lũy (%)", type: "line", data: top10P.map(x => Number(x.cumPct.toFixed(1))), borderColor: "#fbbf24", borderWidth: 2, yAxisID: "y1" }
          ]
        },
        options: {
          animation: false, responsive: true, maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els.length && top10P[els[0].index]) {
              const it = top10P[els[0].index];
              openEventDeepAnalysis(`Pareto 80/20 Lỗi: ${it.reason}`, r => r.reason === it.reason);
            }
          },
          scales: { y: { beginAtZero: true }, y1: { position: "right", min: 0, max: 105, grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } } }
        }
      });
    }

    const histCanvas = document.getElementById("chartLssHistogramBell");
    const rates = m.spc.dRates;
    const n = rates.length;
    if (histCanvas && n > 0) {
      if (state.charts.lssHistBell) state.charts.lssHistBell.destroy();
      const mean = m.spc.meanRate;
      const variance = n > 1 ? rates.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / (n - 1) : 0;
      const stdDev = Math.sqrt(variance);
      const maxVal = Math.max(m.spc.ucl * 1.15, ...rates, 0.05);
      const binCount = 7;
      const binWidth = maxVal / binCount;
      const binLabels = [], binCounts = new Array(binCount).fill(0), bellCurve = [];

      rates.forEach(v => {
        let idx = Math.min(binCount - 1, Math.max(0, Math.floor(v / binWidth)));
        binCounts[idx]++;
      });
      for (let i = 0; i < binCount; i++) {
        const start = i * binWidth, end = start + binWidth, mid = (start + end) / 2;
        binLabels.push(`${start.toFixed(2)}-${end.toFixed(2)}%`);
        const pdf = stdDev > 0 ? (1 / (stdDev * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * Math.pow((mid - mean) / stdDev, 2)) : 0;
        bellCurve.push(stdDev > 0 ? Number((pdf * n * binWidth).toFixed(2)) : (i === 0 ? n : 0));
      }
      if (document.getElementById("lssNormStatsBadge")) document.getElementById("lssNormStatsBadge").textContent = `μ = ${mean.toFixed(2)}% • σ = ${stdDev.toFixed(2)}%`;
      if (document.getElementById("lssHistogramNote")) document.getElementById("lssHistogramNote").innerHTML = `📌 <b>Đọc biểu đồ chuông:</b> Đỉnh chuông tập trung tại <b>${mean.toFixed(2)}%</b>. Chuông càng hẹp và cao thì chất lượng càng đồng đều.`;

      state.charts.lssHistBell = new Chart(histCanvas, {
        type: "bar",
        data: {
          labels: binLabels,
          datasets: [
            { label: "Số ngày", data: binCounts, backgroundColor: "rgba(56, 189, 248, 0.55)", borderColor: "#38bdf8", borderWidth: 1, borderRadius: 4 },
            { label: "Đường cong chuẩn", type: "line", data: bellCurve, borderColor: "#f472b6", borderWidth: 2.5, tension: 0.42, pointRadius: 3 }
          ]
        },
        options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { datalabelsCustom: { onlyFirstDataset: true } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
      });
    }
  }

  if (document.getElementById("tbLss4M")) {
    document.getElementById("tbLss4M").innerHTML = m.top4M.length ? m.top4M.map((r, i) => `
      <tr class="clickable-row" onclick="openEventDeepAnalysis('4M: ${r.machine.replace(/'/g, "")} • WC ${r.wc}', x => String(x.machine || 'Chưa gán máy').trim() === '${r.machine.replace(/'/g, "\\'").trim()}' && Number(x.wc) === ${Number(r.wc)})">
        <td>#${i + 1}</td><td><b>${r.machine}</b></td><td>WC ${r.wc}</td><td>${r.worker}</td>
        <td class="txt-amber">${r.qty.toLocaleString()}</td><td><b>$${r.cost.toFixed(1)}</b></td><td>${r.topRsn}</td>
      </tr>
    `).join("") : `<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:12px">Chưa phát sinh dữ liệu lỗi trong kỳ lọc.</td></tr>`;
  }

  if (document.getElementById("tbLssRpn")) {
    document.getElementById("tbLssRpn").innerHTML = m.rpnList.length ? m.rpnList.map(p => `
      <tr class="clickable-row" onclick="openEventDeepAnalysis('RPN Mã hàng: ${p.partNo}', x => cleanPart(x.partNo) === cleanPart('${p.partNo}'))">
        <td><b>${p.partNo}</b></td><td>${p.project}</td><td>${p.daysCount} ngày</td><td>${p.sev} × ${p.occ} × ${p.det}</td>
        <td><span class="${p.rpn >= 150 ? "lss-badge-vital" : "lss-badge-trivial"}">${p.rpn} điểm</span></td><td><b>$${p.cost.toFixed(1)}</b></td>
      </tr>
    `).join("") : `<tr><td colspan="6" style="text-align:center;color:#94a3b8;padding:12px">Chưa có mã hàng rủi ro trong kỳ lọc.</td></tr>`;
  }
}
// ==================== [KẾT THÚC JS 18B/30] ====================


// ==================== [BẮT ĐẦU JS 19A/30 - NHÓM 8A: KAIZEN 8D, MA TRẬN RỦI RO & TAB ISO AUDIT] ====================
function recordIsoAudit(clause, detail, target = "-") {
  state.auditLogs.unshift({
    time: new Date().toLocaleString("vi-VN"),
    isoClause: clause,
    target,
    detail,
    pic: document.getElementById("kzPic")?.value.trim() || "QC Admin"
  });
  if (state.auditLogs.length > 300) state.auditLogs.length = 300;
  saveCache();
}

function renderKaizenAndIso(scrA) {
  const pMap = {};
  scrA.forEach(r => {
    if (r.scrapCost <= 0) return;
    const keyP = cleanPart(r.partNo) || r.partNo;
    if (!pMap[keyP]) pMap[keyP] = { partNo: keyP, type: r.type, qty: 0, cost: 0, rsn: r.reason };
    pMap[keyP].qty += Number(r.scrapQty || 0);
    pMap[keyP].cost += Number(r.scrapCost || 0);
  });
  const topParts = Object.values(pMap).sort((a, b) => b.cost - a.cost);
  const totS = topParts.reduce((s, p) => s + p.cost, 0);

  const riskCard = document.getElementById("chartRiskMatrix")?.closest(".card-glass");
  if (riskCard) {
    let riskNote = riskCard.querySelector(".risk-matrix-explain");
    if (!riskNote) {
      riskNote = document.createElement("div");
      riskNote.className = "pill-sub risk-matrix-explain";
      riskNote.style.cssText = "margin-bottom:8px;padding:8px 11px;border-radius:10px;background:rgba(244,114,182,0.08);border-left:3.5px solid #ec4899;font-size:11.5px;line-height:1.5";
      const hd = riskCard.querySelector(".card-hd");
      if (hd) hd.insertAdjacentElement("afterend", riskNote);
    }
    const topCostPart = topParts[0];
    const topQtyPart = topParts.slice().sort((a, b) => b.qty - a.qty)[0];
    riskNote.innerHTML = `
      📐 <b>Công thức tọa độ:</b> Trục ngang <b>X = Tổng SL NG (pcs)</b> • Trục dọc <b>Y = Tổng chi phí Scrap ($)</b> (mỗi chấm hồng là 1 mã hàng).<br>
      💡 <b>Ý nghĩa 4 vùng rủi ro:</b> <b>Góc trên-trái</b> = Đơn giá cao (hư ít pcs nhưng mất nhiều tiền); <b>Góc dưới-phải</b> = Lỗi lặp tần suất lớn (hư nhiều pcs); <b>Góc trên-phải</b> = Vùng nguy hiểm kép (vừa nhiều pcs vừa mất nhiều tiền).<br>
      🛠️ <b>Hành động khuyến nghị:</b> ${topCostPart ? `Ưu tiên khóa lô (D3) &amp; lập 8D cho mã thiệt hại tiền lớn nhất <b>${topCostPart.partNo}</b> (<b>$${topCostPart.cost.toFixed(1)}</b> / ${topCostPart.qty.toLocaleString()} pcs)` : "Chưa phát sinh dữ liệu rủi ro"}${topQtyPart && topQtyPart.partNo !== topCostPart?.partNo ? ` và mã lỗi nhiều số lượng nhất <b>${topQtyPart.partNo}</b> (<b>${topQtyPart.qty.toLocaleString()} pcs</b>)` : ""}.
    `;
  }

  if (typeof Chart !== "undefined" && document.getElementById("chartRiskMatrix")) {
    if (state.charts.risk) state.charts.risk.destroy();
    state.charts.risk = new Chart(document.getElementById("chartRiskMatrix"), {
      type: "scatter",
      data: {
        datasets: [{
          label: "Mã hàng rủi ro",
          data: topParts.slice(0, 25).map(p => ({ x: p.qty, y: Number(p.cost.toFixed(1)), label: p.partNo })),
          backgroundColor: "#f472b6", pointRadius: 6
        }]
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { tooltip: { callbacks: { label: c => `${c.raw.label}: ${c.raw.x} pcs • $${c.raw.y}` } } },
        scales: { x: { title: { display: true, text: "Số lượng NG (pcs)" } }, y: { title: { display: true, text: "Chi phí Scrap ($)" } } }
      }
    });
  }

  if (document.getElementById("tbTopParts")) {
    document.getElementById("tbTopParts").innerHTML = topParts.slice(0, 10).map((p, i) => `
      <tr class="clickable-row" onclick="openEventDeepAnalysis('Mã hàng: ${p.partNo}', r => cleanPart(r.partNo) === cleanPart('${p.partNo}'))">
        <td><b>#${i + 1}</b></td><td><b>${p.partNo}</b></td><td>${p.type}</td><td>${p.qty.toLocaleString()}</td>
        <td class="txt-amber"><b>$${p.cost.toFixed(1)}</b></td><td>${totS > 0 ? ((p.cost / totS) * 100).toFixed(1) : 0}%</td><td>${p.rsn}</td>
      </tr>
    `).join("");
  }

  if (document.getElementById("tbKaizen")) {
    document.getElementById("tbKaizen").innerHTML = state.kaizens.map((k, idx) => `
      <tr>
        <td>${k.date}</td><td><b>${k.partNo}</b></td><td>${k.project}</td><td>${k.reason}</td>
        <td><b>4M:</b> ${k.rootCause}<br><b>8D:</b> ${k.action}</td><td><b>${k.pic}</b></td><td>${k.dueDate || "-"}</td>
        <td><button class="${k.status === "Closed" ? "btn-emerald" : "btn-amber"}" style="padding:3px 9px;font-size:11px" onclick="toggleKaizenStatus(${idx})">${k.status}</button></td>
      </tr>
    `).join("");
  }

  const total8d = state.kaizens.length;
  const closed8d = state.kaizens.filter(k => k.status === "Closed").length;
  const d6Count = state.kaizens.filter(k => k.d6Verified === "VERIFIED").length;
  const d7Count = state.kaizens.filter(k => k.d7DocUpdated === "YES").length;

  const pct8d = total8d > 0 ? Math.round((closed8d / total8d) * 100) : 100;
  const pctD6 = total8d > 0 ? Math.round((d6Count / total8d) * 100) : 0;

  const el8d = document.getElementById("iso8dOnTime");
  if (el8d) {
    el8d.textContent = `${pct8d}%`;
    el8d.classList.toggle("kpi-fail-red", total8d > 0 && pct8d < 100);
    el8d.closest(".card-glass")?.classList.toggle("card-fail-border", total8d > 0 && pct8d < 100);
    document.getElementById("iso8dSummary").textContent = `${closed8d} Closed / ${total8d} Tổng phiếu 8D`;
  }

  const elD6 = document.getElementById("isoD6Rate");
  if (elD6) {
    elD6.textContent = `${pctD6}%`;
    elD6.classList.toggle("kpi-fail-red", total8d > 0 && pctD6 < 100);
    elD6.closest(".card-glass")?.classList.toggle("card-fail-border", total8d > 0 && pctD6 < 100);
  }

  if (document.getElementById("isoD7Rate")) document.getElementById("isoD7Rate").textContent = `${total8d > 0 ? Math.round((d7Count / total8d) * 100) : 0}%`;
  if (document.getElementById("isoLogCount")) document.getElementById("isoLogCount").textContent = `${state.auditLogs.length} bản ghi`;

  if (document.getElementById("tbIso8dList")) {
    document.getElementById("tbIso8dList").innerHTML = state.kaizens.map(k => `
      <tr>
        <td>${k.date}</td><td><b>${k.partNo}</b></td><td>${k.project}</td>
        <td>${k.d3Containment || "<i style='color:#94a3b8'>Chưa nhập D3</i>"}</td>
        <td>${k.d6Verified === "VERIFIED" ? '<span class="iso-pill-verified">✅ Đã xác nhận</span>' : '<span class="iso-pill-pending">⏳ Chờ kiểm chứng</span>'}</td>
        <td>${k.d7DocUpdated === "YES" ? '<span class="iso-pill-verified">✅ Đã cập nhật</span>' : '<span class="iso-pill-pending">Chưa cập nhật</span>'}</td>
        <td><b>${k.pic}</b></td><td><b>${k.status}</b></td>
      </tr>
    `).join("");
  }

  if (document.getElementById("tbIsoAuditLogs")) {
    document.getElementById("tbIsoAuditLogs").innerHTML = state.auditLogs.map(l => `
      <tr>
        <td>${l.time}</td><td><b class="txt-cyan">${l.isoClause}</b></td><td>${l.target}</td><td>${l.detail}</td><td><b>${l.pic}</b></td>
      </tr>
    `).join("");
  }
}

function toggleKaizenStatus(idx) {
  const item = state.kaizens[idx];
  if (!item) return;
  const order = ["Open", "Monitoring", "Closed"];
  const nextStatus = order[(order.indexOf(item.status) + 1) % order.length];
  if (nextStatus === "Closed" && item.d6Verified !== "VERIFIED") {
    return toast("🚫 Chuẩn IATF 16949: Phải xác nhận D6 (Hiệu lực sau cải tiến) mới được đóng Closed!");
  }
  item.status = nextStatus;
  saveCache();
  recordIsoAudit("IATF 10.2.3 • Trạng thái 8D", `Chuyển phiếu 8D mã ${item.partNo} sang [${nextStatus}]`, item.partNo);
  renderAll();
  pushKaizenSync();
}
// ==================== [KẾT THÚC JS 19A/30] ====================


// ==================== [BẮT ĐẦU JS 19B/30 - NHÓM 8C: GIAO DIỆN LỊCH SỬ REWORK, HÒA VỐN & SO SÁNH LỢI/LỖ] ====================
function renderReworkHistoryInKaizen() {
  const tabKaizen = document.getElementById("tab-kaizen");
  if (!tabKaizen) return;

  let section = document.getElementById("kaizenReworkAnalysisSection");
  if (!section) {
    section = document.createElement("div");
    section.id = "kaizenReworkAnalysisSection";
    section.style.marginTop = "14px";
    tabKaizen.appendChild(section);
  }

  const list = Array.isArray(state.reworks) ? state.reworks : [];
  const rates = Array.isArray(state.laborRates)
    ? state.laborRates.slice().sort((a, b) => String(b.effectiveDate).localeCompare(String(a.effectiveDate)))
    : [];

  const totSaved = list.reduce((s, r) => s + Number(r.scrapSaved || 0), 0);
  const totCost  = list.reduce((s, r) => s + Number(r.reworkCost || 0), 0);
  const totNet   = totSaved - totCost;
  const totQty   = list.reduce((s, r) => s + Number(r.reworkQty || 0), 0);
  const currentRate = getEffectiveLaborRate(new Date().toISOString().slice(0, 10));

  section.innerHTML = `
    <div class="card-glass" style="border:1.5px solid rgba(16,185,129,0.45)">
      <div class="card-hd" style="flex-wrap:wrap;gap:8px">
        <span>🔧 Lịch Sử Rework, Điểm Hòa Vốn &amp; Đánh Giá Hiệu Quả Kinh Tế</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn-cyan" style="padding:4px 11px;font-size:11.5px" onclick="promptAddLaborRateMilestone()">💲 Hiệu chỉnh Đơn giá nhân công ($${currentRate.toFixed(2)}/h)</button>
          <button type="button" class="btn-emerald" style="padding:4px 11px;font-size:11.5px" onclick="exportReworkHistoryExcel()">📥 Xuất Excel Rework</button>
        </div>
      </div>

      <div class="grid-3" style="margin-bottom:12px">
        <div class="all-sub-box rev-accent" style="padding:10px 12px">
          <div class="all-sub-lbl">💰 Chi Phí Scrap Cứu Được (${totQty.toLocaleString()} pcs)</div>
          <div class="all-sub-val txt-cyan" style="font-size:20px">$${totSaved.toFixed(2)}</div>
          <div class="pill-sub" style="font-size:10.5px">= SL Rework × Đơn giá Scrap ($)</div>
        </div>
        <div class="all-sub-box scr-accent" style="padding:10px 12px">
          <div class="all-sub-lbl">👷 Tổng Chi Phí Nhân Công Rework</div>
          <div class="all-sub-val txt-amber" style="font-size:20px">$${totCost.toFixed(2)}</div>
          <div class="pill-sub" style="font-size:10.5px">= (SL × Giây/pcs ÷ 3600) × Đơn giá $/giờ</div>
        </div>
        <div class="all-sub-box" style="padding:10px 12px;border-left:3px solid ${totNet >= 0 ? "#10b981" : "#ef4444"}">
          <div class="all-sub-lbl">⚖️ Hiệu Quả Ròng (Lợi / Không Lợi)</div>
          <div class="all-sub-val ${totNet >= 0 ? "txt-emerald" : "kpi-fail-red"}" style="font-size:20px">${totNet >= 0 ? `+$${totNet.toFixed(2)} (CÓ LỢI)` : `-$${Math.abs(totNet).toFixed(2)} (KHÔNG LỢI)`}</div>
          <div class="pill-sub" style="font-size:10.5px">${totNet >= 0 ? "✅ Tiết kiệm được chi phí so với hủy Scrap" : "🚨 Chi phí nhân công cao hơn giá trị hàng"}</div>
        </div>
      </div>

      <div style="margin-bottom:12px;padding:8px 11px;border-radius:10px;background:rgba(15,23,42,0.55);border:1px solid rgba(56,189,248,0.25);font-size:11.5px">
        <div style="font-weight:800;margin-bottom:5px;color:#7dd3fc">📅 Bảng Mốc Đơn Giá Nhân Công Rework ($/giờ) Đang Áp Dụng:</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          ${rates.map((rt, idx) => `
            <span style="display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:99px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.4)">
              <span>Từ <b>${rt.effectiveDate}</b>: <b class="txt-emerald">$${Number(rt.ratePerHour).toFixed(2)}/giờ</b> ${rt.note ? `(${rt.note})` : ""}</span>
              ${rates.length > 1 ? `<span style="color:#ef4444;cursor:pointer;font-weight:900" onclick="deleteLaborRateMilestone(${idx})" title="Xóa mốc giá này">✖</span>` : ""}
            </span>
          `).join("")}
        </div>
      </div>

      <div class="tbl-scroll" style="max-height:320px">
        <table>
          <thead>
            <tr>
              <th>Ngày Sửa</th><th>Mã Hàng</th><th>Lỗi</th><th>Người Làm</th>
              <th>SL Rework</th><th>Thực Tế vs Hòa Vốn</th><th>Đơn Giá Công</th>
              <th>Scrap Cứu ($)</th><th>Phí Rework ($)</th><th>So Sánh Lợi / Không Lợi</th><th>Xóa</th>
            </tr>
          </thead>
          <tbody>
            ${list.length ? list.map((r, i) => {
              const net = Number(r.netBenefit || (Number(r.scrapSaved || 0) - Number(r.reworkCost || 0)));
              const isProfit = net >= 0;
              const uPrice = Number(r.unitScrapPrice || (Number(r.reworkQty || 0) > 0 ? Number(r.scrapSaved || 0) / Number(r.reworkQty) : 0));
              const lRate = Number(r.laborRatePerHour || 3.5);
              const maxBreakEvenSec = lRate > 0 ? Math.floor((uPrice / lRate) * 3600) : 0;
              return `
                <tr>
                  <td><b>${r.reworkDate}</b><div class="pill-sub" style="font-size:10px">SX: ${r.prodDate}</div></td>
                  <td><b>${r.partNo}</b> (WC ${r.wc})<div class="pill-sub" style="font-size:10px">${r.project}</div></td>
                  <td>${r.reason || "-"}</td>
                  <td><b>${r.pic}</b></td>
                  <td class="txt-emerald"><b>${Number(r.reworkQty).toLocaleString()} pcs</b></td>
                  <td><b>${r.secPerPc}s/pc</b><div class="pill-sub" style="font-size:10px">Hòa vốn: <b>≤ ${maxBreakEvenSec}s</b></div></td>
                  <td>$${lRate.toFixed(2)}/h</td>
                  <td class="txt-cyan"><b>$${Number(r.scrapSaved).toFixed(2)}</b></td>
                  <td class="txt-amber"><b>$${Number(r.reworkCost).toFixed(2)}</b></td>
                  <td><span class="${isProfit ? "iso-pill-verified" : "iso-pill-pending"}">${isProfit ? `✅ Lời +$${net.toFixed(2)}` : `🚨 Lỗ -$${Math.abs(net).toFixed(2)}`}</span></td>
                  <td><button class="btn-red" style="padding:2px 7px;font-size:10.5px" onclick="deleteReworkHistoryRow(${i})">🗑️</button></td>
                </tr>
              `;
            }).join("") : `<tr><td colspan="11" style="text-align:center;color:#94a3b8;padding:16px">Chưa có dữ liệu Rework. Hãy bấm nút <b>🔧 Rework</b> trong bảng chi tiết lỗi để ghi nhận!</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
// ==================== [KẾT THÚC JS 19B/30] ====================


// ==================== [BẮT ĐẦU JS 19C/30 - NHÓM 8D: QUẢN LÝ MỐC ĐƠN GIÁ NHÂN CÔNG REWORK] ====================
window.promptAddLaborRateMilestone = async function() {
  if (!verifyAdminEditPass()) return;
  const todayIso = new Date().toISOString().slice(0, 10);
  const effDate = prompt("📅 Nhập NGÀY HIỆU LỰC của đơn giá nhân công mới (YYYY-MM-DD):", todayIso);
  if (!effDate) return;

  const rawRate = prompt("💲 Nhập ĐƠN GIÁ NHÂN CÔNG MỚI ($ / giờ):", String(getEffectiveLaborRate(effDate)));
  if (rawRate === null) return;
  const rateVal = Number(rawRate);
  if (isNaN(rateVal) || rateVal <= 0) return alert("❌ Đơn giá nhân công phải lớn hơn 0!");

  const note = prompt("📝 Ghi chú (ví dụ: Tăng lương định kỳ, Ca đêm...):", "") || "";

  state.laborRates = (state.laborRates || []).filter(x => x.effectiveDate !== effDate.trim());
  state.laborRates.push({ effectiveDate: effDate.trim(), ratePerHour: rateVal, note: note.trim() });
  localStorage.setItem("tc01_labor_rates", JSON.stringify(state.laborRates));

  state.reworks.forEach(r => {
    const newRate = getEffectiveLaborRate(r.reworkDate);
    r.laborRatePerHour = newRate;
    const hrs = (Number(r.reworkQty || 0) * Number(r.secPerPc || 0)) / 3600;
    r.reworkCost = Number((hrs * newRate).toFixed(4));
    r.netBenefit = Number((Number(r.scrapSaved || 0) - r.reworkCost).toFixed(4));
  });
  localStorage.setItem("tc01_reworks", JSON.stringify(state.reworks));

  saveCache();
  renderReworkHistoryInKaizen();
  toast(`✅ Đã lưu đơn giá nhân công $${rateVal.toFixed(2)}/giờ từ ngày ${effDate.trim()}!`);

  if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
    await fetch(state.gasUrl, {
      method: "POST", mode: "no-cors",
      body: JSON.stringify({ action: "syncLaborRates", list: state.laborRates, reworks: state.reworks })
    });
  }
};

window.deleteLaborRateMilestone = async function(sortedIdx) {
  if (!verifyAdminEditPass()) return;
  const sorted = state.laborRates.slice().sort((a, b) => String(b.effectiveDate).localeCompare(String(a.effectiveDate)));
  const target = sorted[sortedIdx];
  if (!target || !confirm(`Xóa mốc đơn giá ngày ${target.effectiveDate} ($${target.ratePerHour}/h)?`)) return;

  state.laborRates = state.laborRates.filter(x => x.effectiveDate !== target.effectiveDate);
  localStorage.setItem("tc01_labor_rates", JSON.stringify(state.laborRates));
  saveCache();
  renderReworkHistoryInKaizen();

  if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
    await fetch(state.gasUrl, {
      method: "POST", mode: "no-cors",
      body: JSON.stringify({ action: "syncLaborRates", list: state.laborRates, reworks: state.reworks })
    });
  }
};
// ==================== [KẾT THÚC JS 19C/30] ====================
// ==================== [BẮT ĐẦU JS 19D/30 - NHÓM 8E: XÓA LỊCH SỬ REWORK & XUẤT EXCEL] ====================
window.deleteReworkHistoryRow = async function(idx) {
  if (!verifyAdminEditPass()) return;
  const item = state.reworks[idx];
  if (!item || !confirm(`Xóa bản ghi Rework [${item.partNo} - ${item.reworkDate}]?`)) return;
  state.reworks.splice(idx, 1);
  localStorage.setItem("tc01_reworks", JSON.stringify(state.reworks));
  saveCache();
  renderReworkHistoryInKaizen();
  if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
    await fetch(state.gasUrl, {
      method: "POST", mode: "no-cors",
      body: JSON.stringify({ action: "deleteReworkHistory", id: item.id })
    });
  }
};

async function exportReworkHistoryExcel() {
  if (!state.reworks.length) return toast("⚠️ Chưa có dữ liệu lịch sử Rework!");
  await ensureXlsxLoaded();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.reworks.map(r => {
    const uPrice = Number(r.unitScrapPrice || (Number(r.reworkQty || 0) > 0 ? Number(r.scrapSaved || 0) / Number(r.reworkQty) : 0));
    const lRate = Number(r.laborRatePerHour || 3.5);
    const maxSec = lRate > 0 ? Math.floor((uPrice / lRate) * 3600) : 0;
    return {
      "Ngày Sửa": r.reworkDate,
      "Ngày SX": r.prodDate,
      "Mã Hàng": r.partNo,
      "Dự Án": r.project,
      "Công Đoạn": `WC ${r.wc}`,
      "Lỗi": r.reason,
      "Người Làm": r.pic,
      "SL Rework (pcs)": r.reworkQty,
      "Tiêu Chuẩn Thực Tế (giây/pcs)": r.secPerPc,
      "Ngưỡng Hòa Vốn Tối Đa (giây/pcs)": maxSec,
      "Đơn Giá Công ($/h)": lRate,
      "Scrap Tiết Kiệm ($)": r.scrapSaved,
      "Chi Phí Rework ($)": r.reworkCost,
      "Lợi / Không Lợi ($)": r.netBenefit,
      "Đánh Giá": r.netBenefit >= 0 ? "CÓ LỢI" : "KHÔNG LỢI"
    };
  })), "Lich_Su_Rework");
  XLSX.writeFile(wb, `Danh_Gia_Hieu_Qua_Rework_TC01_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
// ==================== [KẾT THÚC JS 19D/30] ====================


// ==================== [BẮT ĐẦU JS 20/30 - NHÓM 8B: QUÉT MÃ THIẾU ĐƠN GIÁ / REVENUE] ====================
function getMissingRevenueItems() {
  const priceMap = new Map((state.master.price || []).map(p => [cleanPart(p.partNo), Number(p.price || 0)]));
  const revStats = new Map();
  const scrStats = new Map();

  state.revenue.forEach(r => {
    const p = cleanPart(r.partNo);
    if (!p) return;
    const cur = revStats.get(p) || { qty: 0, rev: 0, project: r.type || "Other" };
    cur.qty += Number(r.qty || 0);
    cur.rev += Number(r.revenue || 0);
    revStats.set(p, cur);
  });

  state.scrap.forEach(r => {
    const p = cleanPart(r.partNo);
    if (!p) return;
    const cur = scrStats.get(p) || { scrapQty: 0, project: r.type || "Other" };
    cur.scrapQty += Number(r.scrapQty || 0);
    scrStats.set(p, cur);
  });

  const result = [];
  new Set([...revStats.keys(), ...scrStats.keys()]).forEach(p => {
    const rv = revStats.get(p);
    const sc = scrStats.get(p);
    const unitPrice = priceMap.get(p) || 0;
    const totalRev = rv ? rv.rev : 0;
    const revQty = rv ? rv.qty : 0;
    const scrapQty = sc ? sc.scrapQty : 0;
    if (totalRev > 0 || (revQty <= 0 && scrapQty <= 0)) return;

    const fileSource = rv && sc ? "BOTH" : (rv ? "REVENUE" : "SCRAP");
    result.push({
      partNo: p,
      project: (rv && rv.project !== "Other" ? rv.project : (sc?.project || "Other")),
      fileSource,
      missingType: unitPrice <= 0 ? "NO_PRICE" : "NO_REV_ROW",
      curPrice: unitPrice,
      revQty,
      scrapQty,
      issue: unitPrice <= 0 ? "Thiếu đơn giá (Sheet Price = $0)" : "Đã có giá nhưng chưa có dòng Revenue"
    });
  });
  return result;
}

function refreshMissingTableRows() {
  const alertBox = document.getElementById("missingRevAlertBox");
  const tbody = document.getElementById("tbMissingRevBody");
  if (!alertBox || !tbody) return;

  const allItems = getMissingRevenueItems();
  window._lastMissingRevParts = allItems;
  if (!allItems.length) { alertBox.style.display = "none"; return; }

  alertBox.style.display = "block";
  document.getElementById("missingRevHeaderTxt").innerHTML = `⚠️ Cảnh Báo: Phát hiện <b>${allItems.length}</b> mã hàng thiếu Đơn giá / Revenue ($0)`;

  const srcF = document.getElementById("fltMissingSrc")?.value || "ALL";
  const typeF = document.getElementById("fltMissingType")?.value || "ALL";
  const sortBy = document.getElementById("sortMissingBy")?.value || "REV_QTY_DESC";
  const kwF = String(document.getElementById("fltMissingKw")?.value || "").trim().toLowerCase();

  let filtered = allItems.filter(item => {
    if (srcF !== "ALL" && item.fileSource !== srcF) return false;
    if (typeF !== "ALL" && item.missingType !== typeF) return false;
    if (kwF && !`${item.partNo} ${item.project}`.toLowerCase().includes(kwF)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === "REV_QTY_DESC") return b.revQty - a.revQty || b.scrapQty - a.scrapQty;
    if (sortBy === "SCRAP_QTY_DESC") return b.scrapQty - a.scrapQty || b.revQty - a.revQty;
    return a.partNo.localeCompare(b.partNo);
  });

  const badge = s => s === "REVENUE" ? '<span class="pill-src-rev">🟩 File Revenue</span>' : (s === "SCRAP" ? '<span class="pill-src-scr">🟧 File Scrap/IPPM</span>' : '<span class="pill-src-both">🟦 Cả 2 File</span>');

  tbody.innerHTML = filtered.map((m, i) => `
    <tr>
      <td>${i + 1}</td><td><b class="txt-amber">${m.partNo}</b></td><td>${m.project}</td><td>${badge(m.fileSource)}</td>
      <td><b>${m.revQty.toLocaleString()}</b> pcs</td><td><b>${m.scrapQty.toLocaleString()}</b> pcs</td><td>${m.issue}</td>
      <td>
        <div class="price-inline-wrap">
          <input type="number" step="0.001" min="0" class="input-glass price-inline-input" data-part="${m.partNo}" value="${m.curPrice > 0 ? m.curPrice : ""}" placeholder="0.00" />
          <button class="btn-emerald" style="padding:4px 8px;font-size:11px" onclick="saveSingleInlinePrice('${m.partNo}', this)">💾 Lưu</button>
        </div>
      </td>
    </tr>
  `).join("");
}
// ==================== [KẾT THÚC JS 20/30] ====================
// ==================== [BẮT ĐẦU JS 21A/30 - NHÓM 9A: CẢNH BÁO SPC & KHUNG 7 QC TOOLS] ====================
function buildSpcActionPlan(dateStr, ratePct, levelText, scrRowsOfDay) {
  const dayNg = (scrRowsOfDay || []).filter(r => r.prodDate === dateStr && Number(r.scrapQty || 0) > 0);
  const rsnMap = {};
  const wcMap = {};
  dayNg.forEach(r => {
    const rsn = String(r.reason || "Lỗi khác").trim();
    const wc  = String(r.wcName || r.machine || r.wc || "Chưa rõ trạm").trim();
    rsnMap[rsn] = (rsnMap[rsn] || 0) + Number(r.scrapQty || 0);
    wcMap[wc]   = (wcMap[wc]   || 0) + Number(r.scrapQty || 0);
  });

  const topRsn = Object.entries(rsnMap).sort((a, b) => b[1] - a[1])[0];
  const topWc  = Object.entries(wcMap).sort((a, b) => b[1] - a[1])[0];
  const rsnTxt = topRsn ? `${topRsn[0]} (${topRsn[1]} pcs)` : "Chưa ghi nhận mã lỗi chi tiết";
  const wcTxt  = topWc  ? `${topWc[0]} (${topWc[1]} pcs)`   : "Toàn chuyền";

  let actionSteps = "";
  if (levelText.includes("Vượt UCL")) {
    actionSteps = `1) Dừng chuyền / Khoanh vùng 100% lô hàng ngày ${dateStr} (Containment D3) • 2) Kiểm tra ngay thông số máy & jig tại trạm <b>${wcTxt}</b> • 3) Mở phiếu 8D bắt buộc cho lỗi <b>${rsnTxt}</b>.`;
  } else if (levelText.includes("Vượt Warning")) {
    actionSteps = `1) Tăng tần suất lấy mẫu kiểm tra (IPQC) tại trạm <b>${wcTxt}</b> • 2) Rà soát 4M (Man-Machine-Material-Method) đối với lỗi <b>${rsnTxt}</b> • 3) Cảnh báo tổ trưởng ca sản xuất.`;
  } else {
    actionSteps = `1) Theo dõi sát xu hướng ca tiếp theo tại trạm <b>${wcTxt}</b> • 2) Kiểm tra lại tiêu chuẩn thao tác (WI) & vật tư đầu vào liên quan lỗi <b>${rsnTxt}</b> để ngăn vượt ngưỡng +2σ.`;
  }

  return {
    dateStr,
    ratePct,
    levelText,
    topReason: rsnTxt,
    topStation: wcTxt,
    actionSteps
  };
}

function ensure7QcExtraChartsContainer() {
  const spcCanvas = document.getElementById("chartSpcControl") || document.querySelector("#tab-lss canvas");
  if (!spcCanvas) return;
  const spcCard = spcCanvas.closest(".card-glass");
  if (!spcCard || document.getElementById("lssSpcAlertBox")) return;

  const alertBox = document.createElement("div");
  alertBox.id = "lssSpcAlertBox";
  alertBox.style.marginTop = "12px";
  spcCard.appendChild(alertBox);

  const extraGrid = document.createElement("div");
  extraGrid.id = "lssExtra7QcGrid";
  extraGrid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:12px;margin-top:12px";
  extraGrid.innerHTML = `
    <div class="card-glass" style="padding:14px">
      <div class="card-hd" style="margin-bottom:8px">
        <span>🔔 Biểu Đồ Histogram &amp; Đường Cong Chuông Phân Phối Chuẩn (Tỷ Lệ NG %)</span>
        <span id="lssNormStatsBadge" class="pill-sub" style="font-size:11px;font-weight:700"></span>
      </div>
      <div style="height:240px;position:relative">
        <canvas id="chartLssHistogramBell"></canvas>
      </div>
      <div id="lssHistogramNote" class="pill-sub" style="font-size:11.5px;margin-top:8px"></div>
    </div>

    <div class="card-glass" style="padding:14px">
      <div class="card-hd" style="margin-bottom:8px">
        <span>💠 Biểu Đồ Phân Tán (Scatter Plot): Sản Lượng vs Số Lượng Lỗi NG</span>
        <span id="lssScatterCorrBadge" class="pill-sub" style="font-size:11px;font-weight:700"></span>
      </div>
      <div style="height:240px;position:relative">
        <canvas id="chartLssScatterCorr"></canvas>
      </div>
      <div id="lssScatterNote" class="pill-sub" style="font-size:11.5px;margin-top:8px"></div>
    </div>
  `;
  spcCard.insertAdjacentElement("afterend", extraGrid);
}

function renderSpcAlertPanel(alertDays, nearThreshold, ucl) {
  const alertBox = document.getElementById("lssSpcAlertBox");
  if (!alertBox) return;

  if (alertDays.length > 0) {
    alertBox.innerHTML = `
      <div style="background:rgba(239,68,68,0.1);border:1.5px solid rgba(245,158,11,0.55);border-radius:12px;padding:11px 14px">
        <div style="font-weight:800;font-size:13px;color:#fbbf24;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
          <span>🚨 Cảnh Báo Điểm Tiệm Cận / Vượt Giới Hạn SPC (${alertDays.length} ngày cần chú ý)</span>
          <span class="pill-sub" style="font-size:11px">Ngưỡng tiệm cận: ≥ ${nearThreshold.toFixed(2)}%</span>
        </div>
        <div style="display:grid;gap:8px">
          ${alertDays.map(a => {
            const isRed = a.levelText.includes("UCL") || a.levelText.includes("Warning");
            const badgeColor = isRed ? "#ef4444" : "#f59e0b";
            return `
              <div style="background:rgba(15,23,42,0.65);border-left:4px solid ${badgeColor};border-radius:8px;padding:8px 11px;font-size:12px">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;margin-bottom:4px">
                  <span><b>📅 Ngày ${a.dateStr}</b> — Tỷ lệ NG: <b style="color:${badgeColor};font-size:13px">${a.ratePct.toFixed(2)}%</b> <span style="background:${badgeColor}22;border:1px solid ${badgeColor};color:${badgeColor};padding:1px 7px;border-radius:99px;font-size:10.5px;font-weight:700">${a.levelText}</span></span>
                  <button type="button" class="ms-btn-act" style="padding:2px 8px;font-size:11px" onclick="openEventDeepAnalysis('Chi tiết lỗi SPC ngày ${a.dateStr}', r => r.prodDate === '${a.dateStr}' && Number(r.scrapQty || 0) > 0)">🔍 Xem chi tiết &amp; Lập 8D</button>
                </div>
                <div class="pill-sub" style="font-size:11.5px;margin-bottom:3px">• Nguyên nhân chính: <b>${a.topReason}</b> • Trạm: <b>${a.topStation}</b></div>
                <div style="color:#e2e8f0;font-size:11.5px">🛠️ <b>Phương án hành động:</b> ${a.actionSteps}</div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  } else {
    alertBox.innerHTML = `
      <div style="background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.4);border-radius:10px;padding:9px 12px;font-size:12px;color:#34d399">
        ✅ <b>Quá trình đang ổn định thống kê:</b> Tất cả các ngày đều nằm an toàn dưới ngưỡng tiệm cận (${nearThreshold.toFixed(2)}%) và giới hạn kiểm soát UCL (${ucl.toFixed(2)}%).
      </div>
    `;
  }
}
// ==================== [KẾT THÚC JS 21A/30] ====================
// ==================== [BẮT ĐẦU JS 21B/30 - TÍNH TOÁN DỰ BÁO NGÂN SÁCH EOM & WHAT-IF] ====================
function renderWhatIfSimulator() {
  const tabLss = document.getElementById("tab-lss");
  if (!tabLss) return;

  let box = document.getElementById("lssWhatIfSimulatorBox");
  if (!box) {
    box = document.createElement("div");
    box.id = "lssWhatIfSimulatorBox";
    box.style.marginBottom = "14px";
    tabLss.insertBefore(box, tabLss.firstChild);
  }

  const { yr, mo, revA, scrA } = getActiveData();
  const tgts = (state.master.target || []).filter(t =>
    String(t.year) === yr && (mo === "ALL" || multiFilterState.months.includes(String(t.month).padStart(2, "0")))
  );

  // 1. Tổng hợp số liệu thực tế hiện tại
  const totRev = revA.reduce((s, r) => s + Number(r.revenue || 0), 0);
  const totScrapCost = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);

  const isEolOnly = state.ippmMode === "EOL_ONLY";
  const ippmScrRows = isEolOnly ? scrA.filter(r => Number(r.wc) === 80) : scrA;
  const totGoodPcs = revA.reduce((s, r) => s + Number(r.qty || 0), 0);
  const totNgPcs = ippmScrRows.reduce((s, r) => s + Number(r.scrapQty || 0), 0);

  // 2. Lấy Target chuẩn
  const validRateTgts = tgts.filter(t => Number(t.scrapRate || 0) > 0);
  const tgtScrapRatePct = validRateTgts.length
    ? (validRateTgts.reduce((s, t) => s + Number(t.scrapRate || 0), 0) / validRateTgts.length) * 100
    : 0.50;

  const validIppmTgts = tgts.filter(t => Number(t.ippm || 0) > 0);
  const tgtIppm = validIppmTgts.length
    ? validIppmTgts.reduce((s, t) => s + Number(t.ippm || 0), 0) / validIppmTgts.length
    : 2000;

  // 3. Dự báo ngân sách cuối tháng (End-of-Month Burn Rate Forecast)
  const activeDates = Array.from(new Set([...revA.map(r => r.prodDate), ...scrA.map(r => r.prodDate)].filter(Boolean))).sort();
  const elapsedWorkDays = Math.max(1, activeDates.length);
  const latestDateStr = activeDates[activeDates.length - 1] || `${yr}-12-01`;
  const latestMonth = Number(latestDateStr.slice(5, 7)) || 12;
  const daysInMonth = new Date(Number(yr), latestMonth, 0).getDate();
  const currentDayOfMonth = Number(latestDateStr.slice(8, 10)) || elapsedWorkDays;

  const estTotalWorkDays = Math.max(elapsedWorkDays, Math.round(daysInMonth * (26 / 30)));
  const remainingWorkDays = currentDayOfMonth >= daysInMonth - 1 ? 0 : Math.max(0, estTotalWorkDays - elapsedWorkDays);

  const dailyScrapBurn = totScrapCost / elapsedWorkDays;
  const dailyRevBurn = totRev / elapsedWorkDays;
  const projEomScrapCost = totScrapCost + dailyScrapBurn * remainingWorkDays;
  const projEomRev = totRev + dailyRevBurn * remainingWorkDays;
  const projEomRatePct = projEomRev > 0 ? (projEomScrapCost / projEomRev) * 100 : 0;
  const projEomBudget = projEomRev * (tgtScrapRatePct / 100);
  const projEomOverBudget = projEomScrapCost - projEomBudget;

  // 4. Tính toán bài toán ngược (Reverse Gap) để đạt Target
  const maxAllowedScrapCost = totRev * (tgtScrapRatePct / 100);
  const needReduceCost = Math.max(0, totScrapCost - maxAllowedScrapCost);
  const needReduceCostPct = totScrapCost > 0 ? Math.min(100, (needReduceCost / totScrapCost) * 100) : 0;

  const requiredRevForTarget = tgtScrapRatePct > 0 ? (totScrapCost / (tgtScrapRatePct / 100)) : totRev;
  const needIncreaseRev = Math.max(0, requiredRevForTarget - totRev);

  const tgtDefectRatio = tgtIppm / 1e6;
  const maxAllowedNgPcs = tgtDefectRatio < 1 ? Math.floor((tgtDefectRatio * totGoodPcs) / (1 - tgtDefectRatio)) : totNgPcs;
  const needReduceNgPcs = Math.max(0, totNgPcs - maxAllowedNgPcs);
  const needReduceNgPct = totNgPcs > 0 ? Math.min(100, (needReduceNgPcs / totNgPcs) * 100) : 0;

  const requiredGoodForIppm = tgtDefectRatio > 0 ? Math.ceil((totNgPcs * (1 - tgtDefectRatio)) / tgtDefectRatio) : totGoodPcs;
  const needIncreaseGoodPcs = Math.max(0, requiredGoodForIppm - totGoodPcs);

  // 5. Phân rã gợi ý theo Top 3 Mã hàng gây thiệt hại nhiều nhất
  const partMap = {};
  scrA.forEach(r => {
    const p = cleanPart(r.partNo);
    if (!p) return;
    if (!partMap[p]) partMap[p] = { partNo: p, type: r.type, qty: 0, cost: 0 };
    partMap[p].qty += Number(r.scrapQty || 0);
    partMap[p].cost += Number(r.scrapCost || 0);
  });
  const topParts = Object.values(partMap).sort((a, b) => b.cost - a.cost).slice(0, 3);

  renderWhatIfSimulatorUI(box, {
    totRev, totScrapCost, totGoodPcs, totNgPcs, tgtScrapRatePct, tgtIppm,
    elapsedWorkDays, remainingWorkDays, estTotalWorkDays,
    dailyScrapBurn, projEomScrapCost, projEomRatePct, projEomBudget, projEomOverBudget,
    maxAllowedScrapCost, needReduceCost, needReduceCostPct, needIncreaseRev,
    maxAllowedNgPcs, needReduceNgPcs, needReduceNgPct, needIncreaseGoodPcs,
    topParts
  });
}
// ==================== [KẾT THÚC JS 21B/30] ====================
// ==================== [BẮT ĐẦU JS 21C/30 - GIAO DIỆN EOM FORECAST & THANH TRƯỢT WHAT-IF] ====================
function renderWhatIfSimulatorUI(box, d) {
  const partSuggestionsHtml = d.topParts.length ? d.topParts.map(p => {
    const unitPrice = p.qty > 0 ? (p.cost / p.qty) : 0;
    const pcsToCutByCost = (unitPrice > 0 && d.needReduceCost > 0) ? Math.min(p.qty, Math.ceil(d.needReduceCost / unitPrice)) : 0;
    const pcsToCutByIppm = d.needReduceNgPcs > 0 ? Math.min(p.qty, d.needReduceNgPcs) : 0;
    return `
      <div class="all-sub-box" style="padding:8px 10px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b>${p.partNo}</b>
          <span class="pill-sub" style="font-size:10.5px">${p.type}</span>
        </div>
        <div class="pill-sub" style="font-size:11px;margin-top:3px">
          Đang hư: <b class="txt-amber">${p.qty.toLocaleString()} pcs</b> (<b>$${p.cost.toFixed(1)}</b>)
        </div>
        <div style="font-size:11px;margin-top:4px;color:#38bdf8">
          ${d.needReduceCost > 0
            ? `🎯 Giảm <b>${pcsToCutByCost.toLocaleString()} pcs</b> mã này → tiết kiệm <b>$${(pcsToCutByCost * unitPrice).toFixed(1)}</b>`
            : (d.needReduceNgPcs > 0 ? `🎯 Giảm <b>${pcsToCutByIppm.toLocaleString()} pcs</b> mã này để kéo IPPM về chuẩn` : "✅ Đã đạt chuẩn Target")}
        </div>
      </div>
    `;
  }).join("") : `<div class="pill-sub">Chưa có dữ liệu mã hàng lỗi trong kỳ lọc.</div>`;

  const defaultCutPct = Math.round(Math.max(d.needReduceCostPct, d.needReduceNgPct));

  box.innerHTML = `
    <div class="card-glass" style="border:1.5px solid rgba(56,189,248,0.45)">
      <div class="card-hd" style="flex-wrap:wrap;gap:8px">
        <span>🔮 Dự Báo Ngân Sách Cuối Tháng &amp; Mô Phỏng Giả Định (What-If Simulator)</span>
        <span class="pill-sub" style="font-size:11px">Target đang áp dụng: Scrap Rate ≤ <b>${d.tgtScrapRatePct.toFixed(2)}%</b> • IPPM ≤ <b>${Math.round(d.tgtIppm).toLocaleString()}</b></span>
      </div>

      <div class="grid-3" style="margin-bottom:12px">
        <div class="all-sub-box" style="padding:10px 12px;border-left:3.5px solid #38bdf8">
          <div class="all-sub-lbl">🔥 Tốc Độ Tiêu Hao Scrap Bình Quân</div>
          <div class="all-sub-val txt-cyan" style="font-size:19px">$${d.dailyScrapBurn.toFixed(1)} / ngày</div>
          <div class="pill-sub" style="font-size:10.5px">Đã chạy <b>${d.elapsedWorkDays} ngày</b> • Còn dự kiến <b>${d.remainingWorkDays} ngày</b> làm việc</div>
        </div>
        <div class="all-sub-box" style="padding:10px 12px;border-left:3.5px solid ${d.projEomOverBudget > 0 ? "#ef4444" : "#10b981"}">
          <div class="all-sub-lbl">📅 Dự Báo Tổng Scrap Cuối Kỳ (EOM)</div>
          <div class="all-sub-val ${d.projEomOverBudget > 0 ? "kpi-fail-red" : "txt-emerald"}" style="font-size:19px">$${Math.round(d.projEomScrapCost).toLocaleString()} (${d.projEomRatePct.toFixed(2)}%)</div>
          <div class="pill-sub" style="font-size:10.5px">Ngân sách cho phép cuối kỳ: <b>$${Math.round(d.projEomBudget).toLocaleString()}</b></div>
        </div>
        <div class="all-sub-box" style="padding:10px 12px;border-left:3.5px solid ${d.projEomOverBudget > 0 ? "#f59e0b" : "#10b981"}">
          <div class="all-sub-lbl">🛡️ Cảnh Báo Chênh Lệch Ngân Sách Cuối Kỳ</div>
          <div class="all-sub-val ${d.projEomOverBudget > 0 ? "txt-amber" : "txt-emerald"}" style="font-size:19px">${d.projEomOverBudget > 0 ? `Vượt +$${Math.round(d.projEomOverBudget).toLocaleString()}` : `An toàn -$${Math.round(Math.abs(d.projEomOverBudget)).toLocaleString()}`}</div>
          <div class="pill-sub" style="font-size:10.5px">${d.projEomOverBudget > 0 ? `🚨 Cần hạ tốc độ lỗi xuống dưới $${(d.projEomBudget / d.estTotalWorkDays).toFixed(1)}/ngày` : "✅ Tốc độ hiện tại nằm trong vùng an toàn ngân sách"}</div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:12px">
        <div class="all-sub-box" style="padding:10px 12px;border-left:3.5px solid #f43f5e">
          <div style="font-weight:800;font-size:12px;margin-bottom:4px">📉 Phương Án 1: Cắt Giảm Hàng Hư (Giữ nguyên Output)</div>
          <div style="font-size:12px;line-height:1.55">
            • Để đạt <b>Scrap Rate (${d.tgtScrapRatePct.toFixed(2)}%)</b>: ${d.needReduceCost > 0
              ? `Cần giảm <b class="kpi-fail-red">$${d.needReduceCost.toFixed(1)}</b> (tương đương giảm <b>${d.needReduceCostPct.toFixed(1)}%</b> chi phí Scrap hiện tại).`
              : `<b class="txt-emerald">✅ Đã đạt Target</b> (Dư địa an toàn $${(d.maxAllowedScrapCost - d.totScrapCost).toFixed(1)}).`}<br>
            • Để đạt <b>IPPM (${Math.round(d.tgtIppm).toLocaleString()})</b>: ${d.needReduceNgPcs > 0
              ? `Cần giảm <b class="kpi-fail-red">${d.needReduceNgPcs.toLocaleString()} pcs</b> hàng NG (giảm <b>${d.needReduceNgPct.toFixed(1)}%</b> số lỗi).`
              : `<b class="txt-emerald">✅ Đã đạt Target</b> (Dư địa an toàn ${(d.maxAllowedNgPcs - d.totNgPcs).toLocaleString()} pcs).`}
          </div>
        </div>

        <div class="all-sub-box" style="padding:10px 12px;border-left:3.5px solid #10b981">
          <div style="font-weight:800;font-size:12px;margin-bottom:4px">📈 Phương Án 2: Tăng Thêm Output Sạch (Giữ nguyên số lỗi)</div>
          <div style="font-size:12px;line-height:1.55">
            • Để pha loãng <b>Scrap Rate về ${d.tgtScrapRatePct.toFixed(2)}%</b>: ${d.needIncreaseRev > 0
              ? `Cần chạy thêm <b class="txt-cyan">+$${Math.round(d.needIncreaseRev).toLocaleString()}</b> doanh thu sạch (tăng <b>+${d.totRev > 0 ? ((d.needIncreaseRev / d.totRev) * 100).toFixed(1) : 100}%</b>).`
              : `<b class="txt-emerald">✅ Doanh thu hiện tại đã đủ gánh mức Scrap.</b>`}<br>
            • Để pha loãng <b>IPPM về ${Math.round(d.tgtIppm).toLocaleString()}</b>: ${d.needIncreaseGoodPcs > 0
              ? `Cần sản xuất thêm <b class="txt-emerald">+${d.needIncreaseGoodPcs.toLocaleString()} pcs</b> hàng đạt chuẩn không lỗi.`
              : `<b class="txt-emerald">✅ Sản lượng Good Output hiện tại đã đạt chuẩn IPPM.</b>`}
          </div>
        </div>
      </div>

      <div style="padding:10px 12px;border-radius:12px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.28);margin-bottom:12px">
        <div style="font-weight:800;font-size:12px;margin-bottom:8px;color:#38bdf8">🎚️ Kéo Thanh Giả Định Để Kiểm Thử Kịch Bản Cải Tiến:</div>
        <div class="grid-2" style="margin-bottom:10px">
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px">
              <span>Giả định <b>Giảm Scrap / Hàng NG</b>:</span>
              <b id="wiCutPctLbl" class="txt-amber">-${defaultCutPct}%</b>
            </div>
            <input type="range" id="wiCutSlider" min="0" max="100" step="1" value="${defaultCutPct}" style="width:100%;cursor:pointer" oninput="recalcWhatIfPreview()">
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px">
              <span>Giả định <b>Tăng thêm Output / Doanh thu</b>:</span>
              <b id="wiBoostPctLbl" class="txt-emerald">+0%</b>
            </div>
            <input type="range" id="wiBoostSlider" min="0" max="100" step="1" value="0" style="width:100%;cursor:pointer" oninput="recalcWhatIfPreview()">
          </div>
        </div>
        <div id="wiSimResultStrip" class="grid-3"></div>
      </div>

      <div style="font-weight:800;font-size:11.5px;margin-bottom:6px">🎯 Gợi Ý Cắt Giảm Trực Tiếp Trên Top Mã Hàng Gây Thiệt Hại Lớn Nhất:</div>
      <div class="grid-3">${partSuggestionsHtml}</div>
    </div>
  `;

  window._wiBaseData = {
    totRev: d.totRev,
    totScrapCost: d.totScrapCost,
    totGoodPcs: d.totGoodPcs,
    totNgPcs: d.totNgPcs,
    tgtScrapRatePct: d.tgtScrapRatePct,
    tgtIppm: d.tgtIppm
  };
  recalcWhatIfPreview();
}
// ==================== [KẾT THÚC JS 21C/30] ====================
// ==================== [BẮT ĐẦU JS 21D/30 - TÍNH TOÁN THANH TRƯỢT MÔ PHỎNG WHAT-IF] ====================
window.recalcWhatIfPreview = function() {
  const b = window._wiBaseData;
  if (!b) return;
  const cutPct = Number(document.getElementById("wiCutSlider")?.value || 0);
  const boostPct = Number(document.getElementById("wiBoostSlider")?.value || 0);

  if (document.getElementById("wiCutPctLbl")) document.getElementById("wiCutPctLbl").textContent = `-${cutPct}%`;
  if (document.getElementById("wiBoostPctLbl")) document.getElementById("wiBoostPctLbl").textContent = `+${boostPct}%`;

  const simScrapCost = b.totScrapCost * (1 - cutPct / 100);
  const simRev = b.totRev * (1 + boostPct / 100);
  const simRatePct = simRev > 0 ? (simScrapCost / simRev) * 100 : 0;

  const simNgPcs = Math.round(b.totNgPcs * (1 - cutPct / 100));
  const simGoodPcs = Math.round(b.totGoodPcs * (1 + boostPct / 100));
  const simTotalUnits = simGoodPcs + simNgPcs;
  const simIppm = simTotalUnits > 0 ? (simNgPcs / simTotalUnits) * 1e6 : 0;

  const dpmo = Math.max(0.1, simIppm);
  const simSigma = simTotalUnits > 0 ? Math.max(0, 0.8406 + Math.sqrt(Math.max(0, 29.37 - 2.221 * Math.log(dpmo)))) : 0;

  const passRate = simRatePct <= b.tgtScrapRatePct;
  const passIppm = simIppm <= b.tgtIppm;

  const strip = document.getElementById("wiSimResultStrip");
  if (strip) {
    strip.innerHTML = `
      <div class="all-sub-box" style="padding:8px 10px">
        <div class="all-sub-lbl">Scrap Rate % Giả Định (Target ≤ ${b.tgtScrapRatePct.toFixed(2)}%)</div>
        <div class="all-sub-val ${passRate ? "txt-emerald" : "kpi-fail-red"}" style="font-size:17px">${simRatePct.toFixed(2)}% ${passRate ? "✅ ĐẠT" : "🚨 VƯỢT"}</div>
        <div class="pill-sub" style="font-size:10.5px">Scrap còn: $${simScrapCost.toFixed(1)} / Rev: $${Math.round(simRev).toLocaleString()}</div>
      </div>
      <div class="all-sub-box" style="padding:8px 10px">
        <div class="all-sub-lbl">IPPM Giả Định (Target ≤ ${Math.round(b.tgtIppm).toLocaleString()})</div>
        <div class="all-sub-val ${passIppm ? "txt-emerald" : "kpi-fail-red"}" style="font-size:17px">${Math.round(simIppm).toLocaleString()} ${passIppm ? "✅ ĐẠT" : "🚨 VƯỢT"}</div>
        <div class="pill-sub" style="font-size:10.5px">NG còn: ${simNgPcs.toLocaleString()} pcs / Good: ${simGoodPcs.toLocaleString()}</div>
      </div>
      <div class="all-sub-box" style="padding:8px 10px">
        <div class="all-sub-lbl">Mức Sigma Quy Trình Dự Kiến</div>
        <div class="all-sub-val txt-cyan" style="font-size:17px">${simSigma.toFixed(2)} σ</div>
        <div class="pill-sub" style="font-size:10.5px">Tiết kiệm thêm: <b>$${(b.totScrapCost - simScrapCost).toFixed(1)}</b></div>
      </div>
    `;
  }
};
// ==================== [KẾT THÚC JS 21D/30] ====================



// ==================== [BẮT ĐẦU JS 22/30 - NHÓM 9A: GIẢI THÍCH CÔNG THỨC & HÀNH ĐỘNG] ====================
const LSS_KNOWLEDGE_BASE = {
  donutProj: {
    title: "🍩 Cơ Cấu Phân Bổ Chi Phí Scrap Theo Dự Án",
    formula: "Tỷ trọng (%) = (Scrap Cost của Dự án / Tổng Scrap Cost toàn xưởng) × 100%",
    meaning: "Cho biết dây chuyền nào đang chiếm tỷ trọng thiệt hại lớn nhất để phân bổ nhân lực QC ưu tiên.",
    action: "Bấm trực tiếp vào miếng bánh hoặc tên dự án để mở popup phân tích lặp lại, sửa dự án hoặc lập phiếu 8D."
  },
  trendMonth: {
    title: "📈 Xu Hướng Doanh Thu & Tỷ Lệ Scrap (%) Theo 12 Tháng",
    formula: "Cột xanh = Doanh thu tháng ($) • Đường hồng = Tỷ lệ Scrap Cost / Doanh thu (%)",
    meaning: "Theo dõi sự biến động chất lượng qua từng tháng. Đường hồng tăng vọt khi doanh thu ổn định là dấu hiệu bất thường.",
    action: "Bấm vào cột tháng bất kỳ để truy xuất chi tiết lô lỗi phát sinh trong tháng đó."
  },
  ippmOverview: {
    title: "⚡ Chỉ Số IPPM (Good: FA100002/Packaging | NG: FA100003/Quality check)",
    formula: "IPPM = (Tổng SL Hàng Hư tại FA100003 / (Tổng Good tại FA100002 + Tổng NG tại FA100003)) × 1,000,000",
    meaning: "Số sản phẩm lỗi phát hiện tại Quality check tính trên mỗi 1 triệu sản phẩm hoàn thành.",
    action: "Khi IPPM vượt Target (màu đỏ): Bấm vào điểm ngày cao nhất trên biểu đồ để kiểm tra quy luật lặp lại SPC."
  },
  paretoGeneral: {
    title: "📊 Biểu Đồ Pareto 80/20 (Nguyên Nhân Lỗi / Mã Hàng / Trạm)",
    formula: "Cột = Giá trị thiệt hại ($ hoặc pcs) giảm dần • Đường cam = % Tích lũy cộng dồn",
    meaning: "Xác định nhóm 20% nguyên nhân cốt lõi gây ra tới 80% tổng thiệt hại tài chính.",
    action: "Bấm vào 2–3 cột cao nhất bên trái biểu đồ → Bấm '+ 8D' để mở hành động khắc phục ngay."
  },
  sigma: {
    title: "📐 Mức Năng Lực Quy Trình (Sigma Level)",
    formula: "DPMO = (Tổng SL NG / Tổng Sản Lượng) × 1,000,000 → Quy đổi chuẩn Z-Score (+1.5σ)",
    meaning: "• ≥ 4.0σ: Quy trình kiểm soát tốt.\n• < 4.0σ (Cảnh báo đỏ): Biến động lớn, cần giảm sai lỗi.",
    action: "Tập trung xử lý các ngày vượt ngưỡng đỏ trên biểu đồ SPC và kiểm soát chặt thông số máy."
  },
  fty: {
    title: "✅ Tỷ Lệ Đạt Lần Đầu (First Time Yield - FTY %)",
    formula: "FTY (%) = [(Tổng Sản Lượng - Tổng SL NG) / Tổng Sản Lượng] × 100%",
    meaning: "Tỷ lệ sản phẩm vượt qua công đoạn kiểm tra ngay lần đầu tiên mà không bị loại bỏ.",
    action: "Theo dõi FTY theo từng ca/máy để phát hiện sớm hao mòn khuôn hoặc thao tác chưa chuẩn."
  },
  copq: {
    title: "💸 Chi Phí Chất Lượng Kém (Cost of Poor Quality - COPQ)",
    formula: "COPQ ($) = Σ (SL NG × Đơn giá Scrap) • Tỷ trọng (%) = (COPQ / Doanh Thu) × 100%",
    meaning: "Đo lường trực tiếp số tiền lợi nhuận bị mất trắng do phế phẩm gây ra.",
    action: "Ưu tiên xử lý các mã hàng đứng đầu biểu đồ Pareto 80/20 để thu hồi chi phí nhanh nhất."
  },
  vital: {
    title: "🎯 Nhóm Lỗi Trọng Yếu (Vital Few 80/20)",
    formula: "Cộng dồn chi phí lỗi từ cao xuống thấp đến mốc ≤ 80% tổng thiệt hại.",
    meaning: "Các cột màu đỏ là nhóm lỗi trọng yếu cần dồn nguồn lực giải quyết trước.",
    action: "Bắt buộc lập phiếu 8D (D3 Containment + D6 Kiểm chứng) cho toàn bộ nhóm lỗi màu đỏ."
  },
  spc: {
    title: "📈 Biểu Đồ Kiểm Soát Thống Kê SPC (I-MR / p-Chart)",
    formula: "CL = Trung bình tỷ lệ NG ngày • UCL = CL + 3 × (MR̄ / 1.128)",
    meaning: "• Chấm đỏ vượt UCL: Quy trình mất kiểm soát do nguyên nhân đặc biệt (Special Cause).",
    action: "Bấm vào điểm đỏ hoặc ngày cảnh báo để soi biểu đồ lặp lại và truy xuất lô WO."
  },
  matrix4m: {
    title: "🔍 Ma Trận Điểm Nóng 4M (Machine × Work Cycle × Worker)",
    formula: "Gom nhóm dữ liệu theo [Tên Máy + Công đoạn WC + Công nhân] xếp hạng theo thiệt hại ($).",
    meaning: "Phân tách nhanh lỗi do thiết bị/khuôn hay do thao tác con người.",
    action: "Bấm vào dòng bất kỳ để mở popup phân tích sâu và tạo phiếu 8D."
  },
  rpn: {
    title: "🚨 Chỉ Số Ưu Tiên Rủi Ro FMEA / RPN (S × O × D)",
    formula: "RPN = Severity (1-10) × Occurrence (Số ngày lặp 1-10) × Detection (1-10)",
    meaning: "RPN ≥ 150 điểm (Nhãn đỏ): Rủi ro nghiêm trọng, lỗi tái diễn nhiều ngày.",
    action: "Ưu tiên khóa lô hàng (D3) và cập nhật PFMEA / Control Plan (D7)."
  }
};

function openLssGuideModal(topicKey) {
  const info = LSS_KNOWLEDGE_BASE[topicKey];
  if (!info) return;

  document.getElementById("lssGuideTitle").textContent = info.title;
  document.getElementById("lssGuideFormula").textContent = info.formula;
  document.getElementById("lssGuideMeaning").textContent = info.meaning;
  document.getElementById("lssGuideAction").textContent = info.action;

  const { revA, scrA } = getActiveData();
  const totS = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);
  const totR = revA.reduce((s, r) => s + Number(r.revenue || 0), 0);
  const rate = totR > 0 ? (totS / totR) * 100 : 0;
  const zeroRows = scrA.filter(r => Number(r.scrapQty || 0) > 0 && Number(r.scrapCost || 0) <= 0);

  const dynBox = document.getElementById("lssGuideDynamicAdvice");
  const hasWarn = zeroRows.length > 0 || rate > 0.35;
  dynBox.className = `action-advice-box ${hasWarn ? "warn" : ""}`;
  dynBox.style.marginTop = "10px";
  dynBox.innerHTML = `
    <div style="font-weight:800;margin-bottom:4px">⚡ Phân Tích Thực Tế Kỳ Đang Lọc &amp; Hành Động Ngay:</div>
    <div>• Tỷ lệ Scrap hiện tại: <b>${rate.toFixed(2)}%</b> ($${Math.round(totS).toLocaleString()} / $${Math.round(totR).toLocaleString()})</div>
    ${zeroRows.length ? `<div>• ⚠️ Cảnh báo: Đang có <b>${zeroRows.length} dòng NG bị tính $0</b> do thiếu đơn giá → Bấm vào thẻ Tổng Hợp All hoặc vào tab <b>Upload Data</b> để nhập giá ngay!</div>` : "<div>• ✅ Dữ liệu đơn giá &amp; tỷ lệ lỗi đang được kiểm soát tốt.</div>"}
  `;

  document.getElementById("lssGuideModal").style.display = "flex";
}
// ==================== [KẾT THÚC JS 22/30] ====================

// ==================== [BẮT ĐẦU JS 23A/30 - NHÓM 9B: POPUP PHÂN TÍCH (DÙNG BỘ LỌC NGOÀI & XÓA HÀNG LOẠT)] ====================
let _deepRecurrenceChart = null;
let _deepSpcTrendChart = null;

function quickInlinePriceFix(partNo, wc) {
  const cleanP = cleanPart(partNo);
  const rawPrice = prompt(`💲 Nhập đơn giá mới ($) cho mã hàng [${cleanP}] (WC ${wc}):`);
  if (rawPrice === null) return;
  const val = Number(rawPrice);
  if (isNaN(val) || val <= 0) return toast("⚠️ Đơn giá phải lớn hơn 0!");

  const defaultDate = "2026-01-01";
  const rawDate = prompt(`📅 Nhập NGÀY HIỆU LỰC áp dụng giá $${val} (Định dạng YYYY-MM-DD):`, defaultDate);
  if (rawDate === null) return;
  const effDate = parseSmartExcelDate(rawDate, "") || "2026-01-01";

  applyUpdatedPrices([{ partNo: cleanP, price: val }], effDate);
  toast(`✅ Đã lưu giá $${val} cho mã ${cleanP} áp dụng từ ngày ${effDate}!`);
  document.getElementById("eventDeepModal").style.display = "none";
}

function toggleAllDeepCheckboxes(masterCb) {
  document.querySelectorAll(".deep-row-chk").forEach(cb => { cb.checked = masterCb.checked; });
  updateDeepBulkDeleteButton();
}

function updateDeepBulkDeleteButton() {
  const count = document.querySelectorAll(".deep-row-chk:checked").length;
  const btn = document.getElementById("btnDeepBulkDelete");
  if (btn) {
    btn.style.display = count > 0 ? "inline-flex" : "none";
    btn.textContent = `🗑️ Xóa ${count} mục đã chọn`;
  }
}

function openEventDeepAnalysis(title, filterFn) {
  const { scrA } = getActiveData();
  const matchedInPeriod = scrA.filter(filterFn);
  state.currentDeepRows = matchedInPeriod;

  const totalNg = matchedInPeriod.reduce((s, r) => s + Number(r.scrapQty || 0), 0);
  const totalRw = matchedInPeriod.reduce((s, r) => s + Number(r.reworkQty || 0), 0);
  const totalCost = matchedInPeriod.reduce((s, r) => s + Number(r.scrapCost || 0), 0);

  const totalOutByDay = {};
  scrA.forEach(r => {
    totalOutByDay[r.prodDate] = (totalOutByDay[r.prodDate] || 0) + Number(r.goodQty || 0) + Number(r.scrapQty || 0);
  });

  const dayMap = {};
  matchedInPeriod.forEach(r => {
    if (!dayMap[r.prodDate]) dayMap[r.prodDate] = { ng: 0, cost: 0 };
    dayMap[r.prodDate].ng += Number(r.scrapQty || 0);
    dayMap[r.prodDate].cost += Number(r.scrapCost || 0);
  });

  const days = Object.keys(dayMap).sort();
  const rates = days.map(d => {
    const out = totalOutByDay[d] || dayMap[d].ng;
    return out > 0 ? Number(((dayMap[d].ng / out) * 100).toFixed(3)) : 0;
  });

  const cl = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  let mrSum = 0;
  for (let i = 1; i < rates.length; i++) mrSum += Math.abs(rates[i] - rates[i - 1]);
  const sigma = (rates.length > 1 ? mrSum / (rates.length - 1) : 0) / 1.128;
  const warnLimit = cl + 2 * sigma;
  const ucl = cl + 3 * sigma;

  const spcPatterns = [];
  const overUclDays = days.filter((_, i) => rates[i] > ucl && ucl > 0);
  if (overUclDays.length) spcPatterns.push(`🚨 <b>Rule 1 (Vượt +3σ UCL):</b> ${overUclDays.length} ngày đột biến (${overUclDays.join(", ")})`);

  let maxRunAbove = 0, curRun = 0;
  rates.forEach(v => {
    if (v > cl && cl > 0) { curRun++; maxRunAbove = Math.max(maxRunAbove, curRun); }
    else curRun = 0;
  });
  if (maxRunAbove >= 4) spcPatterns.push(`⚠️ <b>Rule 2 (Run lặp lại trên CL):</b> Chuỗi <b>${maxRunAbove} ngày liên tiếp</b> tỷ lệ lỗi vượt trung bình (${cl.toFixed(2)}%)`);

  const rsnCount = {}, machCount = {};
  matchedInPeriod.forEach(r => {
    rsnCount[r.reason] = (rsnCount[r.reason] || 0) + Number(r.scrapQty || 0);
    const mKey = r.machine || `WC ${r.wc}`;
    machCount[mKey] = (machCount[mKey] || 0) + Number(r.scrapQty || 0);
  });
  const topRsn = Object.entries(rsnCount).sort((a, b) => b[1] - a[1])[0];
  const topMach = Object.entries(machCount).sort((a, b) => b[1] - a[1])[0];

  document.getElementById("deepModalTitle").textContent = `🔍 Phân Tích Chuyên Sâu: ${title}`;
  document.getElementById("deepModalSub").textContent = `Đang hiển thị ${matchedInPeriod.length} lượt ghi nhận theo bộ lọc hiện tại • Lặp lại trên ${days.length} ngày`;
  document.getElementById("deepSpcSubHd").textContent = `📈 Biểu Đồ Kiểm Soát Thống Kê SPC (Tỷ Lệ NG % • CL: ${cl.toFixed(2)}% • +2σ: ${warnLimit.toFixed(2)}% • UCL +3σ: ${ucl.toFixed(2)}%)`;

  document.getElementById("deepSummaryStats").innerHTML = `
    • Tổng Scrap thực tế: <b class="txt-amber">${totalNg.toLocaleString()} pcs</b> (<b>$${totalCost.toFixed(1)}</b>)${totalRw > 0 ? ` • Đã Rework: <b class="txt-emerald">${totalRw.toLocaleString()} pcs</b>` : ""}<br>
    ${topRsn ? `• Nguyên nhân trội nhất: <b>${topRsn[0]}</b> (${topRsn[1].toLocaleString()} pcs)<br>` : ""}
    ${topMach ? `• Trạm / Máy tập trung: <b>${topMach[0]}</b> (${topMach[1].toLocaleString()} pcs)` : ""}
  `;

  const zeroPriceRows = matchedInPeriod.filter(r => Number(r.scrapQty || 0) > 0 && Number(r.scrapCost || 0) <= 0);
  document.getElementById("deepForecastText").innerHTML = `
    <b>🔮 Quy Luật Lặp Lại SPC &amp; Dự Báo:</b><br>
    ${spcPatterns.length ? spcPatterns.join("<br>") : `✅ Chưa vi phạm chuỗi Run/Trend SPC (Tỷ lệ trung bình CL = <b>${cl.toFixed(2)}%</b>).`}<br>
    ${zeroPriceRows.length ? `<span style="color:#ef4444;font-weight:700">⚠️ Có ${zeroPriceRows.length} dòng bị $0.00 do thiếu giá → Bấm "💲 Nhập giá ($0)" ở bảng dưới để cập nhật!</span>` : ""}
  `;

  document.getElementById("deepActionText").innerHTML = `
    <b>🛠️ Hành Động Khuyến Nghị Ngay:</b><br>
    1. <b>D3 (Containment):</b> Khoanh vùng kiểm tra 100% các lô WO tại ${topMach ? `<b>${topMach[0]}</b>` : "trạm liên quan"}.<br>
    2. <b>Thao tác nhanh:</b> Tích chọn nhiều dòng để <b>Xóa hàng loạt</b>, bấm <b>🔧 Rework</b> để chuyển hàng sửa lại (tự tính điểm hòa vốn &amp; chi phí công), hoặc bấm <b>✏️</b> để gán Dự án/Giá.
  `;

  renderDeepModalChartsAndTable(matchedInPeriod, days, dayMap, rates, cl, warnLimit, ucl);
  document.getElementById("eventDeepModal").style.display = "flex";
}
// ==================== [KẾT THÚC JS 23A/30] ====================

// ==================== [BẮT ĐẦU JS 23B/30 - NHÓM 9C: BIỂU ĐỒ & BẢNG CHI TIẾT POPUP (REWORK + XÓA CHỌN)] ====================
function renderDeepModalChartsAndTable(matchedInPeriod, days, dayMap, rates, cl, warnLimit, ucl) {
  const tblBody = document.getElementById("tbDeepBody");
  const tableEl = tblBody?.closest("table");
  if (tableEl) {
    let bulkBar = document.getElementById("deepBulkActionBar");
    if (!bulkBar) {
      bulkBar = document.createElement("div");
      bulkBar.id = "deepBulkActionBar";
      bulkBar.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap";
      tableEl.parentElement.insertBefore(bulkBar, tableEl);
    }
    bulkBar.innerHTML = `
      <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;cursor:pointer">
        <input type="checkbox" id="chkDeepSelectAll" onchange="toggleAllDeepCheckboxes(this)">
        <span>Chọn tất cả (${matchedInPeriod.slice(0, 150).length} dòng hiển thị)</span>
      </label>
      <button type="button" id="btnDeepBulkDelete" class="btn-red" style="display:none;padding:5px 12px;font-size:11.5px" onclick="handleBulkDeleteDeepRows()">🗑️ Xóa mục đã chọn</button>
    `;

    const theadRow = tableEl.querySelector("thead tr");
    if (theadRow && !theadRow.querySelector(".th-deep-chk")) {
      const thChk = document.createElement("th");
      thChk.className = "th-deep-chk";
      thChk.style.width = "32px";
      thChk.innerHTML = `<input type="checkbox" onchange="toggleAllDeepCheckboxes(this)">`;
      theadRow.insertBefore(thChk, theadRow.firstChild);
    }
  }

  if (typeof Chart !== "undefined") {
    if (_deepRecurrenceChart) _deepRecurrenceChart.destroy();
    _deepRecurrenceChart = new Chart(document.getElementById("chartDeepRecurrence"), {
      type: "bar",
      data: {
        labels: days,
        datasets: [
          { label: "SL NG (pcs)", data: days.map(d => dayMap[d].ng), backgroundColor: "#38bdf8", borderRadius: 4, yAxisID: "y" },
          { label: "Chi phí ($)", type: "line", data: days.map(d => Number(dayMap[d].cost.toFixed(1))), borderColor: "#f43f5e", backgroundColor: "#f43f5e", borderWidth: 2, pointRadius: 4, yAxisID: "y1" }
        ]
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        scales: { y: { beginAtZero: true }, y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { callback: v => "$" + v } } }
      }
    });

    if (_deepSpcTrendChart) _deepSpcTrendChart.destroy();
    _deepSpcTrendChart = new Chart(document.getElementById("chartDeepSpcControl"), {
      type: "line",
      data: {
        labels: days,
        datasets: [
          { label: "Tỷ lệ NG (%)", data: rates, borderColor: "#38bdf8", backgroundColor: rates.map(v => v > ucl && ucl > 0 ? "#ef4444" : (v > warnLimit && warnLimit > 0 ? "#f59e0b" : "#38bdf8")), pointRadius: 5, tension: 0.2 },
          { label: `UCL +3σ (${ucl.toFixed(2)}%)`, data: days.map(() => Number(ucl.toFixed(3))), borderColor: "#ef4444", borderDash: new Array(6, 4), pointRadius: 0 },
          { label: `Warning +2σ (${warnLimit.toFixed(2)}%)`, data: days.map(() => Number(warnLimit.toFixed(3))), borderColor: "#f59e0b", borderDash: new Array(3, 3), pointRadius: 0 },
          { label: `CL TB (${cl.toFixed(2)}%)`, data: days.map(() => Number(cl.toFixed(3))), borderColor: "#10b981", borderDash: new Array(4, 4), pointRadius: 0 }
        ]
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { datalabelsCustom: { onlyFirstDataset: true } },
        scales: { y: { beginAtZero: true, ticks: { callback: v => v + "%" } } }
      }
    });
  }

  tblBody.innerHTML = matchedInPeriod.slice(0, 150).map(r => {
    const safeRsn = String(r.reason || "").replace(/'/g, "\\'");
    const attrRsn = String(r.reason || "").replace(/"/g, "&quot;");
    const isZeroCost = Number(r.scrapQty || 0) > 0 && Number(r.scrapCost || 0) <= 0;
    const costCell = isZeroCost
      ? `<button class="btn-amber" style="padding:3px 8px;font-size:11px" onclick="quickInlinePriceFix('${r.partNo}', ${r.wc})">💲 Nhập giá ($0)</button>`
      : `<b>$${Number(r.scrapCost || 0).toFixed(2)}</b>`;
    const rwBadge = Number(r.reworkQty || 0) > 0
      ? `<div style="font-size:10px;color:#34d399;margin-top:2px">🔧 Rework: <b>${r.reworkQty}</b> (${r.reworkPic || ""} • ${r.reworkDate || ""})</div>`
      : "";

    return `
      <tr>
        <td><input type="checkbox" class="deep-row-chk" data-date="${r.prodDate}" data-part="${r.partNo}" data-wc="${Number(r.wc || 0)}" data-reason="${attrRsn}" onchange="updateDeepBulkDeleteButton()"></td>
        <td>${r.prodDate}</td><td><b>${r.partNo}</b></td><td>${r.wo || "-"}</td><td>WC ${r.wc}</td>
        <td>${r.machine || "-"}</td><td>${r.worker || "-"}</td>
        <td class="txt-amber"><b>${r.scrapQty}</b>${rwBadge}</td><td>${costCell}</td><td>${r.reason}</td>
        <td style="white-space:nowrap">
          <button class="btn-emerald" style="padding:3px 7px;font-size:11px" onclick="document.getElementById('kzPart').value='${r.partNo}';document.getElementById('kzReason').value='${safeRsn}';document.getElementById('eventDeepModal').style.display='none';document.querySelector('[data-tab=kaizen]').click()">+ 8D</button>
          <button style="background:#059669;color:#fff;border:none;border-radius:5px;padding:3px 6px;font-size:11px;cursor:pointer" onclick="handleReworkRowAction('${r.prodDate}','${r.partNo}',${Number(r.wc || 0)},${Number(r.scrapQty || 0)},'${safeRsn}');document.getElementById('eventDeepModal').style.display='none'" title="Chuyển sang Rework (Không tính Scrap Cost)">🔧 Rework</button>
          <button style="background:#0284c7;color:#fff;border:none;border-radius:5px;padding:3px 6px;font-size:11px;cursor:pointer" onclick="handleDirectRowAction('edit','${r.prodDate}','${r.partNo}',${Number(r.wc || 0)},${Number(r.scrapQty || 0)},'${safeRsn}');document.getElementById('eventDeepModal').style.display='none'" title="Sửa Dự án / Đơn giá">✏️</button>
          <button style="background:#dc2626;color:#fff;border:none;border-radius:5px;padding:3px 6px;font-size:11px;cursor:pointer" onclick="handleDirectRowAction('delete','${r.prodDate}','${r.partNo}',${Number(r.wc || 0)},${Number(r.scrapQty || 0)},'${safeRsn}');document.getElementById('eventDeepModal').style.display='none'" title="Xóa dòng này">🗑️</button>
        </td>
      </tr>
    `;
  }).join("");
}

function toggleDeepModalZoom() {
  const box = document.getElementById("eventDeepBox");
  const btn = document.getElementById("btnToggleDeepZoom");
  const max = box.classList.toggle("is-maximized");
  btn.textContent = max ? "🗗 Thu nhỏ" : "⛶ Phóng to";
  setTimeout(() => {
    if (_deepRecurrenceChart) _deepRecurrenceChart.resize();
    if (_deepSpcTrendChart) _deepSpcTrendChart.resize();
  }, 260);
}

async function exportDeepRowsExcel() {
  if (!state.currentDeepRows.length) return;
  await ensureXlsxLoaded();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.currentDeepRows), "Phan_Tich_Su_Kien");
  XLSX.writeFile(wb, "Phan_Tich_Chi_Tiet_Su_Kien_TC01.xlsx");
}
// ==================== [KẾT THÚC JS 23B/30] ====================
// ==================== [BẮT ĐẦU JS 24A/30 - NHÓM 10B1: CACHE, ĐỒNG HỒ CÁT & MAP DỮ LIỆU] ====================
function saveCache() {
  clearTimeout(window._saveCacheTimer);
  window._saveCacheTimer = setTimeout(async () => {
    await TC01_IDB.set("tc01_full_snapshot", {
      master: state.master,
      revenue: state.revenue,
      scrap: state.scrap,
      reworks: state.reworks,
      laborRates: state.laborRates,
      history: state.history,
      kaizens: state.kaizens,
      auditLogs: state.auditLogs
    });
    try {
      localStorage.setItem("tc01_master", JSON.stringify(state.master));
      localStorage.setItem("tc01_reworks", JSON.stringify(state.reworks));
      localStorage.setItem("tc01_labor_rates", JSON.stringify(state.laborRates));
      localStorage.setItem("tc01_hist", JSON.stringify(state.history.slice(0, 60)));
      localStorage.setItem("tc01_kaizen", JSON.stringify(state.kaizens));
      localStorage.setItem("tc01_audit_logs", JSON.stringify(state.auditLogs.slice(0, 100)));
    } catch (e) {}
  }, 300);
}

function setSyncHourglassState(isRunning, statusLabel = "") {
  const btn = document.getElementById("btnSyncNow");
  const txt = document.getElementById("syncText");
  const statusEl = document.getElementById("syncStatusText") || document.getElementById("lblSyncStatus");

  if (btn) {
    if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = isRunning;
    btn.innerHTML = isRunning
      ? `<span class="tc01-hourglass-spin">⏳</span> ${statusLabel || "Đang đồng bộ..."}`
      : btn.dataset.origHtml;
  }

  if (txt && statusLabel) {
    txt.innerHTML = isRunning
      ? `<span class="tc01-hourglass-spin">⏳</span> ${statusLabel}`
      : statusLabel;
  }

  if (statusEl && isRunning) {
    statusEl.innerHTML = `<span class="tc01-hourglass-spin">⏳</span> ${statusLabel || "Đang đồng bộ..."}`;
  }
}

function detectMissingDateRangeInYear(yr) {
  const now = new Date();
  const curYr = String(now.getFullYear());
  if (yr !== curYr) return null;

  const existingDates = new Set(
    new Array()
      .concat(state.revenue.map(r => String(r.prodDate || "").slice(0, 10)))
      .concat(state.scrap.map(s => String(s.prodDate || "").slice(0, 10)))
      .filter(d => d.startsWith(yr))
  );

  const todayDt = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (String(todayDt.getFullYear()) !== yr) return null;

  const todayIso = `${todayDt.getFullYear()}-${String(todayDt.getMonth() + 1).padStart(2, "0")}-${String(todayDt.getDate()).padStart(2, "0")}`;
  const scanStart = new Date(todayDt);
  scanStart.setDate(scanStart.getDate() - 4);

  const missingIso = new Array();
  const cur = new Date(scanStart);
  while (cur <= todayDt) {
    const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
    if (iso === todayIso || (cur.getDay() !== 0 && !existingDates.has(iso))) {
      missingIso.push(iso);
    }
    cur.setDate(cur.getDate() + 1);
  }

  if (!missingIso.length) return null;

  const toDDMM = (iso) => {
    const p = iso.split("-");
    return `${p[2]}/${p[1]}/${p[0]}`;
  };

  return {
    count: missingIso.length,
    startDDMM: toDDMM(missingIso[0]),
    endDDMM: toDDMM(missingIso[missingIso.length - 1])
  };
}

function applyAllPayloadToState(data) {
  if (data.master && typeof data.master === "object") {
    state.master = {
      target: Array.isArray(data.master.target) ? data.master.target : new Array(),
      scrap: Array.isArray(data.master.scrap) ? data.master.scrap : new Array(),
      price: Array.isArray(data.master.price) ? data.master.price : new Array()
    };
  }
  if (Array.isArray(data.reworks)) state.reworks = data.reworks;
  if (Array.isArray(data.laborRates) && data.laborRates.length) state.laborRates = data.laborRates;

  const typeMap = new Map((state.master.scrap || new Array()).map(s => [cleanPart(s.partNo), normGroup(s.type)]));

  if (Array.isArray(data.revenue)) {
    state.revenue = data.revenue.map((r, idx) => {
      const rawDate = r.d !== undefined ? r.d : r.prodDate;
      const rawPart = r.p !== undefined ? r.p : r.partNo;
      const rawQty  = r.q !== undefined ? r.q : r.qty;
      const rawRev  = r.r !== undefined ? r.r : r.revenue;
      const rawType = r.t !== undefined ? r.t : r.type;

      const dStr   = parseSmartExcelDate(rawDate, "") || String(rawDate || "").slice(0, 10);
      const pNo    = cleanPart(rawPart);
      const qty    = Number(rawQty || 0);
      const uPr    = lookupEffectiveUnitPrice(pNo, 0, dStr, "PRICE_ONLY");
      const rev    = uPr > 0 ? Number((qty * uPr).toFixed(4)) : Number(rawRev || 0);
      const mapped = typeMap.get(pNo);
      const pType  = (mapped && mapped !== "Other") ? mapped : normGroup(rawType);

      return {
        key: r.key || `${dStr}_${pNo}_${qty}_${idx}`,
        prodDate: dStr,
        partNo: pNo,
        wo: r.wo || "",
        woPos: r.woPos || "",
        qty,
        revenue: rev,
        type: pType
      };
    });
  }

  if (Array.isArray(data.scrap)) {
    state.scrap = data.scrap.map((s, idx) => {
      const rawDate = s.d  !== undefined ? s.d  : s.prodDate;
      const rawPart = s.p  !== undefined ? s.p  : s.partNo;
      const rawWc   = s.w  !== undefined ? s.w  : s.wc;
      const rawGood = s.g  !== undefined ? s.g  : s.goodQty;
      const rawScr  = s.s  !== undefined ? s.s  : s.scrapQty;
      const rawCost = s.c  !== undefined ? s.c  : s.scrapCost;
      const rawRsn  = s.rs !== undefined ? s.rs : s.reason;
      const rawMach = s.m  !== undefined ? s.m  : s.machine;
      const rawWk   = s.wk !== undefined ? s.wk : s.worker;
      const rawType = s.t  !== undefined ? s.t  : s.type;

      const dStr   = parseSmartExcelDate(rawDate, "") || String(rawDate || "").slice(0, 10);
      const pNo    = cleanPart(rawPart);
      const mapped = typeMap.get(pNo);
      const pType  = (mapped && mapped !== "Other") ? mapped : normGroup(rawType);

      return {
        key: s.key || `${dStr}_${pNo}_${rawWc}_${idx}`,
        prodDate: dStr,
        partNo: pNo,
        wo: s.wo || "",
        woPos: s.woPos || "",
        wc: Number(rawWc || 0),
        machine: rawMach || "",
        worker: rawWk || "",
        goodQty: Number(rawGood || 0),
        scrapQty: Number(rawScr || 0),
        scrapCost: Number(rawCost || 0),
        reason: rawRsn || "",
        type: pType
      };
    });
  }

  if (Array.isArray(data.history)) state.history = data.history;
  if (Array.isArray(data.kaizens)) state.kaizens = data.kaizens;
}
// ==================== [KẾT THÚC JS 24A/30] ====================
// ==================== [BẮT ĐẦU JS 24B/30 - NHÓM 10B2: TẢI SHEET CHỐNG LỖI MẠNG & ĐỒNG BỘ] ====================
async function fetchJsonWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { method: "GET", redirect: "follow" });
      const rawTxt = await res.text();
      if (rawTxt.trim().startsWith("<")) {
        throw new Error("GAS trả về HTML (kiểm tra quyền Deploy: Anyone)");
      }
      return JSON.parse(rawTxt);
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
}

async function syncSheet(silent = false) {
  if (window._pauseAutoSyncUntil && Date.now() < window._pauseAutoSyncUntil) return;
  if (_isSyncingNow) return;

  const dot = document.getElementById("syncDot");
  const gasUrl = String(state.gasUrl || localStorage.getItem("tc01_gas_url") || DEFAULT_GAS_URL || "").trim();
  if (!gasUrl || !gasUrl.startsWith("http")) {
    setSyncHourglassState(false, "Chưa gắn URL GAS");
    return;
  }

  _isSyncingNow = true;
  const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
  const sep = gasUrl.includes("?") ? "&" : "?";

  if (dot) dot.className = "dot sync";
  setSyncHourglassState(true, "Đang tải dữ liệu...");
  if (!silent) toast("⏳ Đang đồng bộ dữ liệu từ Google Sheet...");

  try {
    const data = await fetchJsonWithRetry(`${gasUrl}${sep}action=getAll&year=${encodeURIComponent(yr)}&t=${Date.now()}`, 3);
    if (data.status !== "success") throw new Error(data.message || "Lỗi server");

    applyAllPayloadToState(data);

    let biPullNote = "";
    if (!silent) {
      const gap = detectMissingDateRangeInYear(yr);
      if (gap) {
        try {
          setSyncHourglassState(true, `Kéo bù ${gap.startDDMM}→${gap.endDDMM}...`);
          const biJson = await fetchJsonWithRetry(`${gasUrl}${sep}action=pullFromBiWarehouse&year=${encodeURIComponent(yr)}&startDate=${encodeURIComponent(gap.startDDMM)}&endDate=${encodeURIComponent(gap.endDDMM)}`, 2);
          if (biJson.status === "success") {
            const addedTot = (biJson.revAdded || 0) + (biJson.scrAdded || 0);
            if (addedTot > 0) {
              setSyncHourglassState(true, "Đang cập nhật...");
              const data2 = await fetchJsonWithRetry(`${gasUrl}${sep}action=getAll&year=${encodeURIComponent(yr)}&t=${Date.now()}`, 2);
              if (data2.status === "success") applyAllPayloadToState(data2);
              biPullNote = ` • Kéo bù Kho BI: +${biJson.revAdded || 0} Rev, +${biJson.scrAdded || 0} Scrap`;
            } else {
              biPullNote = ` • Đã kiểm tra đủ tới ${gap.endDDMM}`;
            }
          }
        } catch (biErr) {
          biPullNote = " • (Kho BI đang bận, giữ nguyên dữ liệu Sheet)";
        }
      }
    }

    _lastSheetFingerprint = computeDataFingerprint(data);
    _perfCache.enrichedKey = "";
    _perfCache.activeKey = "";
    saveCache();
    renderAll();

    if (dot) dot.className = "dot ok";
    setSyncHourglassState(false, `Đã đồng bộ (${new Date().toLocaleTimeString("vi-VN")})`);
    if (!silent) {
      toast(`☁️ Đã tải ${state.revenue.length.toLocaleString()} Revenue & ${state.scrap.length.toLocaleString()} Scrap${biPullNote}!`);
    }
  } catch (err) {
    if (dot) dot.className = "dot err";
    setSyncHourglassState(false, "Lỗi kết nối Sheet");
    if (!silent) toast(`⚠️ Không thể tải Sheet: ${err.message}`);
  } finally {
    _isSyncingNow = false;
  }
}
// ==================== [KẾT THÚC JS 24B/30] ====================
// ==================== [BẮT ĐẦU JS 25/30 - NHÓM 10B: XUẤT BÁO CÁO EXCEL] ====================
async function exportLeanSixSigmaExcel() {
  await ensureXlsxLoaded();
  const { yr, mo, revA, scrA } = getActiveData();
  const m = computeLeanSixSigmaMetrics(revA, scrA);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { "Chỉ số": "Mức Sigma", "Giá trị": `${m.sigma.toFixed(2)} σ` },
    { "Chỉ số": "FTY (%)", "Giá trị": `${m.fty.toFixed(2)}%` },
    { "Chỉ số": "DPMO / IPPM", "Giá trị": m.dpmo },
    { "Chỉ số": "COPQ ($)", "Giá trị": Number(m.totS.toFixed(2)) }
  ]), "1_Tong_Quan_LSS");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(m.paretoArr), "2_Pareto_80_20");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(m.rpnList.map(p => ({ Part: p.partNo, Project: p.project, RPN: p.rpn, Cost: p.cost }))), "3_FMEA_RPN");
  XLSX.writeFile(wb, `Lean_Six_Sigma_TC01_${yr}_${mo}.xlsx`);
  toast("📥 Đã xuất báo cáo Excel Lean Six Sigma!");
}

async function exportIsoManagementReviewExcel() {
  await ensureXlsxLoaded();
  const { yr, revA, scrA } = getActiveData();
  const lss = computeLeanSixSigmaMetrics(revA, scrA);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { "Điều khoản ISO 9001 ĐK 9.3": "Doanh thu ($)", "Kết quả": Number(lss.totR.toFixed(2)) },
    { "Điều khoản ISO 9001 ĐK 9.3": "COPQ ($)", "Kết quả": Number(lss.totS.toFixed(2)) },
    { "Điều khoản ISO 9001 ĐK 9.3": "Sigma Level", "Kết quả": `${lss.sigma.toFixed(2)} σ` },
    { "Điều khoản ISO 9001 ĐK 9.3": "Tổng phiếu 8D", "Kết quả": state.kaizens.length }
  ]), "Management_Review_9_3");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.kaizens), "Ho_So_8D");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.auditLogs), "Audit_Trail_Log");
  XLSX.writeFile(wb, `ISO_9001_Management_Review_TC01_${yr}.xlsx`);
  recordIsoAudit("ISO 9.3 • Management Review", "Xuất hồ sơ Xem xét của Lãnh đạo (.xlsx)", `Năm ${yr}`);
  toast("📑 Đã xuất hồ sơ ISO Management Review!");
}
// ==================== [KẾT THÚC JS 25/30] ====================


// ==================== [BẮT ĐẦU JS 26/30 - NHÓM 11A: LAZY RENDER SIÊU NHANH THEO TAB] ====================
function renderAll() {
  clearTimeout(_perfCache.renderTimer);
  _perfCache.renderTimer = setTimeout(() => {
    _perfCache.activeKey = "";
    if (typeof Chart !== "undefined" && window.innerWidth <= 768) {
      Chart.defaults.devicePixelRatio = 1.5; // Giảm tải GPU điện thoại, cuộn trang mượt gấp 2 lần
    }
    registerChartDataLabelsPlugin();
    syncAllMultiSelectControls();

    const activeTabId = document.querySelector(".tab-pane.active")?.id || "tab-scrap";
    const { yr, mo, revY, scrY, revA, scrA } = getActiveData();
    const tgts = (state.master.target || []).filter(t => String(t.year) === yr && (mo === "ALL" || multiFilterState.months.includes(String(t.month).padStart(2, "0"))));

    // Chỉ vẽ biểu đồ nặng của Tab đang hiển thị (các tab khác tự vẽ ngay khi người dùng bấm sang)
    if (activeTabId === "tab-scrap") {
      const projCosts = renderScrapChartsTop(yr, revY, scrY, scrA);
      renderScrapCardsTop(revA, scrA, tgts, projCosts);
      renderScrapReasonsAndWc(scrA);
      drawSingleParetoChart(
        "chartScrapParetoReason", "scrapParRsn",
        buildParetoSeries(scrA, r => r.reason, r => r.scrapCost),
        "Chi phí Scrap ($)", "#00c4a7",
        item => openEventDeepAnalysis(`Pareto Scrap Lỗi: ${item.fullLabel}`, r => r.reason === item.fullLabel)
      );
      drawSingleParetoChart(
        "chartScrapParetoPart", "scrapParPart",
        buildParetoSeries(scrA, r => r.partNo, r => r.scrapCost),
        "Chi phí Scrap ($)", "#38bdf8",
        item => openEventDeepAnalysis(`Pareto Scrap Mã hàng: ${item.fullLabel}`, r => r.partNo === item.fullLabel)
      );
    } else if (activeTabId === "tab-ippm") {
      const ippmRows = renderIppmSection(revA, scrA, tgts);
      renderAllParetoCharts(scrA, ippmRows);
    } else if (activeTabId === "tab-lss") {
      renderLeanSixSigmaTab();
    } else if (activeTabId === "tab-kaizen" || activeTabId === "tab-iso") {
      renderKaizenAndIso(scrA);
      if (typeof renderReworkHistoryInKaizen === "function") renderReworkHistoryInKaizen();
    } else if (activeTabId === "tab-admin") {
      if (typeof renderAdminSecurityAndOtherStats === "function") renderAdminSecurityAndOtherStats();
    } else if (activeTabId === "tab-upload") {
      refreshMissingTableRows();
      if (typeof renderPriceHistoryTable === "function") renderPriceHistoryTable();
      if (typeof renderSplitUploadHistories === "function") renderSplitUploadHistories();
      const tbHistoryEl = document.getElementById("tbHistory");
      if (tbHistoryEl) {
        tbHistoryEl.innerHTML = state.history.map(h => `
          <tr>
            <td>${String(h.Timestamp).includes("T") ? new Date(h.Timestamp).toLocaleString("vi-VN") : h.Timestamp}</td>
            <td>${h.FileName}</td><td>${h.Type}</td><td>${h.TotalRows}</td>
            <td class="txt-emerald">+${h.Added}</td><td class="txt-amber">${h.Duplicates}</td>
          </tr>
        `).join("");
      }
    }
  }, 15);
}

function parseSmartExcelDate(dVal, tVal) {
  if (dVal === "" || dVal === null || dVal === undefined) return "";
  let d = null;
  if (dVal instanceof Date && !isNaN(dVal)) {
    d = new Date(dVal.getFullYear(), dVal.getMonth(), dVal.getDate());
  } else if (typeof dVal === "number" && dVal > 20000) {
    const u = new Date(Math.round((dVal - 25569) * 86400 * 1000));
    d = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
  } else {
    const s = String(dVal).trim().split(/\s+/)[0];
    const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/) || s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (m) {
      d = m[1].length === 4
        ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
        : (Number(m[2]) > 12 ? new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2])) : new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    }
  }
  if (!d || isNaN(d)) return "";

  let hr = 8;
  if (tVal instanceof Date && !isNaN(tVal)) hr = tVal.getHours();
  else if (typeof tVal === "number") hr = Math.floor((tVal % 1) * 24);
  else {
    const tm = String(tVal || "").match(/(\d{1,2}):(\d{2})/);
    if (tm) hr = Number(tm[1]);
  }
  if (hr < 6) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function focusYearOfRecords(records) {
  if (!records || !records.length) return;
  const yr = String(records[0].prodDate || "").slice(0, 4);
  const selYr = document.getElementById("selYear");
  if (selYr && yr.length === 4) {
    if (!Array.from(selYr.options).some(o => o.value === yr)) {
      const opt = document.createElement("option");
      opt.value = yr;
      opt.textContent = yr;
      selYr.appendChild(opt);
    }
    selYr.value = yr;
    multiFilterState.weeks = getWeeksInSelectedMonths(yr, multiFilterState.months);
  }
}
// ==================== [KẾT THÚC JS 26/30] ====================

// ==================== [BẮT ĐẦU JS 27/30 - NHÓM 12A: SỰ KIỆN TAB, BỘ LỌC & KAIZEN 8D] ====================
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(localStorage.getItem("tc01_theme") || "light");
  startClockAndSyncTimer();

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn, .tab-pane").forEach(el => el.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add("active");

      if (btn.dataset.tab !== "admin" && window._adminTabUnlocked) {
        window._adminTabUnlocked = false;
      }

      renderAll();
    });
  });

  document.getElementById("btnThemeToggle")?.addEventListener("click", () => {
    const next = document.body.classList.contains("light-theme") ? "dark" : "light";
    applyTheme(next);
    toast(next === "light" ? "☀️ Đã chuyển sang Giao diện Sáng Xám Dịu!" : "🌙 Đã chuyển sang Giao diện Tối Neon!");
  });

  const selPrice = document.getElementById("selPriceMode");
  if (selPrice) {
    selPrice.value = state.priceMode;
    selPrice.addEventListener("change", () => {
      state.priceMode = selPrice.value;
      localStorage.setItem("tc01_price_mode", state.priceMode);
      _perfCache.enrichedKey = "";
      renderAll();
      if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
    });
  }

  document.getElementById("selYear")?.addEventListener("change", () => {
    multiFilterState.weeks = getWeeksInSelectedMonths(document.getElementById("selYear").value, multiFilterState.months);
    renderAll();
    syncSheet(false);
  });
  document.getElementById("selExactDate")?.addEventListener("change", () => {
    renderAll();
    if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
  });
  document.getElementById("selKeyword")?.addEventListener("input", () => {
    renderAll();
    if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
  });

  document.getElementById("btnResetFilter")?.addEventListener("click", () => {
    const yr = document.getElementById("selYear")?.value || "2026";
    multiFilterState.months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
    multiFilterState.weeks = getWeeksInSelectedMonths(yr, multiFilterState.months);
    multiFilterState.projects = getAvailableProjectOptions();
    multiFilterState.codes = [...multiFilterState.allCodes];
    document.getElementById("selExactDate").value = "";
    document.getElementById("selKeyword").value = "";
    renderAll();
    if (typeof triggerSmartFilterSync === "function") triggerSmartFilterSync();
    toast("🔄 Đã đặt lại toàn bộ bộ lọc!");
  });

  document.getElementById("btnCopyReport")?.addEventListener("click", () => {
    const { yr, revA, scrA } = getActiveData();
    const totS = scrA.reduce((s, r) => s + Number(r.scrapCost || 0), 0);
    const totR = revA.reduce((s, r) => s + Number(r.revenue || 0), 0);
    const rate = totR > 0 ? ((totS / totR) * 100).toFixed(2) : "0.00";
    navigator.clipboard?.writeText(`📊 BÁO CÁO CHẤT LƯỢNG TC01 (${yr})\n• Doanh thu: $${Math.round(totR).toLocaleString()} | Scrap Cost: $${Math.round(totS).toLocaleString()} (${rate}%)`);
    toast("📋 Đã copy báo cáo nhanh!");
  });

  document.getElementById("btnSyncNow")?.addEventListener("click", () => syncSheet(false));

  document.getElementById("btnSaveKaizen")?.addEventListener("click", () => {
    const partNo = document.getElementById("kzPart").value.trim();
    const reason = document.getElementById("kzReason").value.trim();
    if (!partNo || !reason) return toast("⚠️ Vui lòng nhập Mã hàng và Tên lỗi!");
    state.kaizens.unshift({
      id: String(Date.now()), date: new Date().toISOString().slice(0, 10), partNo,
      project: document.getElementById("kzProj").value, reason,
      rootCause: document.getElementById("kzRoot").value.trim(),
      pic: document.getElementById("kzPic").value.trim() || "QC",
      action: document.getElementById("kzAction").value.trim(),
      dueDate: document.getElementById("kzDueDate").value,
      d3Containment: document.getElementById("kzD3Containment").value.trim(),
      d6Verified: document.getElementById("kzD6Verified").value,
      d7DocUpdated: document.getElementById("kzD7DocUpdated").value,
      status: "Open"
    });
    saveCache();
    recordIsoAudit("IATF 10.2.3 • Tạo phiếu 8D", `Thêm mới hồ sơ 8D mã ${partNo}`, partNo);
    renderAll();
    pushKaizenSync();
    toast("✅ Đã lưu Action Plan 8D!");
  });
// ==================== [KẾT THÚC JS 27/30] ====================


  // ==================== [BẮT ĐẦU JS 28A/30 - NHÓM 12B1: KHÓA ADMIN & TÍNH TOÁN OTHER] ====================
  window._adminTabUnlocked = false;

  window.computeAdminOtherMetrics = function() {
    const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
    const exactD = document.getElementById("selExactDate")?.value || "";
    const monthSet = new Set(multiFilterState.months);
    const weekSet  = new Set(multiFilterState.weeks);
    const enrichedScrap = getEnrichedScrapFast();

    const matchPeriod = (row, wStr) => {
      if (!String(row.prodDate).startsWith(yr)) return false;
      if (exactD) return String(row.prodDate) === exactD;
      if (!monthSet.has(String(row.prodDate).slice(5, 7))) return false;
      const w = wStr || String(getIsoWeekNumber(row.prodDate)).padStart(2, "0");
      return weekSet.has(w);
    };

    let knownRev = 0, otherRev = 0, knownGoodPcs = 0, otherGoodPcs = 0;
    state.revenue.forEach(r => {
      if (!matchPeriod(r)) return;
      const g = normGroup(r.type);
      const rev = Number(r.revenue || 0);
      const qty = Number(r.qty || 0);
      if (g === "Other") { otherRev += rev; otherGoodPcs += qty; }
      else { knownRev += rev; knownGoodPcs += qty; }
    });

    const isEolOnly = state.ippmMode === "EOL_ONLY";
    let knownScrapCost = 0, otherScrapCost = 0, knownNgPcs = 0, otherNgPcs = 0;
    const otherDayMap = {}, otherPartMap = {};

    enrichedScrap.forEach(r => {
      if (!matchPeriod(r, r._wStr)) return;
      const g = normGroup(r.type);
      const cost = Number(r.scrapCost || 0);
      const sQty = Number(r.scrapQty || 0);
      const countForIppm = !isEolOnly || (typeof isEolStationRow === "function" && isEolStationRow(r));

      if (g === "Other") {
        otherScrapCost += cost;
        if (countForIppm) otherNgPcs += sQty;
        if (sQty > 0 || cost > 0) {
          otherDayMap[r.prodDate] = (otherDayMap[r.prodDate] || 0) + cost;
          const pKey = cleanPart(r.partNo) || r.partNo;
          if (!otherPartMap[pKey]) otherPartMap[pKey] = { partNo: pKey, qty: 0, cost: 0, wc: r.wc, reason: r.reason };
          otherPartMap[pKey].qty += sQty;
          otherPartMap[pKey].cost += cost;
        }
      } else {
        knownScrapCost += cost;
        if (countForIppm) knownNgPcs += sQty;
      }
    });

    const grandRevWithOther   = knownRev + otherRev;
    const grandScrapWithOther = knownScrapCost + otherScrapCost;
    const rateWithoutOther    = knownRev > 0 ? (knownScrapCost / knownRev) * 100 : 0;
    const rateWithOther       = grandRevWithOther > 0 ? (grandScrapWithOther / grandRevWithOther) * 100 : 0;

    const outWithoutOther     = knownGoodPcs + knownNgPcs;
    const outWithOther        = outWithoutOther + otherGoodPcs + otherNgPcs;
    const ippmWithoutOther    = outWithoutOther > 0 ? Math.round((knownNgPcs / outWithoutOther) * 1e6) : 0;
    const ippmWithOther       = outWithOther > 0 ? Math.round(((knownNgPcs + otherNgPcs) / outWithOther) * 1e6) : 0;

    const activeDates = Object.keys(otherDayMap).sort();
    const elapsedDays = Math.max(1, activeDates.length);
    const latestDt    = activeDates[activeDates.length - 1] || `${yr}-12-01`;
    const mNum        = Number(latestDt.slice(5, 7)) || 12;
    const daysInMonth = new Date(Number(yr), mNum, 0).getDate();
    const curDay      = Number(latestDt.slice(8, 10)) || elapsedDays;
    const estWorkDays = Math.max(elapsedDays, Math.round(daysInMonth * (26 / 30)));
    const remainDays  = curDay >= daysInMonth - 1 ? 0 : Math.max(0, estWorkDays - elapsedDays);
    const dailyOtherBurn = otherScrapCost / elapsedDays;

    return {
      otherRev, otherScrapCost, otherNgPcs,
      scrapSharePct: grandScrapWithOther > 0 ? (otherScrapCost / grandScrapWithOther) * 100 : 0,
      revSharePct: grandRevWithOther > 0 ? (otherRev / grandRevWithOther) * 100 : 0,
      ngSharePct: (knownNgPcs + otherNgPcs) > 0 ? (otherNgPcs / (knownNgPcs + otherNgPcs)) * 100 : 0,
      rateWithOther, rateImpactDelta: rateWithOther - rateWithoutOther,
      ippmWithoutOther, ippmWithOther, ippmImpactDelta: ippmWithOther - ippmWithoutOther,
      activeDaysCount: activeDates.length, remainDays, dailyOtherBurn,
      eomOtherScrap: otherScrapCost + dailyOtherBurn * remainDays,
      topOtherParts: Object.values(otherPartMap).sort((a, b) => b.cost - a.cost).slice(0, 6)
    };
  };
// ==================== [KẾT THÚC JS 28A/30] ====================
  
// ==================== [BẮT ĐẦU JS 28B1/30 - NHÓM 12B2A: XEM CHI TIẾT & GÁN DỰ ÁN MÃ OTHER] ====================
  window.openAllOtherDetailsModal = function() {
    const yr = document.getElementById("selYear")?.value || String(new Date().getFullYear());
    const enrichedScrap = getEnrichedScrapFast();
    const otherScrapRows = enrichedScrap.filter(r => String(r.prodDate).startsWith(yr) && normGroup(r.type) === "Other");
    const otherRevRows = state.revenue.filter(r => String(r.prodDate).startsWith(yr) && normGroup(r.type) === "Other");

    const partSummary = new Map();
    otherRevRows.forEach(r => {
      const p = cleanPart(r.partNo) || r.partNo;
      if (!partSummary.has(p)) partSummary.set(p, { partNo: p, revQty: 0, revUsd: 0, scrQty: 0, scrUsd: 0, wc: 0, reason: "" });
      const it = partSummary.get(p);
      it.revQty += Number(r.qty || 0);
      it.revUsd += Number(r.revenue || 0);
    });
    otherScrapRows.forEach(r => {
      const p = cleanPart(r.partNo) || r.partNo;
      if (!partSummary.has(p)) partSummary.set(p, { partNo: p, revQty: 0, revUsd: 0, scrQty: 0, scrUsd: 0, wc: r.wc, reason: r.reason });
      const it = partSummary.get(p);
      it.scrQty += Number(r.scrapQty || 0);
      it.scrUsd += Number(r.scrapCost || 0);
      if (!it.wc && r.wc) it.wc = r.wc;
      if (!it.reason && r.reason) it.reason = r.reason;
    });

    const list = Array.from(partSummary.values()).sort((a, b) => b.scrUsd - a.scrUsd || b.revUsd - a.revUsd);
    if (!list.length) return toast("✅ Hiện không có mã hàng nào nằm trong nhóm Other!");

    if (otherScrapRows.length && typeof renderDeepModalChartsAndTable === "function") {
      state.currentDeepRows = otherScrapRows;
      document.getElementById("deepModalTitle").textContent = `🔍 Chi Tiết Toàn Bộ Mã Hàng Chưa Gán Dự Án (Other) — Năm ${yr}`;
      document.getElementById("deepModalSub").textContent = `Tổng cộng ${list.length} mã hàng • ${otherRevRows.length} lô Revenue ($${Math.round(list.reduce((s, x) => s + x.revUsd, 0)).toLocaleString()}) • ${otherScrapRows.length} dòng Scrap ($${Math.round(list.reduce((s, x) => s + x.scrUsd, 0)).toLocaleString()})`;
      document.getElementById("deepSummaryStats").innerHTML = list.slice(0, 8).map((x, idx) =>
        `<b>#${idx + 1} ${x.partNo}</b>: Rev <b>$${Math.round(x.revUsd).toLocaleString()}</b> (${x.revQty.toLocaleString()} pcs) • Scrap <b class="txt-amber">$${x.scrUsd.toFixed(1)}</b> (${x.scrQty.toLocaleString()} pcs) • Lỗi: ${x.reason || "-"}`
      ).join("<br>");
      document.getElementById("deepForecastText").innerHTML = `💡 Bấm nút <b>✏️</b> ở cột cuối của từng dòng bên dưới để gán mã hàng vào đúng Dự án (HOD Auto, HOD Manual, Seatheat, Lumbar, SBR).`;
      document.getElementById("deepActionText").innerHTML = `📌 Sau khi gán Dự án xong, mã hàng sẽ tự động chuyển sang thẻ Dự án tương ứng và rời khỏi nhóm Other.`;

      const dayMap = {};
      otherScrapRows.forEach(r => {
        if (!dayMap[r.prodDate]) dayMap[r.prodDate] = { ng: 0, cost: 0 };
        dayMap[r.prodDate].ng += Number(r.scrapQty || 0);
        dayMap[r.prodDate].cost += Number(r.scrapCost || 0);
      });
      const days = Object.keys(dayMap).sort();
      renderDeepModalChartsAndTable(otherScrapRows, days, dayMap, days.map(() => 0), 0, 0, 0);
      document.getElementById("eventDeepModal").style.display = "flex";
    } else {
      alert(`📋 Danh sách ${list.length} mã hàng Other:\n` + list.slice(0, 20).map((x, i) => `${i + 1}. ${x.partNo} — Rev: $${Math.round(x.revUsd)} | Scrap: $${x.scrUsd.toFixed(1)}`).join("\n"));
    }
  };
// ==================== [KẾT THÚC JS 28B1/30] ====================
// ==================== [BẮT ĐẦU JS 28B2/30 - NHÓM 12B2B: KHÓA ADMIN & BẢNG ĐIỀU KHIỂN] ====================
  window.renderAdminSecurityAndOtherStats = function() {
    const tabAdmin = document.getElementById("tab-admin");
    if (!tabAdmin) return;

    let protectedWrap = document.getElementById("adminProtectedContent");
    if (!protectedWrap) {
      protectedWrap = document.createElement("div");
      protectedWrap.id = "adminProtectedContent";
      while (tabAdmin.firstChild) protectedWrap.appendChild(tabAdmin.firstChild);
      tabAdmin.appendChild(protectedWrap);
    }

    let lockScreen = document.getElementById("adminLockScreen");
    if (!lockScreen) {
      lockScreen = document.createElement("div");
      lockScreen.id = "adminLockScreen";
      lockScreen.className = "card-glass";
      lockScreen.style.cssText = "max-width:460px;margin:28px auto;padding:24px;text-align:center;border:1.5px solid rgba(56,189,248,0.5)";
      lockScreen.innerHTML = `
        <div style="font-size:38px;margin-bottom:8px">🔐</div>
        <div style="font-size:16px;font-weight:900;margin-bottom:4px">KHU VỰC QUẢN TRỊ HỆ THỐNG (ADMIN)</div>
        <div class="pill-sub" style="margin-bottom:14px">Vui lòng nhập mật khẩu quản trị để xem phân tích nội bộ và cấu hình hệ thống.</div>
        <form id="frmUnlockAdmin" style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <input type="password" id="inAdminUnlockPwd" class="input-glass" placeholder="Nhập mật khẩu Admin..." style="min-width:210px;text-align:center;font-weight:700" required />
          <button type="submit" class="btn-cyan" style="padding:7px 18px">🔓 Mở Khóa Admin</button>
        </form>`;
      tabAdmin.insertBefore(lockScreen, protectedWrap);

      document.getElementById("frmUnlockAdmin")?.addEventListener("submit", e => {
        e.preventDefault();
        const inp = document.getElementById("inAdminUnlockPwd");
        if (!inp) return;
        if (inp.value.trim() === getCurrentAdminPass()) {
          window._adminTabUnlocked = true;
          inp.value = "";
          renderAdminSecurityAndOtherStats();
          toast("🔓 Đã mở khóa khu vực Quản Trị Admin!");
        } else {
          toast("❌ Sai mật khẩu quản trị!");
          inp.select();
        }
      });
    }

    lockScreen.style.display = window._adminTabUnlocked ? "none" : "block";
    protectedWrap.style.display = window._adminTabUnlocked ? "block" : "none";
    if (!window._adminTabUnlocked) return;

    let adminStudio = document.getElementById("adminAdvancedStudio");
    if (!adminStudio) {
      adminStudio = document.createElement("div");
      adminStudio.id = "adminAdvancedStudio";
      adminStudio.style.marginBottom = "14px";
      protectedWrap.insertBefore(adminStudio, protectedWrap.firstChild);
    }

    const isHidden = Boolean(state.hideUnassignedOther);
    adminStudio.innerHTML = `
      <div class="grid-2" style="margin-bottom:12px">
        <div class="card-glass" style="border:1.5px solid ${isHidden ? "#10b981" : "#f59e0b"}">
          <div class="card-hd" style="margin-bottom:6px">
            <span>🙈 Điều Khiển Scrap Chưa Gán Dự Án (Other)</span>
            <span class="${isHidden ? "iso-pill-verified" : "iso-pill-pending"}">${isHidden ? "🚫 ĐANG ẨN SCRAP OTHER" : "👁️ ĐANG TÍNH SCRAP OTHER"}</span>
          </div>
          <div class="pill-sub" style="font-size:11.5px;line-height:1.5;margin-bottom:10px">
            • <b>Doanh thu (Revenue) luôn được giữ nguyên 100%</b>.<br>
            • Khi bật ẩn, chỉ <b>Scrap Cost &amp; SL NG</b> của nhóm <code>Other</code> được ẩn khỏi biểu đồ và loại khỏi tổng Scrap.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" id="btnToggleHideOther" class="${isHidden ? "btn-emerald" : "btn-amber"}">
              ${isHidden ? "👁️ Mở Lại Scrap Other" : "🙈 Ẩn Scrap Chưa Có DA"}
            </button>
            <button type="button" onclick="openAllOtherDetailsModal()" class="btn-cyan">🔍 Xem Chi Tiết Mã Other</button>
            <button type="button" id="btnLockAdminNow" class="btn-red" style="padding:6px 12px">🔒 Khóa Admin</button>
          </div>
        </div>
        <div class="card-glass" style="border:1.5px solid rgba(56,189,248,0.45)">
          <div class="card-hd" style="margin-bottom:6px">
            <span>🔑 Đổi Mật Khẩu Quản Trị (Admin Password)</span>
            <span class="pill-sub" style="font-size:11px">Bảo vệ Admin &amp; Thao tác Sửa/Xóa</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;margin-top:8px">
            <input type="password" id="inOldAdminPwd" class="input-glass" placeholder="Mật khẩu cũ..." />
            <input type="password" id="inNewAdminPwd" class="input-glass" placeholder="Mật khẩu mới (≥4 ký tự)..." />
            <button type="button" id="btnChangeAdminPwd" class="btn-cyan">💾 Đổi Pass</button>
          </div>
          <div class="pill-sub" style="font-size:11px;margin-top:7px">💡 Áp dụng chung cho mở khóa Admin, Sửa/Xóa dòng, Rework và Dọn dẹp hệ thống.</div>
        </div>
      </div>
      <div id="adminOtherCardsAndTableSlot"></div>`;

    document.getElementById("btnToggleHideOther")?.addEventListener("click", () => {
      const nextVal = !state.hideUnassignedOther;
      state.hideUnassignedOther = nextVal;
      localStorage.setItem("tc01_hide_other", nextVal ? "1" : "0");
      if (nextVal) multiFilterState.projects = multiFilterState.projects.filter(p => p !== "Other");
      else if (!multiFilterState.projects.includes("Other")) multiFilterState.projects.push("Other");
      _perfCache.activeKey = "";
      if (typeof recordIsoAudit === "function") {
        recordIsoAudit("ISO 7.5 • Cấu hình Admin", nextVal ? "Bật Ẩn Scrap chưa có Dự án (Other)" : "Tắt Ẩn Scrap chưa có Dự án (Other)", "Other");
      }
      renderAll();
      toast(nextVal ? "🙈 Đã ẩn Scrap Other (Doanh thu vẫn giữ nguyên 100%)!" : "👁️ Đã khôi phục Scrap Other!");
    });

    document.getElementById("btnLockAdminNow")?.addEventListener("click", () => {
      window._adminTabUnlocked = false;
      renderAdminSecurityAndOtherStats();
      toast("🔒 Đã khóa khu vực Admin!");
    });

    document.getElementById("btnChangeAdminPwd")?.addEventListener("click", () => {
      const oldPwd = document.getElementById("inOldAdminPwd")?.value.trim() || "";
      const newPwd = document.getElementById("inNewAdminPwd")?.value.trim() || "";
      if (oldPwd !== getCurrentAdminPass()) return toast("❌ Mật khẩu cũ không chính xác!");
      if (newPwd.length < 4) return toast("⚠️ Mật khẩu mới phải có ít nhất 4 ký tự!");
      localStorage.setItem("tc01_admin_pass", newPwd);
      document.getElementById("inOldAdminPwd").value = "";
      document.getElementById("inNewAdminPwd").value = "";
      if (typeof recordIsoAudit === "function") recordIsoAudit("ISO 7.5 • Bảo mật", "Đổi mật khẩu Admin", "Admin");
      toast("✅ Đã đổi mật khẩu quản trị thành công!");
    });

    if (typeof renderAdminOtherCardsAndTable === "function") renderAdminOtherCardsAndTable();
  };
// ==================== [KẾT THÚC JS 28B2/30] ====================
// ==================== [BẮT ĐẦU JS 28B3/30 - NHÓM 12B2C: 3 THẺ DỰ BÁO & BẢNG TOP MÃ OTHER] ====================
  window.renderAdminOtherCardsAndTable = function() {
    const slot = document.getElementById("adminOtherCardsAndTableSlot");
    if (!slot) return;

    const d = computeAdminOtherMetrics();
    const topRowsHtml = d.topOtherParts.map((p, idx) => `
      <tr>
        <td><b>#${idx + 1}</b></td>
        <td><b class="txt-amber">${p.partNo}</b></td>
        <td>WC ${p.wc}</td>
        <td>${p.qty.toLocaleString()}</td>
        <td><b>$${p.cost.toFixed(2)}</b></td>
        <td>${d.otherScrapCost > 0 ? ((p.cost / d.otherScrapCost) * 100).toFixed(1) : 0}%</td>
        <td>${p.reason || "-"}</td>
      </tr>`).join("");

    slot.innerHTML = `
      <div class="grid-3" style="margin-bottom:12px">
        <div class="card-glass kpi-amber">
          <div class="kpi-head"><span class="kpi-lbl" style="font-weight:700">💸 Thiệt Hại Scrap Chưa Có DA</span><span>🔥</span></div>
          <div class="kpi-num txt-amber">$${Math.round(d.otherScrapCost).toLocaleString()}</div>
          <div class="pill-sub" style="font-size:11px;margin-bottom:6px">Chiếm <b>${d.scrapSharePct.toFixed(1)}%</b> tổng Scrap • Rev Other: <b>$${Math.round(d.otherRev).toLocaleString()}</b> (${d.revSharePct.toFixed(1)}%)</div>
          <div class="kpi-foot">
            <div class="kv"><span>Tỷ lệ nếu tính Other</span><b>${d.rateWithOther.toFixed(2)}%</b></div>
            <div class="kv" style="text-align:right"><span>Ảnh hưởng tỷ lệ xưởng</span><b class="${d.rateImpactDelta >= 0 ? "kpi-fail-red" : "txt-emerald"}">${d.rateImpactDelta >= 0 ? `+${d.rateImpactDelta.toFixed(2)}%` : `${d.rateImpactDelta.toFixed(2)}%`}</b></div>
          </div>
        </div>
        <div class="card-glass kpi-purple">
          <div class="kpi-head"><span class="kpi-lbl" style="font-weight:700">⚡ Ảnh Hưởng IPPM Nhóm Other</span><span>📊</span></div>
          <div class="kpi-num txt-purple">${d.ippmImpactDelta >= 0 ? `+${d.ippmImpactDelta.toLocaleString()}` : d.ippmImpactDelta.toLocaleString()} IPPM</div>
          <div class="pill-sub" style="font-size:11px;margin-bottom:6px">SL NG Other: <b>${d.otherNgPcs.toLocaleString()} pcs</b> (chiếm <b>${d.ngSharePct.toFixed(1)}%</b> tổng NG)</div>
          <div class="kpi-foot">
            <div class="kv"><span>IPPM khi ẩn Other</span><b>${d.ippmWithoutOther.toLocaleString()}</b></div>
            <div class="kv" style="text-align:right"><span>IPPM khi tính Other</span><b>${d.ippmWithOther.toLocaleString()}</b></div>
          </div>
        </div>
        <div class="card-glass kpi-cyan">
          <div class="kpi-head"><span class="kpi-lbl" style="font-weight:700">🔮 Dự Báo Scrap Other Cuối Kỳ</span><span>📅</span></div>
          <div class="kpi-num txt-cyan">$${Math.round(d.eomOtherScrap).toLocaleString()}</div>
          <div class="pill-sub" style="font-size:11px;margin-bottom:6px">Tốc độ: <b>$${d.dailyOtherBurn.toFixed(1)}/ngày</b> (${d.activeDaysCount} ngày có lỗi)</div>
          <div class="kpi-foot">
            <div class="kv"><span>Đã phát sinh</span><b>$${Math.round(d.otherScrapCost).toLocaleString()}</b></div>
            <div class="kv" style="text-align:right"><span>Dự kiến thêm (${d.remainDays}d)</span><b>+$${Math.round(d.dailyOtherBurn * d.remainDays).toLocaleString()}</b></div>
          </div>
        </div>
      </div>

      ${d.topOtherParts.length ? `
        <div class="card-glass" style="padding:12px">
          <div class="card-hd" style="margin-bottom:8px">
            <span>📋 Top Mã Hàng Chưa Gán Dự Án (Other) Gây Chi Phí Cao Nhất</span>
            <button type="button" onclick="openAllOtherDetailsModal()" class="btn-cyan" style="padding:3px 10px;font-size:11px">🔍 Xem tất cả &amp; Gán Dự án</button>
          </div>
          <div class="tbl-scroll" style="max-height:240px">
            <table>
              <thead><tr><th>#</th><th>Mã Hàng</th><th>Công Đoạn</th><th>SL NG (pcs)</th><th>Chi Phí ($)</th><th>Tỷ Trọng Other</th><th>Lỗi Chính</th></tr></thead>
              <tbody>${topRowsHtml}</tbody>
            </table>
          </div>
        </div>` : ""}`;
  };

  renderAdminSecurityAndOtherStats();
// ==================== [KẾT THÚC JS 28B3/30] ====================

// ==================== [BẮT ĐẦU JS 28C/30 - NHÓM 12B3: CÔNG TẮC BẬT/TẮT THÁNG & DỌN DẸP DỮ LIỆU] ====================
  window.toggleAdminMonthVisibility = function(mStr) {
    const set = new Set(state.hiddenMonths || []);
    const isCurrentlyHidden = set.has(mStr);
    if (isCurrentlyHidden) set.delete(mStr);
    else set.add(mStr);

    state.hiddenMonths = Array.from(set).sort();
    localStorage.setItem("tc01_hidden_months", JSON.stringify(state.hiddenMonths));
    _perfCache.activeKey = "";
    renderAll();
    toast(isCurrentlyHidden ? `🟢 Đã BẬT hiển thị & tính toán Tháng ${Number(mStr)}!` : `🔴 Đã TẮT (ẩn & loại khỏi tổng) Tháng ${Number(mStr)}!`);
  };

  window.executeSelectiveCleanup = async function(cleanType, param1, param2, labelDesc) {
    if (!verifyAdminEditPass()) return;
    if (!confirm(`⚠️ Xác nhận XÓA VĨNH VIỄN: ${labelDesc} trên cả Web và Google Sheet?`)) return;

    window._pauseAutoSyncUntil = Date.now() + 30000;
    toast(`⏳ Đang xóa ${labelDesc} trên Google Sheet, vui lòng chờ 3-5 giây...`);

    if (cleanType === "part") {
      const targetPart = cleanPart(param1);
      if (!targetPart) return toast("⚠️ Vui lòng nhập Mã hàng (Part Number) cần xóa!");
      state.revenue = state.revenue.filter(r => cleanPart(r.partNo) !== targetPart);
      state.scrap   = state.scrap.filter(r => cleanPart(r.partNo) !== targetPart);
    } else if (cleanType === "other") {
      state.revenue = state.revenue.filter(r => normGroup(r.type) !== "Other");
      state.scrap   = state.scrap.filter(r => normGroup(r.type) !== "Other");
    } else if (cleanType === "range") {
      const fromDt = String(param1 || "").trim();
      const toDt   = String(param2 || param1 || "").trim();
      if (!fromDt || !toDt) return toast("⚠️ Vui lòng chọn đủ Từ ngày và Đến ngày!");
      const d1 = fromDt <= toDt ? fromDt : toDt;
      const d2 = fromDt <= toDt ? toDt : fromDt;
      state.revenue = state.revenue.filter(r => r.prodDate < d1 || r.prodDate > d2);
      state.scrap   = state.scrap.filter(r => r.prodDate < d1 || r.prodDate > d2);
    }

    _perfCache.enrichedKey = "";
    _perfCache.activeKey = "";
    saveCache();
    renderAll();

    if (state.gasUrl && state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL")) {
      try {
        const qs = new URLSearchParams({
          action: "cleanupUnwantedData",
          cleanType,
          param1: param1 || "",
          param2: param2 || ""
        }).toString();
        const sep = state.gasUrl.includes("?") ? "&" : "?";
        const res = await fetch(`${state.gasUrl}${sep}${qs}`, { redirect: "follow" });
        const rawTxt = await res.text();

        if (rawTxt.trim().startsWith("<")) {
          alert("⚠️ Google Apps Script đang trả về trang HTML. Hãy mở Apps Script -> Deploy -> Manage deployments -> Edit -> New version (Anyone)!");
          return;
        }

        const json = JSON.parse(rawTxt);
        if (json.status === "success") {
          toast(`✅ Đã xóa vĩnh viễn trên Sheet: ${json.revDeleted || 0} dòng Revenue & ${json.scrDeleted || 0} dòng Scrap!`);
        } else {
          alert(`⚠️ Google Sheet báo lỗi: ${json.message || "Không xác định"}`);
        }
      } catch (e) {
        alert(`⚠️ Lỗi kết nối Google Sheet khi xóa: ${e.message}`);
      }
    }
  };

  (function injectSelectiveCleanerBox() {
    const protectedWrap = document.getElementById("adminProtectedContent");
    if (!protectedWrap || document.getElementById("adminSelectiveCleanerCard")) return;

    const cleanerCard = document.createElement("div");
    cleanerCard.id = "adminSelectiveCleanerCard";
    cleanerCard.className = "card-glass";
    cleanerCard.style.cssText = "margin-bottom:12px;border:1.5px solid rgba(56,189,248,0.45)";

    const renderSwitches = () => {
      const hiddenSet = new Set(state.hiddenMonths || []);
      const monthSwitchesHtml = Array.from({ length: 12 }, (_, i) => {
        const mStr = String(i + 1).padStart(2, "0");
        const isOn = !hiddenSet.has(mStr);
        return `
          <button type="button" onclick="toggleAdminMonthVisibility('${mStr}'); this.dataset.toggled='1'"
            style="padding:6px 10px;border-radius:12px;font-size:11.5px;display:flex;align-items:center;justify-content:space-between;gap:6px;
            background:${isOn ? "rgba(16,185,129,0.18)" : "rgba(239,68,68,0.18)"};
            border:1px solid ${isOn ? "#10b981" : "#ef4444"};
            color:${isOn ? "#34d399" : "#fca5a5"}">
            <span>T${i + 1}</span>
            <b>${isOn ? "🟢 BẬT" : "🔴 TẮT"}</b>
          </button>
        `;
      }).join("");

      cleanerCard.innerHTML = `
        <div class="card-hd" style="margin-bottom:8px">
          <span>🎛️ Công Tắc Bật / Tắt Dữ Liệu Từng Tháng (Không Làm Mất Dữ Liệu Gốc)</span>
          <span class="pill-sub" style="font-size:11px">Gạt TẮT để ẩn ngay tháng không muốn tính vào biểu đồ</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:6px;margin-bottom:14px" id="adminMonthSwitchGrid">
          ${monthSwitchesHtml}
        </div>

        <div class="card-hd" style="margin-bottom:8px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.1)">
          <span>🧹 Xóa Vĩnh Viễn Dữ Liệu Thừa Trên Google Sheet</span>
          <span class="pill-sub" style="font-size:11px">Chặn Kho BI nạp lại</span>
        </div>
        <div class="grid-3">
          <div class="all-sub-box" style="padding:10px">
            <div style="font-weight:800;font-size:12px;margin-bottom:6px">1️⃣ Xóa Theo Mã Hàng (Part No)</div>
            <div style="display:flex;gap:6px">
              <input type="text" id="inCleanPartNo" class="input-glass" placeholder="Nhập mã hàng..." style="flex:1;min-width:0" />
              <button type="button" id="btnCleanByPart" class="btn-red" style="padding:6px 11px">🗑️ Xóa Mã</button>
            </div>
          </div>
          <div class="all-sub-box" style="padding:10px">
            <div style="font-weight:800;font-size:12px;margin-bottom:6px">2️⃣ Xóa Theo Khoảng Ngày</div>
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
              <input type="date" id="inCleanFromDate" class="input-glass" style="padding:4px 8px;font-size:11px" />
              <input type="date" id="inCleanToDate" class="input-glass" style="padding:4px 8px;font-size:11px" />
              <button type="button" id="btnCleanByRange" class="btn-amber" style="padding:5px 10px">🗑️ Xóa Kỳ</button>
            </div>
          </div>
          <div class="all-sub-box" style="padding:10px">
            <div style="font-weight:800;font-size:12px;margin-bottom:6px">3️⃣ Xóa Nhóm Chưa Gán Dự Án (Other)</div>
            <button type="button" id="btnCleanAllOther" class="btn-red" style="width:100%">🔥 Xóa Sạch Dữ Liệu Other</button>
          </div>
        </div>
      `;

      document.getElementById("adminMonthSwitchGrid")?.addEventListener("click", () => {
        setTimeout(renderSwitches, 40);
      });
      document.getElementById("btnCleanByPart")?.addEventListener("click", () => {
        const p = document.getElementById("inCleanPartNo")?.value.trim() || "";
        executeSelectiveCleanup("part", p, "", `Toàn bộ dữ liệu mã hàng [${p.toUpperCase()}]`);
      });
      document.getElementById("btnCleanByRange")?.addEventListener("click", () => {
        const d1 = document.getElementById("inCleanFromDate")?.value || "";
        const d2 = document.getElementById("inCleanToDate")?.value || d1;
        executeSelectiveCleanup("range", d1, d2, `Dữ liệu từ ${d1} đến ${d2}`);
      });
      document.getElementById("btnCleanAllOther")?.addEventListener("click", () => {
        executeSelectiveCleanup("other", "Other", "", "Toàn bộ dữ liệu chưa gán Dự án (Other)");
      });
    };

    const studio = document.getElementById("adminAdvancedStudio");
    if (studio) studio.insertAdjacentElement("afterend", cleanerCard);
    else protectedWrap.insertBefore(cleanerCard, protectedWrap.firstChild);
    renderSwitches();
  })();
// ==================== [KẾT THÚC JS 28C/30] ====================


// ==================== [BẮT ĐẦU JS 28D/30 - NHÓM 12B4: KẾT NỐI URL, BACKUP & MASTER DATA] ====================
  const inGas = document.getElementById("inGasUrl");
  if (inGas) inGas.value = state.gasUrl;
  document.getElementById("btnSaveUrl")?.addEventListener("click", () => {
    state.gasUrl = document.getElementById("inGasUrl").value.trim();
    localStorage.setItem("tc01_gas_url", state.gasUrl);
    toast("✅ Đã lưu URL Google Apps Script!");
    syncSheet(false);
  });

  document.getElementById("btnExportBackup")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Backup_TC01_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });

  document.getElementById("btnDelByDate")?.addEventListener("click", () => {
    const dt = document.getElementById("inDelDate")?.value;
    if (!dt) return toast("⚠️ Vui lòng chọn ngày cần xóa!");
    executeClear(`date:${dt}`, `Xóa toàn bộ dữ liệu ngày ${dt}`);
  });
  document.getElementById("btnClearRev")?.addEventListener("click", () => executeClear("revenue", "Xóa toàn bộ Revenue"));
  document.getElementById("btnClearScrap")?.addEventListener("click", () => executeClear("scrap", "Xóa toàn bộ Scrap"));
  document.getElementById("btnClearAll")?.addEventListener("click", () => executeClear("all", "Xóa toàn bộ dữ liệu hệ thống"));

  document.getElementById("inMaster")?.addEventListener("change", async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    const stEl = document.getElementById("stMaster");
    stEl.textContent = `⏳ Đang phân tích cấu trúc file ${f.name}...`;

    try {
      await ensureXlsxLoaded();
      const buf = await f.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: "array", cellDates: true });

      const pickCol = (row, keys) => {
        const rowKeys = Object.keys(row || {});
        for (const k of keys) {
          const found = rowKeys.find(rk => rk.toLowerCase().replace(/[\s_.-]+/g, "") === k);
          if (found !== undefined && row[found] !== "" && row[found] !== null) return row[found];
        }
        return "";
      };

      const targetSheet = wb.SheetNames.find(n => n.trim().toLowerCase().includes("target"));
      const target = targetSheet ? XLSX.utils.sheet_to_json(wb.Sheets[targetSheet], { defval: "" }).map(r => {
        const yrRaw   = pickCol(r, ["year", "nam", "năm"]);
        const moRaw   = pickCol(r, ["month", "thang", "tháng"]);
        const prjRaw  = pickCol(r, ["project", "duan", "dựán", "group", "type"]);
        const ippmRaw = pickCol(r, ["ippm", "targetippm"]);
        let rateRaw   = String(pickCol(r, ["scrapratettl", "scraprate", "targetscrap", "rate"]) || 0).replace("%", "").trim();
        let rateNum   = Number(rateRaw) || 0;
        if (rateNum > 0.05) rateNum = rateNum / 100;

        return {
          year: Number(yrRaw) || 0,
          month: Number(moRaw) || 0,
          ippm: Number(ippmRaw) || 0,
          scrapRate: Number(rateNum.toFixed(6)),
          project: String(prjRaw || "").trim()
        };
      }).filter(x => x.year > 0 && x.month > 0 && x.project) : [];

      const scrapSheet = wb.SheetNames.find(n => n.trim().toLowerCase() === "scrap") || wb.SheetNames.find(n => n.trim().toLowerCase().includes("scrap"));
      const scrap = scrapSheet ? XLSX.utils.sheet_to_json(wb.Sheets[scrapSheet], { defval: "" }).map(r => {
        const projCode = String(pickCol(r, ["project", "customer", "program"]) || "").trim();
        const pNo      = cleanPart(pickCol(r, ["partno", "partnumber", "material"]));
        const typeVal  = String(pickCol(r, ["type", "group"]) || "").trim();
        const wcVal    = Number(String(pickCol(r, ["workcycle", "wc", "station"]) || 0).replace(/\D/g, "")) || 0;
        const priceVal = Number(String(pickCol(r, ["newscrapprice", "scrapprice", "unitprice", "price"]) || 0).replace(/,/g, "")) || 0;
        const rawEff   = pickCol(r, ["effectivedate", "fromdate", "date"]);

        return {
          projectCode: projCode,
          partNo: pNo,
          type: typeVal,
          wc: wcVal,
          scrapPrice: priceVal,
          effectiveDate: parseSmartExcelDate(rawEff, "") || "1900-01-01"
        };
      }).filter(x => x.partNo) : [];

      const priceSheet = wb.SheetNames.find(n => n.trim().toLowerCase() === "price") || wb.SheetNames.find(n => n.trim().toLowerCase().includes("price"));
      const price = priceSheet ? XLSX.utils.sheet_to_json(wb.Sheets[priceSheet], { defval: "" }).map(r => {
        const pNo      = cleanPart(pickCol(r, ["partno", "partnumber", "material"]));
        const priceVal = Number(String(pickCol(r, ["newprice", "unitprice", "price", "sellingprice"]) || 0).replace(/,/g, "")) || 0;
        const rawEff   = pickCol(r, ["effectivedate", "fromdate", "date"]);

        return {
          partNo: pNo,
          price: priceVal,
          effectiveDate: parseSmartExcelDate(rawEff, "") || "1900-01-01"
        };
      }).filter(x => x.partNo) : [];

      state.staged.master = {
        fileName: f.name,
        data: { target, scrap, price },
        total: target.length + scrap.length + price.length
      };
      stEl.textContent = `✅ ${f.name}: ${target.length} Target, ${scrap.length} Scrap, ${price.length} Price (Khớp chuẩn Excel)`;
      document.getElementById("btnPushMaster").disabled = (target.length + scrap.length + price.length) === 0;
    } catch (err) {
      stEl.textContent = `❌ Lỗi đọc Master: ${err.message}`;
    }
  });

  document.getElementById("btnPushMaster")?.addEventListener("click", async () => {
    const st = state.staged.master;
    if (!st) return;
    const btn = document.getElementById("btnPushMaster");
    if (btn) btn.disabled = true;

    state.master = st.data;
    recalculateAllRevenueByEffectiveDate();
    _perfCache.enrichedKey = "";
    _perfCache.activeKey = "";
    saveCache();
    renderAll();

    if (state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL") && state.gasUrl !== "https://google.com") {
      await fetch(state.gasUrl, {
        method: "POST",
        mode: "no-cors",
        body: JSON.stringify({ action: "syncMaster", fileName: st.fileName, master: st.data, totalRows: st.total })
      });
    }
    toast(`☁️ Đã cập nhật ${st.total} dòng Master Data lên Google Sheet!`);
  });
// ==================== [KẾT THÚC JS 28D/30] ====================


// ==================== [BẮT ĐẦU JS 29/30 - NHÓM 12C: UPLOAD FILE REVENUE (CHỐNG TRÙNG 2 LỚP)] ====================
  document.getElementById("inRev")?.addEventListener("change", async e => {
    const f = e.target.files[0];
    if (!f) return;
    const stEl = document.getElementById("stRev");
    stEl.textContent = `⏳ Đang đọc file ${f.name}...`;
    try {
      await ensureXlsxLoaded();
      const buf = await f.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: "array", cellDates: true });
      const ws = wb.Sheets["HCM TC01 Production Reporting"] || wb.Sheets[wb.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

      let headerRow = 1;
      for (let i = 0; i < Math.min(10, matrix.length); i++) {
        const line = (matrix[i] || []).join(" ").toLowerCase();
        if (line.includes("part number") || line.includes("wo-#")) {
          headerRow = i;
          break;
        }
      }

      const typeMap = new Map((state.master.scrap || []).map(s => [cleanPart(s.partNo), normGroup(s.type)]));
      const records = new Array();
      const seenInFile = new Set();
      let dupInFile = 0;

      for (let r = headerRow + 1; r < matrix.length; r++) {
        const row = matrix[r];
        if (!row || !row.length) continue;

        const pNo = cleanPart(row[0]);
        const dStr = parseSmartExcelDate(row[4], row[5]);
        const qty = Number(String(row[6] ?? 0).replace(/,/g, "")) || 0;
        if (!pNo || !dStr || qty <= 0) continue;

        const wo = String(row[2] || "").trim();
        const woPos = String(row[3] || "").trim();
        const timeRaw = String(row[5] || "").trim();
        const recKey = wo ? `${wo}_${woPos}_${dStr}_${pNo}_${qty}` : `${dStr}_${timeRaw}_${pNo}_${qty}`;

        if (seenInFile.has(recKey)) { dupInFile++; continue; }
        seenInFile.add(recKey);

        const unitPrice = lookupEffectiveUnitPrice(pNo, 0, dStr, "PRICE_ONLY");
        records.push({
          key: recKey, prodDate: dStr, partNo: pNo, wo, woPos, qty,
          revenue: qty * unitPrice, project: "", type: typeMap.get(pNo) || "Other"
        });
      }

      state.staged.revenue = { fileName: f.name, records, dupInFile };
      stEl.textContent = records.length
        ? `✅ ${f.name}: ${records.length.toLocaleString()} dòng hợp lệ${dupInFile ? ` (Đã lọc ${dupInFile} dòng trùng)` : ""}`
        : `⚠️ ${f.name}: 0 dòng hợp lệ`;
      document.getElementById("btnPushRev").disabled = records.length === 0;
    } catch (err) {
      stEl.textContent = `❌ Lỗi đọc file: ${err.message}`;
    }
  });

  document.getElementById("btnPushRev")?.addEventListener("click", async () => {
    const st = state.staged.revenue;
    if (!st || !st.records.length) return;

    const existingKeys = new Set(
      state.revenue.map(r => r.key || `${r.wo || ""}_${r.woPos || ""}_${r.prodDate}_${cleanPart(r.partNo)}_${Number(r.qty || 0)}`)
    );
    const uniqueNewRecords = new Array();
    let dupCount = st.dupInFile || 0;

    for (const rec of st.records) {
      if (existingKeys.has(rec.key)) dupCount++;
      else { existingKeys.add(rec.key); uniqueNewRecords.push(rec); }
    }

    if (uniqueNewRecords.length > 0) {
      state.revenue.push(...uniqueNewRecords);
      focusYearOfRecords(uniqueNewRecords);
      _perfCache.activeKey = "";
      saveCache();
      renderAll();
    }

    state.history.unshift({
      Timestamp: new Date().toISOString(), FileName: st.fileName, Type: "File Revenue",
      TotalRows: st.records.length + (st.dupInFile || 0), Added: uniqueNewRecords.length, Duplicates: dupCount
    });
    saveCache();
    renderSplitUploadHistories();

    if (uniqueNewRecords.length > 0 && state.gasUrl.startsWith("http") && !state.gasUrl.includes("DAN_MA_URL") && state.gasUrl !== "https://google.com") {
      await fetch(state.gasUrl, {
        method: "POST", mode: "no-cors",
        body: JSON.stringify({ action: "syncRevenue", fileName: st.fileName, records: uniqueNewRecords })
      });
    }

    document.getElementById("btnPushRev").disabled = true;
    toast(
      uniqueNewRecords.length > 0
        ? `☁️ Đã nạp +${uniqueNewRecords.length.toLocaleString()} dòng Revenue mới (Bỏ qua ${dupCount.toLocaleString()} trùng)!`
        : `🛡️ Toàn bộ ${dupCount.toLocaleString()} dòng đều đã tồn tại!`
    );
  });
// ==================== [KẾT THÚC JS 29/30] ====================
  TC01_IDB.get("tc01_full_snapshot").then(snap => {
    if (snap) {
      if (snap.master) state.master = snap.master;
      if (Array.isArray(snap.revenue) && snap.revenue.length) state.revenue = snap.revenue;
      if (Array.isArray(snap.scrap) && snap.scrap.length) state.scrap = snap.scrap;
      if (Array.isArray(snap.reworks)) state.reworks = snap.reworks;
      if (Array.isArray(snap.laborRates) && snap.laborRates.length) state.laborRates = snap.laborRates;
      if (Array.isArray(snap.history)) state.history = snap.history;
      if (Array.isArray(snap.kaizens)) state.kaizens = snap.kaizens;
      if (Array.isArray(snap.auditLogs)) state.auditLogs = snap.auditLogs;
    }
    renderAll();
    syncSheet(true);
  });
});
// ==================== [KẾT THÚC JS 30/30] ====================

// ==================== [JS MỞ RỘNG: KẾT NỐI KHO BI THỐNG NHẤT & CHỐNG LỖI MẠNG] ====================
(function () {
  const BI_WAREHOUSE_URL = "https://script.google.com/macros/s/AKfycbztxcfqqeCjU9IERoagQng8_5F-RtJQ45ieciia5Wde4sF0gmfcPCUUDO5lIFhc0mMHBw/exec";

  function isoToDDMMYYYY(isoStr) {
    if (!isoStr || !isoStr.includes("-")) return "";
    const parts = isoStr.split("-");
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function enumerateDatesDDMMYYYY(startIso, endIso) {
    if (!startIso) return [];
    const s = new Date(startIso + "T00:00:00");
    const e = new Date((endIso || startIso) + "T00:00:00");
    const fromDt = s <= e ? s : e;
    const toDt = s <= e ? e : s;
    const list = [];
    const cur = new Date(fromDt);
    while (cur <= toDt) {
      const dd = String(cur.getDate()).padStart(2, "0");
      const mm = String(cur.getMonth() + 1).padStart(2, "0");
      list.push(`${dd}/${mm}/${cur.getFullYear()}`);
      cur.setDate(cur.getDate() + 1);
    }
    return list;
  }

  async function fetchGasSafe(url, retries = 3) {
    for (let i = 1; i <= retries; i++) {
      try {
        const res = await fetch(url, { redirect: "follow" });
        const txt = await res.text();
        return JSON.parse(txt);
      } catch (err) {
        if (i === retries) throw err;
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }

  async function pullFromBiWarehouseUI(yearStr, startIso, endIso) {
    const infoEl = document.getElementById("biAutoSyncInfo");
    const btn = document.getElementById("btnPullBiNow");
    if (btn) btn.disabled = true;

    const startDDMM = isoToDDMMYYYY(startIso);
    const endDDMM = isoToDDMMYYYY(endIso || startIso);
    const expectedDays = enumerateDatesDDMMYYYY(startIso, endIso || startIso);

    try {
      if (infoEl) {
        infoEl.textContent = startDDMM
          ? `⏳ Đang kiểm tra khoảng ${startDDMM} → ${endDDMM} (${expectedDays.length} ngày) trong Kho BI...`
          : `⏳ Đang kéo dữ liệu năm ${yearStr} từ Kho BI...`;
      }

      let isTimedOut = false;

      if (expectedDays.length > 0) {
        const [chkDaily, chkTc01] = await Promise.all([
          fetchGasSafe(`${BI_WAREHOUSE_URL}?action=getData&sheet=DailyReport&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`),
          fetchGasSafe(`${BI_WAREHOUSE_URL}?action=getData&sheet=TC_01&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`)
        ]);

        const availDaily = new Set(chkDaily.availableDates || []);
        const availTc01 = new Set(chkTc01.availableDates || []);
        const missingDaily = expectedDays.filter(d => !availDaily.has(d));
        const missingTc01 = expectedDays.filter(d => !availTc01.has(d));

        if (missingDaily.length > 0 || missingTc01.length > 0) {
          if (infoEl) {
            infoEl.textContent = `📡 Đã gửi lệnh tải bù (${startDDMM} → ${endDDMM}) vào Request_Queue. Đang chờ Python tải...`;
          }
          if (typeof toast === "function") toast(`📡 Đã gửi yêu cầu tải bù ${startDDMM} → ${endDDMM}!`);

          await Promise.all([
            fetchGasSafe(`${BI_WAREHOUSE_URL}?action=requestSync&sheet=DailyReport&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`),
            fetchGasSafe(`${BI_WAREHOUSE_URL}?action=requestSync&sheet=TC_01&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`)
          ]);

          let done = false;
          for (let step = 0; step < 48; step++) {
            await new Promise(r => setTimeout(r, 10000));
            const [stD, stT] = await Promise.all([
              fetchGasSafe(`${BI_WAREHOUSE_URL}?action=checkRequest&sheet=DailyReport&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`),
              fetchGasSafe(`${BI_WAREHOUSE_URL}?action=checkRequest&sheet=TC_01&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`)
            ]);
            if (stD.status === "completed" && stT.status === "completed") {
              done = true;
              break;
            }
            if (infoEl) {
              infoEl.textContent = `⏳ Python đang tải bù (${(step + 1) * 10}s): DailyReport (${stD.completedDays || 0}/${stD.totalReqDays || expectedDays.length}), TC_01 (${stT.completedDays || 0}/${stT.totalReqDays || expectedDays.length})...`;
            }
          }
          if (!done) isTimedOut = true;
        }
      }

      const dashboardGasUrl = (typeof state !== "undefined" && state.gasUrl) ? state.gasUrl : DEFAULT_GAS_URL;
      const pullUrl = `${dashboardGasUrl}?action=pullFromBiWarehouse&year=${encodeURIComponent(yearStr)}&startDate=${encodeURIComponent(startDDMM)}&endDate=${encodeURIComponent(endDDMM)}`;
      const res = await fetchGasSafe(pullUrl);

      if (res.status === "success") {
        if (isTimedOut && (res.revAdded || 0) === 0 && (res.scrAdded || 0) === 0) {
          if (infoEl) infoEl.textContent = `⚠️ Python đang chạy hoặc chưa tới lượt. Vui lòng bấm Kéo lại sau 1 phút.`;
        } else {
          if (infoEl) infoEl.textContent = `✅ Hoàn tất nạp từ Kho BI (${startDDMM || yearStr} → ${endDDMM || yearStr}): +${res.revAdded || 0} dòng TC_01, +${res.scrAdded || 0} dòng DailyReport.`;
          if (typeof syncSheet === "function") await syncSheet(false);
        }
      } else {
        if (infoEl) infoEl.textContent = `⚠️ Lỗi xử lý: ${res.message || "Không xác định"}`;
      }
    } catch (err) {
      if (infoEl) infoEl.textContent = `❌ Lỗi kết nối: ${err.message}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function setupBanner() {
    const inRevEl = document.getElementById("inRev");
    const uploadCard = inRevEl && inRevEl.closest(".card-glass") ? inRevEl.closest(".card-glass").parentElement : null;
    if (!uploadCard) return;

    const oldBanner = document.getElementById("biAutoSyncBanner");
    if (oldBanner) oldBanner.remove();

    const todayIso = new Date().toISOString().split("T")[0];
    const banner = document.createElement("div");
    banner.id = "biAutoSyncBanner";
    banner.className = "card-glass";
    banner.style.cssText = "margin-bottom:12px;border:1.5px solid rgba(56,189,248,0.5);background:linear-gradient(135deg,rgba(14,165,233,0.12),rgba(16,185,129,0.08))";
    banner.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
        <div>
          <div style="font-size:13.5px;font-weight:800">⚡ Đồng Bộ Từ Kho Dữ Liệu BI (TC_01 &amp; DailyReport)</div>
          <div class="pill-sub" id="biAutoSyncInfo">Chọn khoảng Từ ngày → Đến ngày rồi bấm Kéo Dữ Liệu Kho BI Ngay.</div>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px">
          <span class="pill-sub" style="font-weight:700">Từ:</span>
          <input type="date" id="inBiStartDate" value="${todayIso}" class="input-glass" title="Từ ngày" />
          <span class="pill-sub" style="font-weight:700">Đến:</span>
          <input type="date" id="inBiEndDate" value="${todayIso}" class="input-glass" title="Đến ngày" />
          <button type="button" id="btnPullBiNow" class="btn-cyan">🔄 Kéo Dữ Liệu Kho BI Ngay</button>
        </div>
      </div>
    `;
    uploadCard.parentElement.insertBefore(banner, uploadCard);

    const btnPull = document.getElementById("btnPullBiNow");
    if (btnPull) {
      btnPull.addEventListener("click", function () {
        const sIso = document.getElementById("inBiStartDate")?.value || "";
        const eIso = document.getElementById("inBiEndDate")?.value || sIso;
        const yr = (sIso ? sIso.slice(0, 4) : document.getElementById("selYear")?.value) || String(new Date().getFullYear());
        pullFromBiWarehouseUI(yr, sIso, eIso);
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupBanner);
  } else {
    setupBanner();
  }
})();

// ==================== [BẮT ĐẦU JS MỞ RỘNG: LỊCH SỬ THAY ĐỔI ĐƠN GIÁ & TÁCH 2 BẢNG LỊCH SỬ UPLOAD] ====================
function buildPriceHistoryRows() {
  const rows = new Array();
  const priceGroups = new Map();
  (state.master.price || []).forEach(p => {
    const part = cleanPart(p.partNo);
    if (!part) return;
    if (!priceGroups.has(part)) priceGroups.set(part, new Array());
    priceGroups.get(part).push({
      source: "PRICE", sourceLabel: "💲 Sheet Price", partNo: part, wc: 0, wcInfo: "Tất cả WC",
      effectiveDate: String(p.effectiveDate || "1900-01-01").slice(0, 10), price: Number(p.price || 0)
    });
  });

  const scrapGroups = new Map();
  (state.master.scrap || []).forEach(s => {
    const part = cleanPart(s.partNo);
    const wc = Number(s.wc || 0);
    if (!part) return;
    const key = `${part}_WC${wc}`;
    if (!scrapGroups.has(key)) scrapGroups.set(key, new Array());
    scrapGroups.get(key).push({
      source: "SCRAP", sourceLabel: "🔥 Sheet Scrap", partNo: part, wc, wcInfo: `WC ${wc} (${normGroup(s.type)})`,
      effectiveDate: String(s.effectiveDate || "1900-01-01").slice(0, 10), price: Number(s.scrapPrice || 0)
    });
  });

  const processGroup = groupList => {
    groupList.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
    groupList.forEach((item, idx) => {
      const prev = idx > 0 ? groupList[idx - 1] : null;
      const oldPrice = prev ? prev.price : null;
      const newPrice = item.price;
      let pctVal = 0;
      let rateHtml = '<span class="pill-sub">— (Giá khởi tạo)</span>';
      if (prev && prev.price > 0) {
        const delta = newPrice - prev.price;
        pctVal = Number(((delta / prev.price) * 100).toFixed(2));
        rateHtml = delta > 0
          ? `<span style="color:#ef4444;font-weight:800">▲ +${pctVal}% (+$${delta.toFixed(3)})</span>`
          : (delta < 0 ? `<span style="color:#10b981;font-weight:800">▼ ${pctVal}% (-$${Math.abs(delta).toFixed(3)})</span>` : '<span class="pill-sub">0.00%</span>');
      }
      rows.push({ ...item, isChangedMilestone: Boolean(prev), oldPrice, newPrice, pctVal, rateHtml, isCurrent: idx === groupList.length - 1 });
    });
  };
  priceGroups.forEach(processGroup);
  scrapGroups.forEach(processGroup);
  return rows.sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || a.partNo.localeCompare(b.partNo));
}

function renderPriceHistoryTable() {
  const tbody = document.getElementById("tbPriceHistoryBody");
  if (!tbody) return;
  const srcF = document.getElementById("fltPriceHistSrc")?.value || "ALL";
  const chgF = document.getElementById("fltPriceHistChange")?.value || "ALL";
  const kwF  = String(document.getElementById("fltPriceHistKw")?.value || "").trim().toLowerCase();

  const list = buildPriceHistoryRows().filter(r => {
    if (srcF !== "ALL" && r.source !== srcF) return false;
    if (chgF === "CHANGED_ONLY" && !r.isChangedMilestone) return false;
    if (kwF && !`${r.partNo} ${r.wcInfo} ${r.effectiveDate}`.toLowerCase().includes(kwF)) return false;
    return true;
  });

  tbody.innerHTML = list.length ? list.slice(0, 300).map((r, i) => `
    <tr>
      <td>${i + 1}</td><td>${r.sourceLabel}</td><td><b>${r.partNo}</b></td><td>${r.wcInfo}</td>
      <td><b>${r.effectiveDate === "1900-01-01" ? "Mặc định (Đầu kỳ)" : r.effectiveDate}</b></td>
      <td style="color:#94a3b8">${r.oldPrice !== null ? `$${r.oldPrice.toFixed(3)}` : "—"}</td>
      <td class="txt-cyan"><b>$${r.newPrice.toFixed(3)}</b></td><td>${r.rateHtml}</td>
      <td>${r.isCurrent ? '<span class="iso-pill-verified">✅ Đang áp dụng</span>' : '<span class="pill-sub">🕒 Giá cũ</span>'}</td>
      <td><button class="btn-red" style="padding:2px 7px;font-size:10.5px" onclick="deletePriceMilestone('${r.source}', '${r.partNo}', ${r.wc}, '${r.effectiveDate}')">✖</button></td>
    </tr>
  `).join("") : `<tr><td colspan="10" style="text-align:center;color:#94a3b8;padding:14px">Chưa có dữ liệu lịch sử thay đổi đơn giá.</td></tr>`;
}

async function deletePriceMilestone(source, partNo, wc, effDate) {
  if (!verifyAdminEditPass()) return;
  if (!confirm(`Xóa mốc giá ngày [${effDate}] của mã [${partNo}]?`)) return;
  if (source === "PRICE") {
    state.master.price = (state.master.price || []).filter(p => !(cleanPart(p.partNo) === partNo && String(p.effectiveDate || "1900-01-01").slice(0, 10) === effDate));
  } else {
    state.master.scrap = (state.master.scrap || []).filter(s => !(cleanPart(s.partNo) === partNo && Number(s.wc || 0) === Number(wc) && String(s.effectiveDate || "1900-01-01").slice(0, 10) === effDate));
  }
  recalculateAllRevenueByEffectiveDate();
  _perfCache.enrichedKey = "";
  _perfCache.activeKey = "";
  saveCache();
  renderAll();
  toast(`🗑️ Đã xóa mốc giá ngày ${effDate} của mã ${partNo}!`);
}

function formatUploadDateTime(rawTs) {
  const s = String(rawTs || "").trim();
  if (!s) return "-";
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)) {
    const [dPart, tPart] = s.split(/\s+/);
    const [y, m, d] = dPart.split("-");
    return `<b>${tPart}</b> • ${d}/${m}/${y}`;
  }
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) {
    return `<b>${dt.toTimeString().slice(0, 8)}</b> • ${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}/${dt.getFullYear()}`;
  }
  return s;
}

function renderSplitUploadHistories() {
  const tbRev = document.getElementById("tbHistoryRev");
  const tbScr = document.getElementById("tbHistoryScrap");
  if (!tbRev || !tbScr) return;

  const list = Array.isArray(state.history) ? state.history : new Array();
  const revLogs = list.filter(h => /revenue/i.test(String(h.Type || "")) || /productionreporting/i.test(String(h.FileName || "")));
  const scrLogs = list.filter(h => /scrap|ippm/i.test(String(h.Type || "")) || /dailyreport/i.test(String(h.FileName || "")));

  if (document.getElementById("cntHistRev")) document.getElementById("cntHistRev").textContent = `${revLogs.length} lần nạp`;
  if (document.getElementById("cntHistScrap")) document.getElementById("cntHistScrap").textContent = `${scrLogs.length} lần nạp`;

  const renderRows = rows => rows.length ? rows.map(h => `
    <tr>
      <td>${formatUploadDateTime(h.Timestamp)}</td><td>${h.FileName}</td>
      <td>${Number(h.TotalRows || 0).toLocaleString()}</td>
      <td class="txt-emerald"><b>+${Number(h.Added || 0).toLocaleString()}</b></td>
      <td class="txt-amber">${Number(h.Duplicates || 0).toLocaleString()}</td>
    </tr>
  `).join("") : `<tr><td colspan="5" style="text-align:center;color:#94a3b8;padding:12px">Chưa có lịch sử nạp file.</td></tr>`;

  tbRev.innerHTML = renderRows(revLogs);
  tbScr.innerHTML = renderRows(scrLogs);
}
// ==================== [KẾT THÚC JS MỞ RỘNG] ====================
