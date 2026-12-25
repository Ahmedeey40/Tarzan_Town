"use client";
import { useState } from "react";
import { Play } from "lucide-react";

/** YouTube videos load only after a press, so the page stays fast. */
export default function VideoGrid({ videos }: { videos: { id: string; youtube_id: string; title: string; kind: string }[] }) {
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {videos.map((video) => {
        const short = video.kind === "short";
        return (
          <figure key={video.id} className="card overflow-hidden">
            <div className={`relative ${short ? "aspect-[9/16]" : "aspect-video"} bg-surface`}>
              {playing === video.id ? (
                <iframe
                  className="absolute inset-0 h-full w-full"
                  src={`https://www.youtube-nocookie.com/embed/${video.youtube_id}?autoplay=1&rel=0`}
                  title={video.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <button type="button" onClick={() => setPlaying(video.id)} className="group absolute inset-0" aria-label={video.title}>
                  <img src={`https://i.ytimg.com/vi/${video.youtube_id}/${short ? "oar2" : "hqdefault"}.jpg`} onError={(event) => {
                    // Try the normal picture once, then give up (no endless retry).
                    const img = event.currentTarget;
                    if (img.dataset.fallback) { img.style.visibility = "hidden"; return; }
                    img.dataset.fallback = "1";
                    img.src = `https://i.ytimg.com/vi/${video.youtube_id}/hqdefault.jpg`;
                  }} alt="" loading="lazy" className="h-full w-full object-cover opacity-90 transition group-hover:opacity-100" />
                  <span className="absolute inset-0 flex items-center justify-center"><span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-primary-500/90 text-white shadow-glow transition group-hover:scale-110"><Play size={26} fill="currentColor" /></span></span>
                </button>
              )}
            </div>
            <figcaption className="p-4 text-sm font-medium text-white">{video.title}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
