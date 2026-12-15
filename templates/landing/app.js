/* Скрипт лендинга: переключатель языков RU/EN/VI, форма заявки через мессенджер, контакты.
   Как устроено (паттерн из bar27):
   - русский текст стоит в HTML у элементов с data-i (текст), data-ia (alt), data-iv (aria-label), data-ip (placeholder);
   - при загрузке он сохраняется в словарь RU, EN и VI берутся из объекта T ниже;
   - каждый ключ data-* в HTML обязан быть в T.en и T.vi: scripts/check-site.mjs это проверяет;
   - язык выбирается из ?lang=, затем из localStorage, иначе RU. */

/* Контакты: заполнить, когда клиент их даст. Пустые каналы на странице не показываются.
   Первый непустой канал = главная кнопка. WhatsApp умеет принять готовый текст заявки,
   для остальных текст копируется в буфер. */
var CONTACTS = {
  whatsapp: "",   // цифры с кодом страны: "84901234567"
  zalo: "",       // номер: "0901234567"
  telegram: "",   // ник без @
  instagram: "",  // ник без @
  phone: ""       // "+84 90 123 45 67"
};
var STORE_KEY = "site-lang";               // свой ключ на каждый сайт, чтобы сайты на одном домене не путались
var SLOTS = { from: 9 * 60, to: 20 * 60, step: 30, def: 11 * 60 }; // время в форме, минуты от полуночи

var T = {
  en: {
    "meta-title": "Business name — what and where, Nha Trang",
    "meta-desc": "One sentence about the business: what it offers, where it is, opening hours.",
    "a-hero": "Main photo", "a-g1": "Photo 1", "a-g2": "Photo 2",
    h1: "Main promise in 4–7 words", sub: "What · where · opening hours",
    book: "Book now", see: "Services and prices",
    f1: "on Google Maps", f2: "years in business", f3: "open until",
    "o-k": "Services", "o-h": "What we do",
    o1: "Service 1", o1p: "Short description", o2: "Service 2", o2p: "Short description", o3: "Service 3", o3p: "Short description", p1: "from 200k ₫", p2: "from 300k ₫", p3: "from 500k ₫",
    "o-n": "Prices are approximate, we'll confirm the exact price in the chat.",
    "g-k": "Atmosphere", "g-h": "What it's like",
    "r-k": "Google reviews", "r-s": "N reviews",
    r1: "“A quote from a real review.”", r2: "“Another quote.”",
    "r-all": "All reviews on Google Maps →",
    "b-k": "Booking", "b-h": "Send a request", fd: "Date", ft: "Time", fs: "Service", fn: "Name", fc: "Requests", fcp: "e.g. first visit",
    fsend: "Send your request the way you like, we'll reply in the messenger:",
    "c-k": "Contacts", "c-map": "Open in Google Maps", "c-n": "Open daily 09:00–21:00.",
    foot: "Short slogan", dock: "Book now",
    msg: "Hello! I'd like to book.", lDate: "Date", lTime: "Time", lService: "Service", lName: "Name", lNote: "Requests",
    errDate: "Please choose a date.", errName: "Please enter your name.",
    okSent: "The chat is open and your request is filled in. Just press send.",
    okCopy: "Request copied. Paste it into the chat that just opened and send.",
    copyFail: "Copy this text and send it to us:", noCh: "Contacts will appear here soon.",
    via: "Send via", call: "Call"
  },
  vi: {
    "meta-title": "Tên doanh nghiệp — là gì và ở đâu, Nha Trang",
    "meta-desc": "Một câu về doanh nghiệp: cung cấp gì, ở đâu, giờ mở cửa.",
    "a-hero": "Ảnh chính", "a-g1": "Ảnh 1", "a-g2": "Ảnh 2",
    h1: "Lời hứa chính trong 4–7 từ", sub: "Là gì · ở đâu · giờ mở cửa",
    book: "Đặt lịch", see: "Dịch vụ và giá",
    f1: "trên Google Maps", f2: "năm hoạt động", f3: "mở cửa đến",
    "o-k": "Dịch vụ", "o-h": "Chúng tôi làm gì",
    o1: "Dịch vụ 1", o1p: "Mô tả ngắn", o2: "Dịch vụ 2", o2p: "Mô tả ngắn", o3: "Dịch vụ 3", o3p: "Mô tả ngắn", p1: "từ 200k ₫", p2: "từ 300k ₫", p3: "từ 500k ₫",
    "o-n": "Giá tham khảo, giá chính xác sẽ được báo qua tin nhắn.",
    "g-k": "Không gian", "g-h": "Không gian của chúng tôi",
    "r-k": "Đánh giá trên Google", "r-s": "N đánh giá",
    r1: "“Trích dẫn từ một đánh giá thật.”", r2: "“Một trích dẫn khác.”",
    "r-all": "Xem tất cả đánh giá trên Google Maps →",
    "b-k": "Đặt lịch", "b-h": "Gửi yêu cầu", fd: "Ngày", ft: "Giờ", fs: "Dịch vụ", fn: "Tên", fc: "Yêu cầu", fcp: "Ví dụ: lần đầu đến",
    fsend: "Gửi yêu cầu qua kênh bạn thích, chúng tôi sẽ trả lời qua tin nhắn:",
    "c-k": "Liên hệ", "c-map": "Mở trên Google Maps", "c-n": "Mở cửa mỗi ngày 09:00–21:00.",
    foot: "Khẩu hiệu ngắn", dock: "Đặt lịch",
    msg: "Xin chào! Tôi muốn đặt lịch.", lDate: "Ngày", lTime: "Giờ", lService: "Dịch vụ", lName: "Tên", lNote: "Yêu cầu",
    errDate: "Vui lòng chọn ngày.", errName: "Vui lòng nhập tên.",
    okSent: "Khung chat đã mở, yêu cầu đã được điền sẵn. Chỉ cần bấm gửi.",
    okCopy: "Đã sao chép yêu cầu. Dán vào khung chat vừa mở và gửi.",
    copyFail: "Hãy sao chép đoạn này và gửi cho chúng tôi:", noCh: "Thông tin liên hệ sẽ sớm có ở đây.",
    via: "Gửi qua", call: "Gọi"
  }
};
/* Русские строки, которых нет в HTML (сообщения формы). */
var RU_EXTRA = {
  "meta-title": document.title,
  "meta-desc": document.querySelector('meta[name="description"]').content,
  msg: "Здравствуйте! Хочу записаться.", lDate: "Дата", lTime: "Время", lService: "Услуга", lName: "Имя", lNote: "Пожелания",
  errDate: "Выберите дату.", errName: "Укажите имя.",
  okSent: "Чат открыт, заявка уже вписана. Осталось нажать «отправить».",
  okCopy: "Заявка скопирована. Вставьте её в открывшийся чат и отправьте.",
  copyFail: "Скопируйте этот текст и отправьте нам:", noCh: "Контакты скоро появятся.",
  via: "Отправить в", call: "Позвонить"
};

var ATTRS = [["i", null], ["ia", "alt"], ["iv", "aria-label"], ["ip", "placeholder"]];
var RU = {};
ATTRS.forEach(function (a) {
  document.querySelectorAll("[data-" + a[0] + "]").forEach(function (el) {
    RU[el.dataset[a[0]]] = a[1] ? el.getAttribute(a[1]) : el.innerHTML;
  });
});
for (var k in RU_EXTRA) RU[k] = RU_EXTRA[k];
T.ru = RU;

var lang = "ru";
function t(key) { return (T[lang] && T[lang][key] != null) ? T[lang][key] : RU[key]; }

function setLang(l, save) {
  if (!T[l]) l = "ru";
  lang = l;
  ATTRS.forEach(function (a) {
    document.querySelectorAll("[data-" + a[0] + "]").forEach(function (el) {
      var v = t(el.dataset[a[0]]);
      if (a[1]) el.setAttribute(a[1], v); else el.innerHTML = v;
    });
  });
  document.documentElement.lang = l;
  document.title = t("meta-title");
  document.querySelector('meta[name="description"]').content = t("meta-desc");
  document.querySelectorAll(".lang button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.l === l ? "true" : "false"); });
  renderChannels();
  document.getElementById("bookStatus").textContent = "";
  if (save) {
    try { localStorage.setItem(STORE_KEY, l); } catch (e) {}
    try { var u = new URL(location.href); u.searchParams.set("lang", l); history.replaceState(null, "", u); } catch (e) {}
  }
}

/* ---------- каналы связи ---------- */
function digits(s) { return String(s).replace(/[^\d]/g, ""); }
function channels() {
  var c = [];
  if (CONTACTS.whatsapp) c.push({ name: "WhatsApp", sub: "+" + digits(CONTACTS.whatsapp), prefill: true,
    url: function (m) { return "https://wa.me/" + digits(CONTACTS.whatsapp) + (m ? "?text=" + encodeURIComponent(m) : ""); } });
  if (CONTACTS.zalo) c.push({ name: "Zalo", sub: CONTACTS.zalo,
    url: function () { return "https://zalo.me/" + digits(CONTACTS.zalo); } });
  if (CONTACTS.telegram) c.push({ name: "Telegram", sub: "@" + CONTACTS.telegram,
    url: function () { return "https://t.me/" + CONTACTS.telegram; } });
  if (CONTACTS.instagram) c.push({ name: "Instagram", sub: "@" + CONTACTS.instagram,
    url: function () { return "https://ig.me/m/" + CONTACTS.instagram; } });
  return c;
}

function renderChannels() {
  var list = channels(), send = document.getElementById("sendButtons"), box = document.getElementById("contactList");
  send.innerHTML = ""; box.innerHTML = "";
  list.forEach(function (ch, i) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "btn " + (i === 0 ? "main" : "alt");
    b.textContent = t("via") + " " + ch.name;
    b.addEventListener("click", function () { submitVia(ch); });
    send.appendChild(b);
    var a = document.createElement("a");
    a.href = ch.url(""); a.target = "_blank"; a.rel = "noopener";
    a.textContent = ch.name; var s = document.createElement("span"); s.textContent = ch.sub; a.appendChild(s);
    box.appendChild(a);
  });
  if (CONTACTS.phone) {
    var p = document.createElement("a");
    p.href = "tel:" + CONTACTS.phone.replace(/[^\d+]/g, "");
    p.textContent = t("call"); var s = document.createElement("span"); s.textContent = CONTACTS.phone; p.appendChild(s);
    box.appendChild(p);
  }
  if (!list.length) { var n = document.createElement("p"); n.className = "note"; n.textContent = t("noCh"); send.appendChild(n); }
}

/* ---------- форма заявки ---------- */
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function initForm() {
  var time = document.getElementById("fTime");
  for (var m = SLOTS.from; m <= SLOTS.to; m += SLOTS.step) {
    var o = document.createElement("option");
    o.value = o.textContent = pad2(Math.floor(m / 60) % 24) + ":" + pad2(m % 60);
    if (m === SLOTS.def) o.selected = true;
    time.appendChild(o);
  }
  var d = new Date(), date = document.getElementById("fDate");
  date.min = date.value = d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  document.getElementById("bookForm").addEventListener("submit", function (e) {
    e.preventDefault(); var c = channels()[0]; if (c) submitVia(c);
  });
}

function buildMessage() {
  var f = document.getElementById("bookForm");
  var lines = [t("msg"),
    t("lDate") + ": " + f.date.value,
    t("lTime") + ": " + f.time.value,
    t("lService") + ": " + f.service.options[f.service.selectedIndex].textContent,
    t("lName") + ": " + f.name.value.trim()];
  if (f.note.value.trim()) lines.push(t("lNote") + ": " + f.note.value.trim());
  return lines.join("\n");
}

function showStatus(text, extra) {
  var s = document.getElementById("bookStatus");
  s.textContent = text;
  if (extra) { var pre = document.createElement("pre"); pre.textContent = extra; s.appendChild(pre); }
}

function submitVia(ch) {
  var f = document.getElementById("bookForm");
  if (!f.date.value) { showStatus(t("errDate")); f.date.focus(); return; }
  if (!f.name.value.trim()) { showStatus(t("errName")); f.name.focus(); return; }
  var msg = buildMessage(), url = ch.url(ch.prefill ? msg : "");
  var win = window.open(url, "_blank");
  if (win) { try { win.opener = null; } catch (e) {} } else { location.href = url; }
  if (ch.prefill) { showStatus(t("okSent")); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(msg).then(function () { showStatus(t("okCopy")); }, function () { showStatus(t("copyFail"), msg); });
  } else { showStatus(t("copyFail"), msg); }
}

/* ---------- старт ---------- */
document.querySelectorAll(".lang button").forEach(function (b) { b.addEventListener("click", function () { setLang(b.dataset.l, true); }); });
document.getElementById("year").textContent = new Date().getFullYear();
initForm();
var start = "ru";
try {
  var q = new URLSearchParams(location.search).get("lang");
  if (q && T[q]) start = q; else { var s = localStorage.getItem(STORE_KEY); if (s && T[s]) start = s; }
} catch (e) {}
setLang(start, false);
