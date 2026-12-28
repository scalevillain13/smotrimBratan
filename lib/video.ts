export type Video = { service: "youtube" | "vk" | "external"; url: string; embed?: string; id?: string; label: string };

export function parseVideo(input: string): Video | null {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (["youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
    let id = host === "youtu.be" ? url.pathname.slice(1).split("/")[0] : url.searchParams.get("v") || "";
    if (!id && /^\/(embed|shorts|live)\//.test(url.pathname)) id = url.pathname.split("/")[2] || "";
    if (!/^[\w-]{11}$/.test(id)) return null;
    return { service: "youtube", url: `https://www.youtube.com/watch?v=${id}`, id, label: "YouTube" };
  }
  if (["vk.com", "m.vk.com", "vkvideo.ru"].includes(host)) {
    const match = url.pathname.match(/^\/video(-?\d+)_(\d+)/);
    const oid = url.searchParams.get("oid") || match?.[1];
    const id = url.searchParams.get("id") || match?.[2];
    if (!oid || !id || !/^-?\d+$/.test(oid) || !/^\d+$/.test(id)) return null;
    const hash = url.searchParams.get("hash");
    const embed = new URL("https://vkvideo.ru/video_ext.php");
    embed.searchParams.set("oid", oid); embed.searchParams.set("id", id);
    if (hash && /^[\w-]+$/.test(hash)) embed.searchParams.set("hash", hash);
    return { service: "vk", url: url.toString(), embed: embed.toString(), label: "VK Видео" };
  }
  if (["ivi.ru", "www.ivi.ru", "kinopoisk.ru", "hd.kinopoisk.ru"].includes(host)) {
    return { service: "external", url: url.toString(), label: host.includes("kinopoisk") ? "Кинопоиск" : "Иви" };
  }
  return null;
}
