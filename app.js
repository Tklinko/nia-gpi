"use strict";
// Opening the checked-out HTML in Finder has no server origin or WebSocket.
if (location.protocol === "file:") location.replace("http://127.0.0.1:8095/");
const $ = (id) => document.getElementById(id);
function node(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function icon(el, name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({
    "aria-hidden": "true",
    viewBox: "0 0 24 24",
    stroke: "currentColor",
    "stroke-width": "1.8",
    fill: "none",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }))
    svg.setAttribute(k, v);
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "./icons.svg#" + name);
  svg.append(use);
  el.prepend(svg);
}
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => icon(el, el.dataset.icon));
const ctx = $("orb").getContext("2d");
function draw(t) {
  if ($("gate").hidden) return;
  ctx.clearRect(0, 0, 900, 660);
  const grad = ctx.createLinearGradient(220, 90, 650, 570);
  ["#54e5ff", "#0e9bff", "#144cea", "#8864fa"].forEach((c, i) =>
    grad.addColorStop(i / 3, c),
  );
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.8;
  for (let j = 0; j < 105; j++) {
    ctx.beginPath();
    const p = j / 104;
    ctx.globalAlpha = 0.38 + 0.38 * Math.sin(Math.PI * p);
    for (let i = 0; i <= 320; i++) {
      const a = (i * Math.PI) / 160,
        phase = t * 0.0006;
      const r =
        194 +
        52 * Math.cos(2 * a + phase + p * 4) +
        35 * Math.cos(3 * a - phase - p * 3) +
        16 * Math.sin(5 * a + p * 6 + phase);
      const x = 450 + Math.cos(a) * r + 42 * Math.sin(p * 6 + phase),
        y = 325 + Math.sin(a) * r + 38 * Math.cos(2 * a + phase + 5 * p);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  for (let i = -3; i <= 3; i++) {
    let h = 12 + (3 - Math.abs(i)) * 14 + 10 * Math.sin(i * 1.6 + t * 0.003);
    ctx.beginPath();
    ctx.moveTo(450 + i * 24, 325 - h);
    ctx.lineTo(450 + i * 24, 325 + h);
    ctx.stroke();
  }
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    setTimeout(() => requestAnimationFrame(draw), 48);
}
draw(0);
for (let j = 0; j < 42; j++) {
  const s = node("span");
  s.style.height =
    8 + Math.abs(Math.sin(j * 5) * Math.cos(j * 0.25)) * 36 + "px";
  s.style.animationDelay = -j * 0.12 + "s";
  $("wave").append(s);
}
const titles = {
  consult: "კონსულტაცია",
  visit: "ექიმთან ვიზიტი",
  apply: "განაცხადი",
};
let state = {},
  tab = "chat",
  socket,
  authKey,
  resume = "",
  retries = 0,
  partial = {},
  live = false,
  greeting = false,
  draining = false,
  busy = false,
  media,
  audio,
  source,
  recorder,
  next = 0,
  playing = new Set(),
  started = 0,
  callTime = 0,
  limit = 180,
  seq = 0;
const send = (op, data = {}) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify({ op, ...data }));
  else notice("სერვერი გათიშულია.");
};
const notice = (text) => ($("notice").textContent = text);
const elapsed = (start) => Math.floor((Date.now() - start) / 1000);
const fmt = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
function switchTo(t) {
  if (t !== "voice") stopCheck();
  tab = t;
  if (t === "admin") send("dashboard");
  if (t === "voice") {
    checkingUntil = Date.now() + 120000;
    send("sync");
  }
  render();
}
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => switchTo(b.dataset.tab)));
$("show").onclick = () => {
  $("code").type = $("code").type === "password" ? "text" : "password";
  $("show").replaceChildren();
  icon($("show"), $("code").type === "password" ? "eye" : "eye-off");
};
$("logout").onclick = () => location.reload();
// Local convenience only. The file stays in the browser and uses the same HMAC challenge.
if (
  ["http://127.0.0.1:8095", "http://localhost:8095"].includes(location.origin)
) {
  const choose = node("button", "", "შესვლა demo.txt ფაილით");
  choose.type = "button";
  choose.style.margin = "12px auto 0";
  const file = node("input");
  file.type = "file";
  file.accept = ".txt";
  file.hidden = true;
  $("login").append(choose, file);
  choose.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    const code =
      f.name === "demo.txt" && f.size <= 32 ? (await f.text()).trim() : "";
    if (!/^[A-Za-z0-9_-]{24}$/.test(code)) {
      $("error").textContent = "აირჩიეთ დემოს წვდომის ფაილი demo.txt.";
      return;
    }
    $("code").type = "password";
    $("code").value = code;
    $("login").requestSubmit();
  };
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  if (location.protocol === "file:") return;
  const code = $("code").value.trim();
  if (!code || /^(AIza|AQ\.)/.test(code)) {
    $("error").textContent =
      "აქ შეიყვანეთ დემოს წვდომის კოდი. Gemini-ის გასაღები მხოლოდ Mac-ზე დააყენეთ.";
    $("code").value = "";
    return;
  }
  $("error").textContent = "";
  $("enter").disabled = true;
  authKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(code),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  $("code").value = "";
  retries = 0;
  connect();
};
function failed(reason) {
  authKey = null;
  resume = "";
  state = {};
  $("enter").disabled = false;
  $("error").textContent = reason;
  if ($("gate").hidden) {
    $("gate").hidden = false;
    $("workspace").hidden = $("logout").hidden = true;
    draw(0);
  }
}
async function connect() {
  let origin = location.origin;
  try {
    if (location.hostname.endsWith(".github.io")) {
      const r = await fetch("./endpoint.json", { cache: "no-store" });
      origin = (await r.json()).origin;
      if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin))
        throw Error();
    }
    const ws = (socket = new WebSocket(origin.replace(/^http/, "ws") + "/ws"));
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => ws.close(), 12000);
    ws.onmessage = async (e) => {
      if (ws !== socket) return;
      if (typeof e.data !== "string") {
        play(e.data);
        return;
      }
      const d = JSON.parse(e.data);
      if (d.type === "challenge") {
        const mac = await crypto.subtle.sign(
          "HMAC",
          authKey,
          new TextEncoder().encode(d.nonce),
        );
        const proof = Array.from(new Uint8Array(mac), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
        ws.send(JSON.stringify({ proof, resume }));
      } else if (d.type === "auth") {
        clearTimeout(timer);
        resume = d.resume;
        retries = 0;
        $("gate").hidden = true;
        $("workspace").hidden = $("logout").hidden = false;
        notice("");
      } else if (d.type === "state") {
        if (d.call && !state.call) callTime = Date.now();
        if (!d.saved) $("smsok").checked = false;
        if (d.preview) $("preview").textContent = d.preview;
        if (!state.gemini && d.gemini && state.history && tab === "voice")
          notice(
            "გასაღები დაემატა. ხმოვანი კავშირისთვის დააჭირეთ „საუბრის დაწყებას“.",
          );
        state = d;
        render();
      } else if (d.type === "notice") {
        notice(d.text);
        if (!live && busy) {
          cleanup();
          render();
        }
      } else if (d.type === "preview") $("preview").textContent = d.text;
      else if (d.type === "dashboard") dashboard(d.data);
      else if (d.type === "interrupt") cut();
      else if (d.type === "partial") {
        partial = d.parts;
        historyView();
      } else if (d.type === "ready") {
        if (d.mode === "voice" || d.mode === "intro") {
          live = true;
          started = Date.now();
          limit = d.seconds;
          render();
        }
      } else if (d.type === "cost") {
        const total = d.live + d.tts;
        $("sessionCost").hidden = false;
        $("sessionCost").textContent =
          total > 0
            ? `ბოლო საუბარი · ${fmt(Math.round(d.seconds))} · შეფასება $${total.toFixed(4)} (Live $${d.live.toFixed(4)} + TTS $${d.tts.toFixed(4)})`
            : "ბოლო საუბრის ხარჯი ჯერ უცნობია.";
      } else if (d.type === "finished") {
        if (live && playing.size) {
          draining = true;
          return;
        }
        cleanup();
        render();
      }
    };
    ws.onclose = (e) => {
      clearTimeout(timer);
      if (ws !== socket) return;
      cleanup();
      if (e.code === 4003) return failed("წვდომის კოდი არასწორია.");
      if (e.code === 4000) return failed("სესია დასრულდა. შედით ხელახლა.");
      if (resume && retries++ < 3) {
        notice("კავშირი გაწყდა. ხელახლა ვუკავშირდები…");
        setTimeout(connect, 1500 * retries);
      } else
        failed(
          "სერვერი მიუწვდომელია. გადაამოწმეთ კავშირი და სცადეთ მოგვიანებით.",
        );
    };
  } catch {
    failed("კავშირი ვერ დამყარდა. სცადეთ მოგვიანებით.");
  }
}
function historyView() {
  const list = $("history");
  list.replaceChildren();
  for (const m of [
    ...(state.history || []),
    ...Object.entries(partial).map(([role, text]) => ({ role, text })),
  ]) {
    if (m.text) list.append(node("div", "bubble " + m.role, m.text));
  }
  list.scrollTop = list.scrollHeight;
}
function render() {
  const s = state;
  if (!s.history) return;
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("selected", b.dataset.tab === tab));
  for (const t of ["chat", "voice", "phone", "sms", "admin"])
    $(t === "admin" ? "dashboard" : t).hidden =
      tab !== t || (s.call && t === "phone");
  $("admin").hidden = !s.admin;
  $("chat").hidden = tab !== "chat" || !s.gemini || s.call;
  $("status").textContent = s.call
    ? "ზარის სიმულაცია"
    : live
      ? "Gemini Live · საუბარი"
      : busy
        ? "ვუკავშირდები Gemini-ს…"
        : s.gemini && $("ai").checked
          ? "Gemini Live"
          : "სცენარების რეჟიმი";
  $("voiceSelector").hidden = !s.gemini || busy;
  $("start").disabled = !s.gemini || busy || s.call || s.voiceSeconds === 0;
  const studio = $("voiceName").value === "Kore-3.8";
  $("intro").disabled = !studio && s.introAvailable === false;
  $("intro").textContent = studio
    ? "მოუსმინე ნიას · უფასო ნიმუში"
    : "მოუსმინე ნიას · AI";
  $("stop").hidden = !busy;
  if (busy && tab !== "voice") $("controls").prepend($("stop"));
  else $("mute").parentElement.append($("stop"));
  $("start").hidden = busy || !s.gemini;
  $("setup").hidden = s.gemini;
  $("wave").hidden = !s.gemini;
  $("micCheck").hidden = busy;
  $("setupHint").textContent = ["127.0.0.1", "localhost"].includes(
    location.hostname,
  )
    ? "Mac-ზე გახსენით ~/Projects/NIA-GPI-DEMO/Set-Gemini.command და ჩასვით GPIProject-ის გასაღები. ჩატში ნუ ჩაწერთ."
    : "დემოს მფლობელმა უნდა დააკავშიროს Gemini სერვერზე. მანამდე ჩატში აირჩიეთ მომსახურება.";
  $("mute").hidden = !live || greeting;
  $("intro").hidden = busy || !s.gemini || s.call;
  $("send").disabled = busy && (!live || greeting);
  $("stop").hidden = !busy;
  $("voice").classList.toggle("live", live);
  $("voiceinfo").textContent = s.gemini
    ? s.call
      ? "ჯერ დაასრულეთ ზარის სიმულაცია."
      : s.voiceSeconds === 0 && !busy
        ? "დღიური ხმოვანი ლიმიტი ამოიწურა. ჩატის სცენარები ხელმისაწვდომია."
        : "Gemini Live · " +
          (busy
            ? "მიმდინარეობს კავშირი"
            : "საუბრის ლიმიტი " + fmt(s.voiceSeconds ?? 180))
    : "ხმა გამორთულია · Gemini-ის გასაღები აკლია";
  $("calling").hidden = !s.call;
  $("call").disabled = busy;
  $("timer").textContent = "სიმულაცია · " + fmt(elapsed(callTime));
  $("smsform").hidden = !s.saved || !!s.sms;
  if (!s.saved)
    $("preview").textContent =
      "ჯერ დაადასტურეთ დემო ჩანაწერი. რეალური SMS არ გაიგზავნება.";
  if (s.sms) $("preview").textContent = s.sms.text;
  $("receipt").textContent = s.sms
    ? "მომზადებულია · არ გაგზავნილა · " + s.sms.id
    : "";
  historyView();
  const options = $("options");
  options.replaceChildren();
  if (!s.saved && !busy) {
    const items = s.kind ? s.choices : Object.values(titles);
    items.forEach((v, i) => {
      const b = node("button", "", v);
      if (!s.kind) icon(b, ["headset", "calendar-days", "file-pen-line"][i]);
      b.onclick = () => {
        notice("");
        send("chat", { text: v });
      };
      options.append(b);
    });
    if (s.review) {
      const b = node("button", "", "შეჯამების ნახვა");
      b.onclick = () =>
        document.querySelector("aside").scrollIntoView({ behavior: "smooth" });
      options.append(b);
    }
  }
  $("title").textContent = titles[s.kind] || "განაცხადი";
  $("progress").textContent = s.saved
    ? "შენახულია"
    : s.kind
      ? Object.keys(s.fields).length + " / " + Object.keys(s.labels).length
      : "ცარიელია";
  const fields = $("fields");
  fields.replaceChildren();
  if (!s.kind) {
    const empty = node(
      "div",
      "empty",
      "აირჩიეთ მომსახურება ჩატში. საუბრისას ფორმა აქ შეივსება.",
    );
    icon(empty, "file-pen-line");
    fields.append(empty);
  }
  for (const [k, label] of Object.entries(s.labels)) {
    const row = node("div", "field");
    if (!s.saved && s.fields[k]) {
      const b = node("button");
      b.title = "შეცვლა · " + label;
      icon(b, "pencil");
      b.onclick = () => {
        send("edit", { field: k });
        $("message").focus();
      };
      row.append(b);
    }
    row.append(node("small", "", label), node("span", "", s.fields[k] || "—"));
    fields.append(row);
  }
  $("confirm").hidden = !s.review;
  $("goSMS").hidden = !s.saved;
}
$("ai").onchange = render;
$("confirm").onclick = () => {
  notice("");
  send("confirm", { consent: true, review: state.review });
};
$("goSMS").onclick = () => {
  switchTo("sms");
  $("sms").scrollIntoView({ block: "center" });
};
$("reset").onclick = () => {
  stopCheck();
  cleanup();
  notice("");
  $("preview").textContent = "";
  $("message").value = $("tel").value = $("destination").value = "";
  $("callok").checked = $("smsok").checked = false;
  send("reset");
  switchTo("chat");
};
$("composer").onsubmit = (e) => {
  e.preventDefault();
  const text = $("message").value.trim();
  if (!text) return;
  notice("");
  $("message").value = "";
  const ai = state.gemini && $("ai").checked && !state.call && !busy;
  if (ai) {
    busy = true;
    render();
  }
  send(ai ? "ai" : "chat", { text });
};
function phone(id) {
  return $(id)
    .value.replace(/[ ()-]/g, "")
    .replace(/^\+995/, "");
}
$("call").onclick = () => {
  notice("");
  const number = phone("tel");
  $("destination").value = number;
  $("smsok").checked = false;
  send("call", { number, consent: $("callok").checked });
  $("callok").checked = false;
};
$("sendSms").onclick = () => {
  notice("");
  send("sms", { number: phone("destination"), consent: $("smsok").checked });
  $("smsok").checked = false;
};
$("hangup").onclick = () => send("stop");
function cut() {
  for (const n of playing) n.stop();
  playing.clear();
  next = 0;
}
function play(raw) {
  if (!audio || !live || draining) return;
  const pcm = new Int16Array(raw),
    buf = audio.createBuffer(1, pcm.length, 24000),
    floats = buf.getChannelData(0);
  pcm.forEach((v, i) => (floats[i] = v / 32768));
  const n = audio.createBufferSource();
  n.buffer = buf;
  n.connect(audio.destination);
  playing.add(n);
  n.onended = () => {
    if (playing.delete(n) && draining && !playing.size) {
      cleanup();
      render();
    }
  };
  // Queue a small lead on startup or underrun. Never insert gaps between queued chunks.
  if (next <= audio.currentTime)
    next = audio.currentTime + (location.protocol === "https:" ? 0.46 : 0.18);
  n.start(next);
  next += buf.duration;
}
function cleanup() {
  seq++;
  busy = live = greeting = draining = false;
  partial = {};
  cut();
  recorder?.disconnect();
  source?.disconnect();
  media?.getTracks().forEach((t) => t.stop());
  audio?.close();
  media = audio = recorder = source = null;
  $("mute").replaceChildren();
  icon($("mute"), "mic-off");
}
let checkingUntil = 0,
  micTest = null;
$("recheck").onclick = () => {
  checkingUntil = Date.now() + 120000;
  notice("თუ გასაღები უკვე შეიყვანეთ, საუბრის ღილაკი ავტომატურად გამოჩნდება.");
  send("sync");
};
setInterval(() => {
  if (
    tab === "voice" &&
    state.history &&
    !state.gemini &&
    !document.hidden &&
    Date.now() < checkingUntil &&
    socket?.readyState === 1
  )
    send("sync");
}, 4500);
function micError(err) {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
    return "ამ ბრაუზერში აუდიო მიუწვდომელია. გახსენით დემო Chrome-ში.";
  if (err.name === "NotAllowedError")
    return "მიკროფონზე წვდომა აკრძალულია. დაუშვით წვდომა ბრაუზერისა და Mac-ის პარამეტრებში.";
  if (err.name === "NotFoundError") return "მიკროფონი ვერ მოიძებნა.";
  if (err.name === "NotReadableError")
    return "მიკროფონი დაკავებულია ან მოწყობილობა მიუწვდომელია.";
  return "აუდიო ვერ ჩაირთო. სცადეთ Chrome-ში და შეამოწმეთ მიკროფონის ნებართვა.";
}
function stopCheck(message = "") {
  const test = micTest;
  micTest = null;
  clearTimeout(test?.timer);
  test?.stream?.getTracks().forEach((t) => t.stop());
  test?.source?.disconnect();
  test?.context?.close();
  $("checkMic").textContent = "მიკროფონის შემოწმება";
  $("level").hidden = true;
  $("micResult").textContent = message;
}
$("checkMic").onclick = async () => {
  if (micTest) return stopCheck();
  const test = (micTest = { peak: 0 });
  $("micResult").textContent =
    "დაუშვით მიკროფონი. ტესტი ლოკალურია, ხმა არ იგზავნება.";
  $("checkMic").textContent = "ტესტის გაჩერება";
  try {
    test.context = new AudioContext();
    await test.context.resume();
    if (test !== micTest) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    if (test !== micTest) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    test.stream = stream;
    await test.context.audioWorklet.addModule("./capture.js");
    if (test !== micTest) return;
    const sink = new AudioWorkletNode(test.context, "capture", {
      numberOfOutputs: 0,
    });
    test.source = test.context.createMediaStreamSource(stream);
    sink.port.onmessage = ({ data }) => {
      if (test !== micTest) return;
      let peak = 0;
      for (const v of new Int16Array(data)) peak = Math.max(peak, Math.abs(v));
      test.peak = Math.max(test.peak, peak);
      $("level").value = Math.min(1, peak / 6000);
    };
    test.source.connect(sink);
    $("level").hidden = false;
    $("micResult").textContent =
      "თქვით რამე 5 წამში. ტესტის ხმა მხოლოდ ამ მოწყობილობაზე მუშავდება.";
    test.timer = setTimeout(
      () =>
        stopCheck(
          test.peak > 150
            ? "მიკროფონი ხმას იღებს. ტესტი დასრულდა."
            : "ხმა ვერ დავაფიქსირე. შეამოწმეთ არჩეული მიკროფონი.",
        ),
      5000,
    );
  } catch (e) {
    if (test === micTest) stopCheck(micError(e));
  }
};
window.addEventListener("pagehide", () => stopCheck());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && micTest) stopCheck();
});
$("voiceName").onchange = render;
$("intro").onclick = async () => {
  if (busy || !state.gemini || socket?.readyState !== 1) return;
  stopCheck();
  notice("");
  const request = ++seq;
  try {
    busy = greeting = true;
    render();
    audio = new AudioContext();
    await audio.resume();
    if (request === seq) send("intro", { voice: $("voiceName").value });
  } catch {
    if (request !== seq) return;
    cleanup();
    notice("აუდიო ვერ ჩაირთო. შეამოწმეთ ბრაუზერის ხმის პარამეტრები.");
    render();
  }
};
$("start").onclick = async () => {
  stopCheck();
  const request = ++seq;
  try {
    busy = true;
    $("sessionCost").hidden = true;
    notice("");
    render();
    audio = new AudioContext();
    await audio.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        autoGainControl: false,
        echoCancellation: true,
        noiseSuppression: true,
      },
      video: false,
    });
    if (seq !== request) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    media = stream;
    await audio.audioWorklet.addModule("./capture.js");
    if (seq !== request) return;
    source = audio.createMediaStreamSource(media);
    recorder = new AudioWorkletNode(audio, "capture", { numberOfOutputs: 0 });
    recorder.port.onmessage = (e) => {
      if (
        live &&
        !draining &&
        media?.getAudioTracks()[0].enabled &&
        socket.readyState === 1 &&
        socket.bufferedAmount < 64000
      )
        socket.send(e.data);
    };
    source.connect(recorder);
    send("voice", { voice: $("voiceName").value });
  } catch (err) {
    if (seq !== request) return;
    cleanup();
    notice(micError(err));
    render();
  }
};
$("mute").onclick = () => {
  const track = media.getAudioTracks()[0];
  track.enabled = !track.enabled;
  if (!track.enabled) send("mute");
  $("mute").replaceChildren();
  icon($("mute"), track.enabled ? "mic-off" : "mic");
};
$("stop").onclick = () => {
  cleanup();
  send("stop");
  render();
};
window.addEventListener("pagehide", () => {
  cleanup();
  socket?.close();
});
setInterval(() => {
  if (state.call)
    $("timer").textContent = "სიმულაცია · " + fmt(elapsed(callTime));
  if (live)
    $("voiceinfo").textContent =
      (greeting
        ? "ნია საუბრობს"
        : media?.getAudioTracks()[0].enabled
          ? "გისმენთ"
          : "მიკროფონი გამორთულია") +
      " · " +
      fmt(elapsed(started)) +
      " / " +
      fmt(limit);
}, 500);
function dashboard(d) {
  $("emergency").textContent = d.stopped
    ? "სიმულაციების ჩართვა"
    : "ზარებისა და SMS-ის შეჩერება";
  $("emergency").onclick = () => send("emergency", { stop: !d.stopped });
  $("refresh").onclick = () => send("dashboard");
  const stats = $("stats");
  stats.replaceChildren();
  const [sessions, tokens, reserve, estimate] = d.usage;
  stats.append(
    node(
      "p",
      "",
      "სესიები " +
        d.active +
        " · Gemini " +
        (d.configured ? "კონფიგურირებულია" : "გამორთულია") +
        " · ხმა " +
        Number(d.voice) +
        "/1 · " +
        d.seconds +
        " წმ",
    ),
    node(
      "p",
      "",
      "დღეს " +
        sessions +
        " მოთხოვნა · " +
        (tokens || 0) +
        " ტოკენი · რეზერვი $" +
        (reserve || 0).toFixed(3) +
        " · შეფასება $" +
        (estimate || 0).toFixed(4) +
        " / $" +
        d.daily,
    ),
    node(
      "p",
      "",
      "ზარი / SMS · " +
        d.mode.join(" / ") +
        " · ლიმიტი " +
        d.limits.call +
        " / " +
        d.limits.sms,
    ),
  );
  for (const [k, label] of Object.entries({
    applications: "განაცხადები და ჯავშნები",
    events: "ზარები და SMS",
    errors: "შეცდომები",
  })) {
    stats.append(node("h3", "", label + " · " + d[k].length));
    for (const [ts, ...values] of d[k])
      stats.append(
        node(
          "div",
          "field",
          new Date(ts * 1000).toLocaleString("ka-GE") +
            " · " +
            values.join(" · "),
        ),
      );
  }
}
