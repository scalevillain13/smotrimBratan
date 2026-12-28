"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { ArrowRight, Check, Copy, ExternalLink, Heart, Link2, MessageCircle, Pause, Play, Send, Sparkles, Users, Volume2, Youtube } from "lucide-react";
import { parseVideo, type Video } from "@/lib/video";

type RoomState = { video: Video | null; position: number; playing: boolean; updatedAt: number };
type Message = { id: string; name: string; text: string; time: string; own?: boolean };
type YTPlayer = { playVideo: () => void; pauseVideo: () => void; seekTo: (seconds: number, allowSeekAhead: boolean) => void; getCurrentTime: () => number; getPlayerState: () => number; destroy: () => void };
type YTNamespace = { Player: new (element: HTMLElement, options: { videoId: string; playerVars: Record<string, number | string>; events: { onReady: () => void; onStateChange: (event: { data: number }) => void } }) => YTPlayer };
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

const emptyState: RoomState = { video: null, position: 0, playing: false, updatedAt: 0 };
const roomName = "Наш вечер";

function safeRoomState(value: unknown): RoomState | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<RoomState>;
  const video = raw.video === null ? null : raw.video && typeof raw.video.url === "string" ? parseVideo(raw.video.url) : null;
  if (raw.video && !video) return null;
  if (typeof raw.position !== "number" || !Number.isFinite(raw.position) || typeof raw.playing !== "boolean" || typeof raw.updatedAt !== "number") return null;
  return { video, position: Math.max(0, raw.position), playing: raw.playing, updatedAt: raw.updatedAt };
}

export default function WatchRoom() {
  const [roomId, setRoomId] = useState("");
  const [state, setState] = useState<RoomState>(emptyState);
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState("");
  const [name, setName] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [online, setOnline] = useState(1);
  const [connection, setConnection] = useState<"connecting" | "connected" | "local" | "error">("connecting");
  const [copied, setCopied] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  const publishRef = useRef<(next: Omit<RoomState, "updatedAt">) => void>(() => {});
  const suppressUntilRef = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const applyRemote = useCallback((incoming: RoomState) => {
    if (incoming.updatedAt < stateRef.current.updatedAt) return;
    const sameVideo = incoming.video?.id === stateRef.current.video?.id;
    suppressUntilRef.current = Date.now() + 1400;
    stateRef.current = incoming;
    setState(incoming);
    const player = playerRef.current;
    if (player && sameVideo && incoming.video?.service === "youtube") {
      const target = incoming.position + (incoming.playing ? Math.max(0, (Date.now() - incoming.updatedAt) / 1000) : 0);
      if (Math.abs(player.getCurrentTime() - target) > 1.5) player.seekTo(target, true);
      if (incoming.playing) { player.playVideo(); setTimeout(() => { if (player.getPlayerState() !== 1) setNeedsGesture(true); }, 1000); }
      else player.pauseVideo();
    }
  }, []);

  const publish = useCallback((next: Omit<RoomState, "updatedAt">) => {
    const full: RoomState = { ...next, updatedAt: Date.now() };
    stateRef.current = full;
    setState(full);
    const channel = channelRef.current;
    if (channel) void channel.send({ type: "broadcast", event: "playback", payload: full });
    if (roomId && connection !== "local") void fetch(`/api/room/${roomId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(full) }).then((response) => { if (!response.ok) setConnection("error"); }).catch(() => setConnection("error"));
  }, [roomId, connection]);
  useEffect(() => { publishRef.current = publish; }, [publish]);

  useEffect(() => {
    const current = new URL(window.location.href);
    let id = current.searchParams.get("room") || "";
    if (!/^[a-z0-9-]{12,64}$/.test(id)) {
      id = crypto.randomUUID();
      current.searchParams.set("room", id);
      window.history.replaceState({}, "", current);
    }
    setRoomId(id);
    const savedName = localStorage.getItem("watch-name") || "";
    setName(savedName);
    setNameInput(savedName);
  }, []);

  useEffect(() => {
    if (!roomId) return;
    const savedName = localStorage.getItem("watch-name") || "";
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || url.includes("YOUR_PROJECT")) { setConnection("local"); return; }
    const client = createClient(url, key);
    let active = true;
    void fetch(`/api/room/${roomId}`, { cache: "no-store" }).then(async (response) => {
      if (!active) return;
      if (!response.ok) { setConnection("error"); return; }
      const data = await response.json();
      if (data) {
        const incoming = safeRoomState({ video: data.video, position: data.position_seconds, playing: data.is_playing, updatedAt: Date.parse(data.updated_at) });
        if (incoming) applyRemote(incoming);
      }
    }).catch(() => { if (active) setConnection("error"); });
    const channel = client.channel(`watch:${roomId}`, { config: { presence: { key: crypto.randomUUID() } } });
    channelRef.current = channel;
    channel.on("broadcast", { event: "playback" }, ({ payload }) => {
      const incoming = safeRoomState(payload);
      if (incoming) applyRemote(incoming);
    });
    channel.on("broadcast", { event: "chat" }, ({ payload }) => {
      if (typeof payload?.text === "string" && typeof payload?.name === "string") {
        setMessages((items) => [...items.slice(-99), { id: crypto.randomUUID(), name: payload.name.slice(0, 24), text: payload.text.slice(0, 500), time: new Date().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }) }]);
      }
    });
    channel.on("presence", { event: "sync" }, () => {
      setOnline(Math.max(1, Object.keys(channel.presenceState()).length));
    });
    channel.subscribe(async (status) => {
      if (!active) return;
      if (status === "SUBSCRIBED") { setConnection("connected"); await channel.track({ name: savedName || "Гость" }); }
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setConnection("error");
    });
    return () => { active = false; void client.removeChannel(channel); channelRef.current = null; };
  }, [roomId, applyRemote]);

  useEffect(() => {
    const video = state.video;
    if (video?.service !== "youtube" || !video.id || !playerHostRef.current) { playerRef.current?.destroy(); playerRef.current = null; setPlayerReady(false); return; }
    let disposed = false;
    const mount = () => {
      if (disposed || !window.YT || !playerHostRef.current || !video.id) return;
      const player = new window.YT.Player(playerHostRef.current, {
        videoId: video.id,
        playerVars: { playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => { if (disposed) return; setPlayerReady(true); const current = stateRef.current; const target = current.position + (current.playing ? Math.max(0, (Date.now() - current.updatedAt) / 1000) : 0); if (target > 1) player.seekTo(target, true); if (current.playing) player.playVideo(); },
          onStateChange: ({ data }) => {
            if (disposed || Date.now() < suppressUntilRef.current || (data !== 1 && data !== 2)) return;
            setNeedsGesture(false);
            publishRef.current({ video: stateRef.current.video, position: player.getCurrentTime(), playing: data === 1 });
          },
        },
      });
      playerRef.current = player;
    };
    if (window.YT?.Player) mount();
    else {
      window.onYouTubeIframeAPIReady = mount;
      if (!document.querySelector("script[data-youtube-api]")) {
        const script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api"; script.dataset.youtubeApi = "true"; document.head.appendChild(script);
      }
    }
    return () => { disposed = true; if (playerRef.current) { playerRef.current.destroy(); playerRef.current = null; } setPlayerReady(false); };
    // The player is intentionally recreated only when the video ID changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.video?.id, state.video?.service]);

  useEffect(() => {
    if (state.video?.service !== "youtube") return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      const current = stateRef.current;
      if (!player || !current.video || Date.now() < suppressUntilRef.current || player.getPlayerState() < 1) return;
      const expected = current.position + (current.playing ? (Date.now() - current.updatedAt) / 1000 : 0);
      const actual = player.getCurrentTime();
      if (Math.abs(actual - expected) > 4) publishRef.current({ video: current.video, position: actual, playing: player.getPlayerState() === 1 });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [state.video?.service]);

  function addVideo(event: React.FormEvent) {
    event.preventDefault();
    const video = parseVideo(urlInput);
    if (!video) { setUrlError("Проверь ссылку. Поддерживаются YouTube, VK Видео, Иви и Кинопоиск."); return; }
    setUrlError(""); setUrlInput(""); setNeedsGesture(false);
    publish({ video, position: 0, playing: false });
  }

  function togglePlayback() {
    const player = playerRef.current;
    if (!player) return;
    if (stateRef.current.playing) player.pauseVideo(); else player.playVideo();
    setNeedsGesture(false);
    publish({ video: stateRef.current.video, position: player.getCurrentTime(), playing: !stateRef.current.playing });
  }

  function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const text = chatInput.trim().slice(0, 500);
    if (!text) return;
    const displayName = name || "Ты";
    const item = { id: crypto.randomUUID(), name: displayName, text, time: new Date().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" }), own: true };
    setMessages((items) => [...items.slice(-99), item]); setChatInput("");
    void channelRef.current?.send({ type: "broadcast", event: "chat", payload: { name: displayName, text } });
  }

  function saveName(event: React.FormEvent) {
    event.preventDefault();
    const clean = nameInput.trim().slice(0, 24) || "Гость";
    setName(clean); localStorage.setItem("watch-name", clean);
    void channelRef.current?.track({ name: clean });
  }

  async function copyInvite() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  const service = state.video?.service;
  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" aria-label="Смотрим вместе"><span className="brand-icon"><Heart size={19} fill="currentColor" /></span><span>смотрим<span className="brand-accent">вместе</span><small>наша маленькая киновселенная</small></span></a>
      <div className="header-right"><span className="live-dot" /><span className="header-room">{roomName}</span><button className="invite-top" onClick={copyInvite}><Link2 size={16} /> {copied ? "Ссылка скопирована" : "Пригласить"}</button></div>
    </header>

    <div className="content">
      <section className="intro"><div className="eyebrow"><span className="eyebrow-line" /> ОДНО ВРЕМЯ · ОДИН ЭКРАН</div><h1>Побудь со мной <em>рядом.</em></h1><p>Выбирайте видео, нажимайте play и смотрите вместе — даже если между вами километры.</p></section>
      <div className="workspace">
        <section className="theater" aria-label="Плеер">
          <div className="theater-top"><div className="theater-title"><span className="theater-indicator" /> {state.video ? state.video.label : "Место для вашего фильма"}</div><div className="viewers"><Users size={15} /> {online} {online === 1 ? "зритель" : "зрителя"}</div></div>
          <div className={`screen ${state.video ? "has-video" : ""}`}>
            {service === "youtube" ? <div key={state.video?.id} ref={playerHostRef} className="youtube-player" /> : service === "vk" && state.video?.embed ? <iframe key={state.video.embed} src={state.video.embed} title="VK Видео" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> : service === "external" ? <div className="external-screen"><span className="screen-orbit"><ExternalLink size={36} /></span><h2>{state.video?.label} открывается отдельно</h2><p>Фильмы этого сервиса смотрите в его приложении или на сайте. Откройте ссылку каждый у себя и договоритесь о старте в чате.</p><a className="screen-button" href={state.video?.url} target="_blank" rel="noopener noreferrer">Открыть {state.video?.label} <ExternalLink size={16} /></a></div> : <div className="empty-screen"><div className="screen-orbit"><Play size={34} fill="currentColor" /></div><div className="screen-stars">✦ &nbsp; ✦ &nbsp; ✦</div><h2>Ваш сеанс начинается здесь</h2><p>Вставьте ссылку на видео ниже, и оно появится на этом экране.</p></div>}
          </div>
          <div className="theater-controls"><div className="control-left">{service === "youtube" ? <button className="play-button" onClick={togglePlayback} disabled={!playerReady} aria-label={state.playing ? "Пауза" : "Воспроизвести"}>{state.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button> : <span className="play-button inactive"><Play size={17} fill="currentColor" /></span>}<div><strong>{state.video ? service === "youtube" ? (state.playing ? "Смотрим вместе" : "На паузе") : "Видео добавлено" : "Пока ничего не смотрим"}</strong><small>{service === "youtube" ? "Управление синхронизируется" : service === "vk" ? "Плеер VK управляется вручную" : "Добавьте видео для просмотра"}</small></div></div><Volume2 size={17} className="volume-icon" /></div>
          {needsGesture && <div className="notice">Браузер заблокировал автозапуск. Нажмите play у себя, чтобы присоединиться к просмотру.</div>}
          <form className="add-video" onSubmit={addVideo}><div className="add-label"><span className="label-icon"><Link2 size={17} /></span><div><strong>Что будем смотреть?</strong><small>Вставьте ссылку на видео или фильм</small></div></div><div className="input-line"><input value={urlInput} onChange={(e) => { setUrlInput(e.target.value); setUrlError(""); }} placeholder="https://youtube.com/watch?v=..." aria-label="Ссылка на видео" /><button type="submit">Добавить <ArrowRight size={17} /></button></div>{urlError && <p className="input-error">{urlError}</p>}<div className="service-chips"><span><Youtube size={15} /> YouTube</span><span className="chip-vk">VK Видео</span><span>Иви</span><span>Кинопоиск</span></div></form>
        </section>
        <aside className="sidebar"><div className="sidebar-head"><div><div className="eyebrow tiny">ВАША КОМНАТА</div><h2>Вместе веселее <span>✦</span></h2></div><span className="online-badge"><span /> онлайн</span></div>
          <div className="invite-card"><div className="invite-icon"><Heart size={21} fill="currentColor" /></div><div><strong>Пригласи свою половинку</strong><p>Поделись ссылкой, чтобы оказаться в одной комнате.</p></div><button onClick={copyInvite}><Copy size={15} /> {copied ? "Скопировано" : "Копировать ссылку"}</button></div>
          <div className="chat-head"><div><MessageCircle size={18} /><strong>Чатик</strong></div><span>{messages.length} сообщений</span></div>
          <div className="chat-messages">{messages.length === 0 ? <div className="chat-empty"><div className="chat-empty-icon">♡</div><strong>Здесь пока тихо...</strong><p>Напиши что-нибудь милое или обсуди, что посмотреть сегодня.</p></div> : messages.map((message) => <div className={`message ${message.own ? "own" : ""}`} key={message.id}><div className="message-meta">{message.name} <time>{message.time}</time></div><div className="message-bubble">{message.text}</div></div>)}<div ref={messagesEndRef} /></div>
          <div className="chat-compose"><form className="name-form" onSubmit={saveName}><span>Ты здесь как</span><input value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="Твоё имя" maxLength={24} aria-label="Ваше имя" /><button title="Сохранить имя" aria-label="Сохранить имя"><Check size={15} /></button></form><form className="message-form" onSubmit={sendMessage}><input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Напиши сообщение..." maxLength={500} aria-label="Сообщение" /><button aria-label="Отправить сообщение"><Send size={17} /></button></form></div>
        </aside>
      </div>
      {connection === "local" && <div className="setup-note"><Sparkles size={17} /> Локальный просмотр готов. Для связи между устройствами подключите Supabase — шаги в README.</div>}
      {connection === "error" && <div className="setup-note error"><Sparkles size={17} /> Не удалось подключить комнату. Проверьте переменные Supabase и SQL-таблицу.</div>}
      <footer><span><Heart size={13} fill="currentColor" /> Сделано для ваших уютных вечеров</span><span>Выбирайте. Смотрите. Будьте рядом.</span></footer>
    </div>
  </main>;
}
