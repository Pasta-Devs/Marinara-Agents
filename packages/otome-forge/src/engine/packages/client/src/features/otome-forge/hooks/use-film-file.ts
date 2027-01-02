// Otome Hearth: #3214, a film loaded whole before it plays. Streamed, it starts on its first seconds and then stands
// still for as long as the connection is slower than the clip, which a story never recovers from: a home server's
// upload, or a phone on the move, is. So the reader fetches the file as its scene opens, lines before the moment, and
// plays it from memory.
import { useEffect, useState } from "react";

/** What a <video> can play of the film at `url` without waiting, or null while it loads (or without a film). */
export function useFilmFile(url: string | null): string | null {
  const [file, setFile] = useState<{ url: string; src: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    const leaving = new AbortController();
    let memory: string | null = null;
    void fetch(url, { signal: leaving.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
      })
      .then((film) => (leaving.signal.aborted ? null : (memory = URL.createObjectURL(film))))
      .catch((error: unknown) => {
        if (leaving.signal.aborted) return null;
        // The player streams it then, and says so itself when the file cannot be had at all.
        console.warn("Otome Hearth could not load a film ahead", error);
        return url;
      })
      .then((src) => src && setFile({ url, src }));
    return () => {
      leaving.abort();
      if (!memory) return;
      URL.revokeObjectURL(memory);
      // A rewrite taken back shows the same film again, which is loaded anew.
      setFile(null);
    };
  }, [url]);
  return file && file.url === url ? file.src : null;
}
