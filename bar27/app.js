/* BAR 27 site script: language switch, booking form, contact buttons.
   To add contacts, fill CONTACTS below. Empty values are hidden on the page. */
var CONTACTS = {
  instagram: "bar27_nhatrang",   // username without @
  whatsapp: "",                  // digits with country code, e.g. "84901234567"
  zalo: "",                      // phone digits, e.g. "0901234567"
  telegram: "",                  // username without @
  phone: ""                      // e.g. "+84901234567"
};

var T = {
  en: {
    "meta-title": "BAR 27 — rooftop bar with a pool on the 27th floor, Nha Trang",
    "meta-desc": "Rooftop bar on top of Majestic Premium Hotel, Nha Trang: pool, a VIP room with a sunset view, cocktails and shisha. Daily 16:00–02:00. Book a table online.",
    "a-video": "Video: the bar, cocktails, hookah and pool of Bar 27 overlooking Nha Trang", "a-corona": "Corona with lime on the Bar 27 bar counter",
    h1: "Pool, shisha and sunset on the 27th floor", sub: "Rooftop bar at Majestic Premium Hotel · Trần Phú · daily 16:00–02:00",
    book: "Book a table", seemenu: "Menu", f1: "floor, bay view", f2: "on Google Maps", f3: "open until",
    "tl-k": "Rooftop evening", "tl-h": "One evening at Bar 27",
    s1h: "Pool", s1p: "We open while it's still light. Loungers by the infinity pool overlooking the bay and the islands.",
    s5h: "Sunset from the VIP room", s5p: "The sun goes down behind the mountains right outside the VIP room windows: the sky turns orange and pink while you sip a cold spritz.",
    s2h: "Cocktails", s2p: "Our bartender speaks English and Russian. Classics and signature drinks.",
    s3h: "Shisha", s3p: "Shisha on sofas at the edge of the terrace. Quiet music, easy to talk.",
    s4h: "City lights", s4p: "The Trần Phú waterfront at night with Vinpearl across the bay. Open until 2 am, weekdays too.",
    "z-k": "The space", "z-h": "Four zones on one roof",
    "v-k": "Private room", "v-h": "VIP room with a sunset view", "v-p": "A private room for your group. Watch the sunset from the panoramic windows, then, once the city lights come on, switch to PlayStation on the big screen.", v1: "Sunset view", v2: "Air conditioning", v3: "Large TV", v4: "PlayStation", "v-b": "Book the VIP room",
    z1h: "Lounge", z1p: "Leather sofas under the canopy, views of the bay and Vinpearl. For groups and shisha.",
    z2h: "Pool", z2p: "Loungers by the water above the city", z3h: "Edge tables", z3p: "For two, overlooking the waterfront",
    "way-k": "How to find us", "way-h": "Three steps to the roof",
    w1: "1. Majestic Premium Hotel entrance<i>Trần Phú, beachfront</i>", w2: "2. Lift to the 27th floor<i>press 27</i>", w3: "3. Bar 27 terrace<i>sofas and pool</i>",
    route: "Get directions",
    "m-k": "Menu", "m-h": "Cocktails and shisha", m3: "Signature cocktail “27”", m6: "Corona with lime", m4: "Shisha, classic",
    m5: "Other beer, wine, soft drinks", m5p: "ask the bartender",
    "m-n": "Prices are approximate, the current menu is at the bar. Guests report 300–800k ₫ per person.",
    "g-k": "Atmosphere", "g-h": "What it's like",
    "r-k": "Google reviews", "r-s": "7 reviews",
    r1: "“Quiet and private, a beautiful view of the city and the sea. The bartender speaks Russian and English. Good prices.”",
    r2: "“If you want a break from the bustle of Nha Trang and a calm evening, this is the place. Clean pool.”",
    r3: "“Smoking a great shisha, looking at Vinpearl, and I don't want to leave.”",
    "r-all": "All reviews on Google Maps →",
    "b-k": "Booking", "b-h": "Book a table", fd: "Date", ft: "Time", fg: "Guests", fz: "Area",
    zo1: "Lounge", zo5: "VIP room", zo2: "By the pool", zo3: "Edge table", zo4: "Any", fn: "Name", fc: "Requests", fcp: "e.g. shisha, birthday",
    fs: "Send your request the way you like, the bar will reply in the messenger:",
    "c-k": "Contacts", "c-map": "Open in Google Maps", "c-n": "Open daily 16:00–02:00.",
    foot: "Pool · Cocktails · Shisha · Music", dock: "Book a table",
    msg: "Hello! I'd like to book a table at BAR 27.", lDate: "Date", lTime: "Time", lGuests: "Guests", lZone: "Area", lName: "Name", lNote: "Requests",
    errDate: "Please choose a date.", errName: "Please enter your name.",
    okCopy: "Request copied. Paste it into the chat that just opened and send.", okSent: "The chat with the bar is open, your request is filled in. Just press send.",
    copyFail: "Copy this text and send it to the bar:",
    via: "Send via", call: "Call"
  },
  vi: {
    "meta-title": "BAR 27 — rooftop bar có hồ bơi tầng 27, Nha Trang",
    "meta-desc": "Rooftop bar trên sân thượng khách sạn Majestic Premium, Nha Trang: hồ bơi, phòng VIP ngắm hoàng hôn, cocktail và shisha. Mở cửa 16:00–02:00 mỗi ngày. Đặt bàn online.",
    "a-video": "Video: quầy bar, cocktail, shisha và hồ bơi của Bar 27 nhìn ra Nha Trang", "a-corona": "Bia Corona với chanh trên quầy bar Bar 27",
    h1: "Hồ bơi, shisha và hoàng hôn ở tầng 27", sub: "Rooftop bar khách sạn Majestic Premium · Trần Phú · mở cửa 16:00–02:00 mỗi ngày",
    book: "Đặt bàn", seemenu: "Menu", f1: "tầng, view vịnh", f2: "trên Google Maps", f3: "mở cửa đến",
    "tl-k": "Buổi tối trên sân thượng", "tl-h": "Một buổi tối ở Bar 27",
    s1h: "Hồ bơi", s1p: "Mở cửa khi trời còn sáng. Ghế nằm cạnh hồ bơi vô cực, nhìn ra vịnh và những hòn đảo.",
    s5h: "Hoàng hôn từ phòng VIP", s5p: "Mặt trời lặn sau dãy núi ngay trước cửa sổ phòng VIP: bầu trời nhuộm cam và hồng, trên tay là ly spritz mát lạnh.",
    s2h: "Cocktail", s2p: "Bartender nói tiếng Anh và tiếng Nga. Cocktail cổ điển và đồ uống đặc biệt.",
    s3h: "Shisha", s3p: "Shisha trên sofa sát mép sân thượng. Nhạc nhẹ, dễ trò chuyện.",
    s4h: "Ánh đèn thành phố", s4p: "Đường Trần Phú về đêm và Vinpearl phía bên kia vịnh. Mở cửa đến 2 giờ sáng, kể cả ngày thường.",
    "z-k": "Không gian", "z-h": "Bốn khu vực trên một sân thượng",
    "v-k": "Phòng riêng", "v-h": "Phòng VIP ngắm hoàng hôn", "v-p": "Phòng riêng cho nhóm của bạn. Ngắm hoàng hôn qua ô cửa kính lớn, và khi thành phố lên đèn thì bật PlayStation trên màn hình lớn.", v1: "View hoàng hôn", v2: "Điều hòa", v3: "TV màn hình lớn", v4: "PlayStation", "v-b": "Đặt phòng VIP",
    z1h: "Lounge", z1p: "Sofa da dưới mái che, view vịnh và Vinpearl. Phù hợp đi nhóm và hút shisha.",
    z2h: "Hồ bơi", z2p: "Ghế nằm cạnh hồ, phía trên thành phố", z3h: "Bàn sát mép", z3p: "Cho hai người, nhìn ra đường biển",
    "way-k": "Đường đến quán", "way-h": "Ba bước lên sân thượng",
    w1: "1. Lối vào khách sạn Majestic Premium<i>Trần Phú, đối diện biển</i>", w2: "2. Thang máy lên tầng 27<i>bấm số 27</i>", w3: "3. Sân thượng Bar 27<i>sofa và hồ bơi</i>",
    route: "Chỉ đường",
    "m-k": "Menu", "m-h": "Cocktail và shisha", m3: "Cocktail đặc biệt “27”", m6: "Corona với chanh", m4: "Shisha cổ điển",
    m5: "Bia khác, rượu vang, nước ngọt", m5p: "hỏi bartender",
    "m-n": "Giá tham khảo, menu mới nhất có tại quầy. Theo đánh giá, khách chi khoảng 300–800 nghìn ₫ mỗi người.",
    "g-k": "Không gian", "g-h": "Quán trông như thế nào",
    "r-k": "Đánh giá trên Google", "r-s": "7 đánh giá",
    r1: "“Yên tĩnh, riêng tư, view thành phố và biển rất đẹp. Bartender nói tiếng Nga và tiếng Anh. Giá hợp lý.”",
    r2: "“Nếu muốn tránh sự ồn ào của Nha Trang và có một buổi tối yên bình, đây chính là nơi dành cho bạn. Hồ bơi sạch.”",
    r3: "“Hút shisha ngon, ngắm Vinpearl, và chẳng muốn về.”",
    "r-all": "Xem tất cả đánh giá trên Google Maps →",
    "b-k": "Đặt bàn", "b-h": "Đặt bàn", fd: "Ngày", ft: "Giờ", fg: "Số khách", fz: "Khu vực",
    zo1: "Lounge", zo5: "Phòng VIP", zo2: "Cạnh hồ bơi", zo3: "Bàn sát mép", zo4: "Bất kỳ", fn: "Tên", fc: "Yêu cầu", fcp: "Ví dụ: shisha, sinh nhật",
    fs: "Gửi yêu cầu qua kênh bạn thích, quán sẽ trả lời qua tin nhắn:",
    "c-k": "Liên hệ", "c-map": "Mở trên Google Maps", "c-n": "Mở cửa mỗi ngày 16:00–02:00.",
    foot: "Hồ bơi · Cocktail · Shisha · Âm nhạc", dock: "Đặt bàn",
    msg: "Xin chào! Tôi muốn đặt bàn tại BAR 27.", lDate: "Ngày", lTime: "Giờ", lGuests: "Số khách", lZone: "Khu vực", lName: "Tên", lNote: "Yêu cầu",
    errDate: "Vui lòng chọn ngày.", errName: "Vui lòng nhập tên.",
    okCopy: "Đã sao chép yêu cầu. Dán vào khung chat vừa mở và gửi.", okSent: "Khung chat với quán đã mở, yêu cầu đã được điền sẵn. Chỉ cần bấm gửi.",
    copyFail: "Hãy sao chép đoạn này và gửi cho quán:",
    via: "Gửi qua", call: "Gọi"
  }
};
var RU_EXTRA = {
  "meta-title": document.title,
  "meta-desc": document.querySelector('meta[name="description"]').content,
  msg: "Здравствуйте! Хочу забронировать стол в BAR 27.", lDate: "Дата", lTime: "Время", lGuests: "Гостей", lZone: "Зона", lName: "Имя", lNote: "Пожелания",
  errDate: "Выберите дату.", errName: "Укажите имя.",
  okCopy: "Заявка скопирована. Вставьте её в открывшийся чат и отправьте.", okSent: "Чат с баром открыт, заявка уже вписана. Осталось нажать «отправить».",
  copyFail: "Скопируйте этот текст и отправьте бару:",
  via: "Отправить в", call: "Позвонить"
};

var RU = {};
document.querySelectorAll("[data-i]").forEach(function (el) { RU[el.dataset.i] = el.innerHTML; });
document.querySelectorAll("[data-ia]").forEach(function (el) { RU[el.dataset.ia] = el.alt; });
document.querySelectorAll("[data-iv]").forEach(function (el) { RU[el.dataset.iv] = el.getAttribute("aria-label"); });
document.querySelectorAll("[data-ip]").forEach(function (el) { RU[el.dataset.ip] = el.placeholder; });
for (var k in RU_EXTRA) RU[k] = RU_EXTRA[k];
T.ru = RU;

var lang = "ru";
function t(key) { return (T[lang] && T[lang][key] != null) ? T[lang][key] : RU[key]; }

function setLang(l, save) {
  if (!T[l]) l = "ru";
  lang = l;
  document.querySelectorAll("[data-i]").forEach(function (el) { el.innerHTML = t(el.dataset.i); });
  document.querySelectorAll("[data-ia]").forEach(function (el) { el.alt = t(el.dataset.ia); });
  document.querySelectorAll("[data-iv]").forEach(function (el) { el.setAttribute("aria-label", t(el.dataset.iv)); });
  document.querySelectorAll("[data-ip]").forEach(function (el) { el.placeholder = t(el.dataset.ip); });
  document.documentElement.lang = l;
  document.title = t("meta-title");
  document.querySelector('meta[name="description"]').content = t("meta-desc");
  document.querySelectorAll(".lang button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.l === l ? "true" : "false"); });
  renderChannels();
  document.getElementById("bookStatus").textContent = "";
  if (save) {
    try { localStorage.setItem("b27lang", l); } catch (e) {}
    try { var u = new URL(location.href); u.searchParams.set("lang", l); history.replaceState(null, "", u); } catch (e) {}
  }
}

/* ---------- channels ---------- */
function digits(s) { return String(s).replace(/[^\d]/g, ""); }
function channels() {
  var c = [];
  if (CONTACTS.whatsapp) c.push({ id: "whatsapp", name: "WhatsApp", sub: "+" + digits(CONTACTS.whatsapp), prefill: true,
    url: function (m) { return "https://wa.me/" + digits(CONTACTS.whatsapp) + (m ? "?text=" + encodeURIComponent(m) : ""); } });
  if (CONTACTS.telegram) c.push({ id: "telegram", name: "Telegram", sub: "@" + CONTACTS.telegram,
    url: function () { return "https://t.me/" + CONTACTS.telegram; } });
  if (CONTACTS.zalo) c.push({ id: "zalo", name: "Zalo", sub: CONTACTS.zalo,
    url: function () { return "https://zalo.me/" + digits(CONTACTS.zalo); } });
  if (CONTACTS.instagram) c.push({ id: "instagram", name: "Instagram", sub: "@" + CONTACTS.instagram,
    url: function () { return "https://ig.me/m/" + CONTACTS.instagram; } });
  return c;
}

function renderChannels() {
  var list = channels();
  var send = document.getElementById("sendButtons");
  var contacts = document.getElementById("contactList");
  var dock = document.getElementById("dock");
  send.innerHTML = ""; contacts.innerHTML = "";
  list.forEach(function (ch, i) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "btn " + (i === 0 ? "main" : "alt");
    b.textContent = t("via") + " " + ch.name;
    b.addEventListener("click", function () { submitVia(ch); });
    send.appendChild(b);

    var a = document.createElement("a");
    a.href = ch.id === "instagram" ? "https://www.instagram.com/" + CONTACTS.instagram + "/" : ch.url("");
    a.target = "_blank"; a.rel = "noopener";
    a.innerHTML = ch.name + "<span></span>"; a.querySelector("span").textContent = ch.sub;
    contacts.appendChild(a);
  });
  if (CONTACTS.phone) {
    var p = document.createElement("a");
    p.href = "tel:" + CONTACTS.phone.replace(/\s/g, "");
    p.innerHTML = t("call") + "<span></span>"; p.querySelector("span").textContent = CONTACTS.phone;
    contacts.appendChild(p);
  }
  var old = dock.querySelector(".ch"); if (old) old.remove();
  if (list[0]) {
    var d = document.createElement("a");
    d.className = "btn ch"; d.href = list[0].url(""); d.target = "_blank"; d.rel = "noopener";
    d.textContent = list[0].name;
    dock.appendChild(d);
  }
}

/* ---------- booking form ---------- */
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function initForm() {
  var time = document.getElementById("fTime");
  for (var m = 16 * 60; m <= 25 * 60 + 30; m += 30) {
    var h = Math.floor(m / 60) % 24, o = document.createElement("option");
    o.value = o.textContent = pad2(h) + ":" + pad2(m % 60);
    if (m === 19 * 60) o.selected = true;
    time.appendChild(o);
  }
  var d = new Date(), date = document.getElementById("fDate");
  var today = d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  date.min = today; date.value = today;
  document.getElementById("bookForm").addEventListener("submit", function (e) { e.preventDefault(); var c = channels()[0]; if (c) submitVia(c); });
}

function buildMessage() {
  var f = document.getElementById("bookForm");
  var zone = f.zone.options[f.zone.selectedIndex].textContent;
  var lines = [t("msg"),
    t("lDate") + ": " + f.date.value,
    t("lTime") + ": " + f.time.value,
    t("lGuests") + ": " + f.guests.value,
    t("lZone") + ": " + zone,
    t("lName") + ": " + f.name.value.trim()];
  if (f.note.value.trim()) lines.push(t("lNote") + ": " + f.note.value.trim());
  return lines.join("\n");
}

function showStatus(text, extra) {
  var s = document.getElementById("bookStatus");
  s.textContent = text;
  if (extra) { var pre = document.createElement("pre"); pre.style.whiteSpace = "pre-wrap"; pre.style.margin = "8px 0 0"; pre.style.font = "inherit"; pre.textContent = extra; s.appendChild(pre); }
}

function submitVia(ch) {
  var f = document.getElementById("bookForm");
  if (!f.date.value) { showStatus(t("errDate")); f.date.focus(); return; }
  if (!f.name.value.trim()) { showStatus(t("errName")); f.name.focus(); return; }
  var msg = buildMessage();
  var url = ch.url(ch.prefill ? msg : "");
  var win = window.open(url, "_blank");
  if (win) { try { win.opener = null; } catch (e) {} } else { location.href = url; }
  if (ch.prefill) { showStatus(t("okSent")); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(msg).then(function () { showStatus(t("okCopy")); }, function () { showStatus(t("copyFail"), msg); });
  } else { showStatus(t("copyFail"), msg); }
}

/* "Book the VIP room" preselects the VIP zone in the form */
document.querySelectorAll("[data-zone]").forEach(function (a) {
  a.addEventListener("click", function () { var z = document.getElementById("fZone"); if (z) z.value = a.dataset.zone; });
});

/* ---------- init ---------- */
document.querySelectorAll(".lang button").forEach(function (b) { b.addEventListener("click", function () { setLang(b.dataset.l, true); }); });
initForm();
var start = "ru";
try { var q = new URLSearchParams(location.search).get("lang"); if (q && T[q]) start = q; else { var s = localStorage.getItem("b27lang"); if (s && T[s]) start = s; } } catch (e) {}
setLang(start, false);

/* Looping videos: still poster for reduced motion; retry play if autoplay was blocked */
(function () {
  var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  Array.prototype.forEach.call(document.querySelectorAll("video[autoplay]"), function (v) {
    if (still) { v.removeAttribute("autoplay"); v.pause(); return; }
    var p = v.play && v.play();
    if (p && p.catch) p.catch(function () {
      document.addEventListener("touchstart", function () { v.play(); }, { once: true, passive: true });
    });
  });
  /* Timeline videos: fetch and play only when scrolled near */
  var lazy = document.querySelectorAll("video[data-src]");
  if (still || !lazy.length) return;
  var start = function (v) { v.src = v.dataset.src; v.removeAttribute("data-src"); v.play && v.play().catch(function () {}); };
  if (!("IntersectionObserver" in window)) { Array.prototype.forEach.call(lazy, start); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); start(e.target); } });
  }, { rootMargin: "300px 0px" });
  Array.prototype.forEach.call(lazy, function (v) { io.observe(v); });
})();
