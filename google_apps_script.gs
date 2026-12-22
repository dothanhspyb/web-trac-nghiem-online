/**
 * @OnlyCurrentDoc
 *
 * ============================================================================
 * BACKEND GOOGLE APPS SCRIPT - WEB TRẮC NGHIỆM ONLINE
 * ============================================================================
 * Dán toàn bộ mã này vào: Tiện ích mở rộng (Extensions) > Apps Script
 * trong file Google Sheets của bạn, sau đó chọn Triển khai (Deploy) > Ứng dụng web.
 *
 * Cấu trúc Sheet tự động nhận diện:
 * 1. CAUHOI  : STT | CauHoi | A | B | C | D | DapAnDung | GiaiThich
 * 2. KETQUA  : ThoiGianNop | HoTen | Lop | SoCauDung | TongCau | Diem | ThoiGianLamBai | ChiTietBaiLam
 * 3. CAUHINH (tùy chọn): Khoa | GiaTri
 */

const SHEET_CAUHOI = "CAUHOI";
const SHEET_KETQUA = "KETQUA";
const SHEET_CAUHINH = "CAUHINH";
const TIMEZONE = "Asia/Ho_Chi_Minh";

const KETQUA_HEADERS = [
  "ThoiGianNop",
  "HoTen",
  "Lop",
  "SoCauDung",
  "TongCau",
  "Diem",
  "ThoiGianLamBai",
  "ChiTietBaiLam"
];

/**
 * Xử lý yêu cầu GET: Trả về danh sách câu hỏi từ sheet CAUHOI
 * và cấu hình bài thi từ sheet CAUHINH (nếu có).
 */
function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const questions = readQuestions(ss);
    const config = readConfig(ss);

    return buildJsonResponse({
      status: "success",
      total: questions.length,
      config: config,
      questions: questions
    });
  } catch (err) {
    return buildJsonResponse({
      status: "error",
      message: "Lỗi đọc dữ liệu câu hỏi: " + err.message
    });
  }
}

/**
 * Xử lý yêu cầu POST: Ghi nhận kết quả nộp bài của học sinh vào sheet KETQUA.
 * Client gửi dữ liệu dạng text/plain chứa JSON để tránh lỗi CORS preflight.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    // Khóa đồng bộ tối đa 15 giây để nhiều học sinh nộp cùng lúc không ghi đè nhau
    lock.waitLock(15000);

    if (!e || !e.postData || !e.postData.contents) {
      return buildJsonResponse({
        status: "error",
        message: "Không nhận được dữ liệu nộp bài."
      });
    }

    const payload = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_KETQUA);

    // Tự động tạo sheet KETQUA cùng dòng tiêu đề chuẩn nếu chưa có
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_KETQUA);
      sheet.appendRow(KETQUA_HEADERS);
      sheet.getRange(1, 1, 1, KETQUA_HEADERS.length).setFontWeight("bold");
      sheet.setFrozenRows(1);
    } else if (sheet.getLastRow() === 0) {
      sheet.appendRow(KETQUA_HEADERS);
      sheet.getRange(1, 1, 1, KETQUA_HEADERS.length).setFontWeight("bold");
      sheet.setFrozenRows(1);
    }

    const nowFormatted = Utilities.formatDate(new Date(), TIMEZONE, "dd/MM/yyyy HH:mm:ss");

    const rowData = [
      nowFormatted,
      sanitizeCellText(payload.hoTen || ""),
      sanitizeCellText(payload.lop || ""),
      Number(payload.soCauDung || 0),
      Number(payload.tongCau || 0),
      Number(payload.diem || 0),
      sanitizeCellText(payload.thoiGianLamBai || ""),
      sanitizeCellText(payload.chiTietBaiLam || "")
    ];

    sheet.appendRow(rowData);

    return buildJsonResponse({
      status: "success",
      message: "Đã lưu kết quả thành công.",
      timestamp: nowFormatted
    });
  } catch (err) {
    return buildJsonResponse({
      status: "error",
      message: "Lỗi lưu kết quả: " + err.message
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Đọc danh sách câu hỏi từ sheet CAUHOI
 */
function readQuestions(ss) {
  const sheet = ss.getSheetByName(SHEET_CAUHOI);
  if (!sheet) {
    throw new Error("Không tìm thấy sheet '" + SHEET_CAUHOI + "'.");
  }

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    return [];
  }

  // Tự động xác định vị trí cột dựa theo dòng tiêu đề (linh hoạt nếu thứ tự cột thay đổi)
  const headers = values[0].map(function (h) {
    return normalizeHeader(h);
  });

  const colIndex = {
    stt: findColumn(headers, ["stt", "so"], 0),
    cauHoi: findColumn(headers, ["cauhoi", "noidung", "question"], 1),
    a: findColumn(headers, ["a", "dapana"], 2),
    b: findColumn(headers, ["b", "dapanb"], 3),
    c: findColumn(headers, ["c", "dapanc"], 4),
    d: findColumn(headers, ["d", "dapand"], 5),
    dapAnDung: findColumn(headers, ["dapandung", "dapan", "correct"], 6),
    giaiThich: findColumn(headers, ["giaithich", "explanation"], 7)
  };

  const questions = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const cauHoiText = String(row[colIndex.cauHoi] || "").trim();
    if (!cauHoiText) continue;

    questions.push({
      stt: row[colIndex.stt] || questions.length + 1,
      question: cauHoiText,
      A: String(row[colIndex.a] !== undefined ? row[colIndex.a] : "").trim(),
      B: String(row[colIndex.b] !== undefined ? row[colIndex.b] : "").trim(),
      C: String(row[colIndex.c] !== undefined ? row[colIndex.c] : "").trim(),
      D: String(row[colIndex.d] !== undefined ? row[colIndex.d] : "").trim(),
      correct: String(row[colIndex.dapAnDung] || "A").trim().toUpperCase().charAt(0),
      explanation: String(row[colIndex.giaiThich] || "").trim()
    });
  }

  return questions;
}

/**
 * Đọc cấu hình tùy chọn từ sheet CAUHINH (nếu giáo viên có tạo)
 */
function readConfig(ss) {
  const sheet = ss.getSheetByName(SHEET_CAUHINH);
  if (!sheet) return {};

  const values = sheet.getDataRange().getValues();
  const config = {};

  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || "").trim();
    const val = values[i][1];
    if (key && val !== "" && val !== undefined && val !== null) {
      config[key] = val;
    }
  }
  return config;
}

/**
 * Chuẩn hóa tên tiêu đề cột (bỏ dấu tiếng Việt, khoảng trắng, viết thường)
 */
function normalizeHeader(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

function findColumn(headers, aliases, fallbackIndex) {
  for (let i = 0; i < aliases.length; i++) {
    const idx = headers.indexOf(aliases[i]);
    if (idx !== -1) return idx;
  }
  return fallbackIndex;
}

/**
 * Ngăn công thức độc hại (CSV/Sheet formula injection) khi ghi tên/lớp vào ô
 */
function sanitizeCellText(value) {
  const str = String(value || "").trim();
  if (/^[=+\-@]/.test(str)) {
    return "'" + str;
  }
  return str;
}

/**
 * Tạo phản hồi JSON chuẩn hỗ trợ CORS từ GitHub Pages / Cloudflare Pages
 */
function buildJsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * HÀM TIỆN ÍCH (TÙY CHỌN):
 * Giáo viên có thể chọn hàm 'khoiTaoSheetMau' trong trình soạn Apps Script
 * rồi nhấn Chạy (Run) 1 lần để tự động tạo sẵn 3 sheet CAUHOI, KETQUA, CAUHINH.
 */
function khoiTaoSheetMau() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Tạo sheet CAUHOI
  let shCauHoi = ss.getSheetByName(SHEET_CAUHOI);
  if (!shCauHoi) {
    shCauHoi = ss.insertSheet(SHEET_CAUHOI);
  }
  if (shCauHoi.getLastRow() === 0) {
    shCauHoi.appendRow(["STT", "CauHoi", "A", "B", "C", "D", "DapAnDung", "GiaiThich"]);
    shCauHoi.appendRow([1, "Đơn vị nhỏ nhất để biểu diễn thông tin trong máy tính là gì?", "Byte", "Bit", "KB", "MB", "B", "Bit chỉ nhận giá trị 0 hoặc 1."]);
    shCauHoi.appendRow([2, "Tổng ba góc trong của một tam giác bằng bao nhiêu độ?", "90 độ", "180 độ", "270 độ", "360 độ", "B", "Tổng ba góc trong tam giác luôn bằng 180 độ."]);
    shCauHoi.getRange(1, 1, 1, 8).setFontWeight("bold");
    shCauHoi.setFrozenRows(1);
  }

  // 2. Tạo sheet KETQUA
  let shKetQua = ss.getSheetByName(SHEET_KETQUA);
  if (!shKetQua) {
    shKetQua = ss.insertSheet(SHEET_KETQUA);
  }
  if (shKetQua.getLastRow() === 0) {
    shKetQua.appendRow(KETQUA_HEADERS);
    shKetQua.getRange(1, 1, 1, KETQUA_HEADERS.length).setFontWeight("bold");
    shKetQua.setFrozenRows(1);
  }

  // 3. Tạo sheet CAUHINH (tùy chọn)
  let shCauHinh = ss.getSheetByName(SHEET_CAUHINH);
  if (!shCauHinh) {
    shCauHinh = ss.insertSheet(SHEET_CAUHINH);
  }
  if (shCauHinh.getLastRow() === 0) {
    shCauHinh.appendRow(["Khoa", "GiaTri", "GhiChu"]);
    shCauHinh.appendRow(["TenBaiThi", "Kiểm Tra Trắc Nghiệm 15 Phút", "Tên bài kiểm tra hiển thị trên web"]);
    shCauHinh.appendRow(["MoTa", "Học sinh đọc kỹ đề và chọn một đáp án đúng nhất.", "Mô tả ngắn ở màn hình đầu"]);
    shCauHinh.appendRow(["ThoiGianPhut", 15, "Thời gian làm bài tính bằng phút"]);
    shCauHinh.appendRow(["XaoTronCauHoi", "TRUE", "TRUE để xáo trộn câu hỏi, FALSE để giữ nguyên"]);
    shCauHinh.appendRow(["XaoTronDapAn", "TRUE", "TRUE để xáo trộn đáp án A/B/C/D"]);
    shCauHinh.appendRow(["ChoXemDapAn", "TRUE", "TRUE để cho xem lại đáp án sau khi nộp"]);
    shCauHinh.appendRow(["DanhSachLop", "6A, 6B, 6C, 7A, 7B", "Các lớp gợi ý, ngăn cách bằng dấu phẩy"]);
    shCauHinh.getRange(1, 1, 1, 3).setFontWeight("bold");
    shCauHinh.setFrozenRows(1);
  }
}
