"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import { notify } from "@/components/ui/toast";
import { cn, formatClock } from "@/lib/utils";
import { coveragePct, joinSpans, type Span } from "@/lib/watch";

/** Lesson progress: the player sends heartbeats and shows the completion rule. */
export type PlayerProgress = {
  lessonId: string;
  startAt: number;
  initialWatchPct: number;
  requiredPct: number;
  completed: boolean;
  nextHref?: string | null;
};

type Props = {
  src: string;
  poster?: string | null;
  title: string;
  /** Called when the signed URL expires; must answer `{ url }`. */
  refreshUrl: string;
  progress: PlayerProgress;
};

const RATES = [1, 1.25, 1.5, 2];
const BEAT_MS = 10_000;
/** record_progress counts no more than this at once; the rest goes in the next send. */
const MAX_DELTA = 120;

const playedSpans = (v: HTMLVideoElement) => Array.from({ length: v.played.length }, (_, i): Span => [v.played.start(i), v.played.end(i)]);

export function VideoPlayer(props: Props) {
  const { poster, title, refreshUrl, progress } = props;
  const { lessonId, startAt, initialWatchPct, requiredPct, nextHref } = progress;
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState(props.src);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [watchPct, setWatchPct] = useState(initialWatchPct);
  const [completed, setCompleted] = useState(progress.completed);
  const [ended, setEnded] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  // Sends that failed in a row, and whether the last one failed because the advisor is signed out.
  const [failures, setFailures] = useState(0);
  const [signedOut, setSignedOut] = useState(false);

  /** Known once the file's details arrive; kept while a renewed link loads, when the element forgets it. */
  const lengthRef = useRef(0);
  /** Played before this file was loaded: on earlier visits (assumed from the start) and before the link was renewed. */
  const playedBefore = useRef<Span[]>([]);
  /** Set while a renewed link loads: where to go on, and how. */
  const resume = useRef<{ at: number; rate: number; play: boolean } | null>(null);
  const playingSince = useRef<number | null>(null);
  const pendingSeconds = useRef(0);
  const completedRef = useRef(progress.completed);
  const inFlight = useRef(false);
  const sendAgain = useRef(false);
  const reachedGoal = useRef(false);
  const renewing = useRef(false);
  const renewedAt = useRef(-Infinity);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const countSeconds = () => {
    if (playingSince.current === null) return;
    pendingSeconds.current += (performance.now() - playingSince.current) / 1000;
    playingSince.current = performance.now();
  };

  const watched = (v: HTMLVideoElement) => coveragePct([...playedBefore.current, ...playedSpans(v)], lengthRef.current, v.ended);

  /** What to send now. It takes the seconds out of the count: a send that fails puts them back. */
  const payload = useCallback(
    (v: HTMLVideoElement) => {
      countSeconds();
      const delta = Math.min(MAX_DELTA, Math.round(pendingSeconds.current));
      pendingSeconds.current = Math.max(0, pendingSeconds.current - delta);
      return {
        lessonId,
        position: Math.floor(resume.current?.at ?? v.currentTime),
        watchPct: Math.round(watched(v) * 100) / 100,
        delta,
      };
    },
    [lessonId],
  );

  const onCompleted = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setCompleted(true);
    notify.success("Lesson complete", {
      description: "Your progress is saved.",
      action: nextHref ? { label: "Next lesson", onClick: () => router.push(nextHref) } : undefined,
    });
    router.refresh();
  }, [nextHref, router]);

  const beat = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !lengthRef.current) return;
    if (inFlight.current) {
      sendAgain.current = true;
      return;
    }
    inFlight.current = true;
    do {
      sendAgain.current = false;
      const body = payload(v);
      let status = 0; // 0: no answer, the connection is down
      try {
        const res = await fetch("/api/progress", { method: "POST", body: JSON.stringify(body), keepalive: true });
        status = res.status;
        if (!res.ok) throw new Error(`Progress not saved: ${status}`);
        const json = (await res.json()) as { watchPct: number; justCompleted: boolean; status: string };
        setFailures(0);
        setWatchPct((w) => Math.max(w, json.watchPct));
        if (json.justCompleted || json.status === "completed") onCompleted();
        // More than one send can carry was waiting.
        if (pendingSeconds.current >= 1) sendAgain.current = true;
      } catch {
        pendingSeconds.current += body.delta;
        setSignedOut(status === 401);
        setFailures((n) => n + 1);
        break;
      }
    } while (sendAgain.current);
    inFlight.current = false;
  }, [payload, onCompleted]);

  // Heartbeat while playing, and until what could not be saved is saved.
  const unsaved = failures > 0;
  useEffect(() => {
    if (!playing && !unsaved) return;
    const t = setInterval(() => void beat(), BEAT_MS);
    return () => clearInterval(t);
  }, [playing, unsaved, beat]);

  // Send when the tab is hidden, when the connection is back and when the page is left.
  useEffect(() => {
    // Kept here: when this page is left by a link the ref is already empty.
    const v = videoRef.current;
    const flush = () => document.visibilityState === "hidden" && void beat();
    const online = () => void beat();
    const leave = () => {
      if (v && lengthRef.current) navigator.sendBeacon("/api/progress", new Blob([JSON.stringify(payload(v))], { type: "text/plain" }));
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("online", online);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [beat, payload]);

  useEffect(() => {
    // Feature-detect after hydration so server and client markup match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPipSupported("pictureInPictureEnabled" in document && document.pictureInPictureEnabled);
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setControlsVisible(false);
    }, 2600);
  }, []);

  const applyMetadata = useCallback(
    (v: HTMLVideoElement) => {
      if (!Number.isFinite(v.duration)) return;
      const renewed = resume.current;
      resume.current = null;
      if (!lengthRef.current) {
        lengthRef.current = v.duration;
        setDuration(v.duration);
        playedBefore.current = [[0, (initialWatchPct / 100) * v.duration]];
        if (startAt > 3 && startAt < v.duration - 5) v.currentTime = startAt;
      } else if (renewed) v.currentTime = renewed.at;
      if (!renewed) return;
      v.playbackRate = renewed.rate;
      if (renewed.play) v.play().catch(() => {}); // Not allowed to start alone: the Play button is there.
    },
    [initialWatchPct, startAt],
  );

  // Metadata can arrive before hydration, in which case onLoadedMetadata never fires.
  useEffect(() => {
    const v = videoRef.current;
    if (v && v.readyState >= 1) applyMetadata(v);
  }, [applyMetadata]);

  /** The link to the file lasts two hours. A new one goes on at the same place and keeps what was watched. */
  const renewSource = useCallback(
    async (play = false) => {
      const v = videoRef.current;
      if (!v || renewing.current) return;
      renewing.current = true;
      // A renewal that did not get to the file's details left its place here.
      const { at, rate } = resume.current ?? { at: v.currentTime, rate: v.playbackRate };
      const wasPlaying = play || !v.paused;
      v.pause();
      try {
        // Asked for a moment ago and it failed as well: the file is the problem, not the link.
        if (!play && performance.now() - renewedAt.current < 60_000) throw new Error("The new link failed too");
        const res = await fetch(refreshUrl);
        if (!res.ok) throw new Error(`No new link: ${res.status}`);
        const { url } = (await res.json()) as { url: string };
        renewedAt.current = performance.now();
        playedBefore.current = joinSpans([...playedBefore.current, ...playedSpans(v)]);
        resume.current = { at, rate, play: wasPlaying };
        setSrc(url);
      } catch {
        notify.error("This video could not be loaded", { description: "Check your internet connection and press Play. If it still does not work, reload the page." });
      } finally {
        renewing.current = false;
      }
    },
    [refreshUrl],
  );

  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.error) void renewSource(true);
    else if (v.paused || v.ended) v.play().catch(() => {}); // A file that fails reports it through onError.
    else v.pause();
  }, [renewSource]);

  const seekBy = (s: number) => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + s));
    showControls();
  };

  const toggleFullscreen = async () => {
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (wrapRef.current?.requestFullscreen) await wrapRef.current.requestFullscreen();
    else v?.webkitEnterFullscreen?.();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const v = videoRef.current;
    if (!v) return;
    if (k === " " || k === "k") {
      e.preventDefault();
      toggle();
    } else if (k === "arrowright" || k === "l") {
      e.preventDefault();
      seekBy(k === "l" ? 10 : 5);
    } else if (k === "arrowleft" || k === "j") {
      e.preventDefault();
      seekBy(k === "j" ? -10 : -5);
    } else if (k === "m") {
      v.muted = !v.muted;
    } else if (k === "f") {
      void toggleFullscreen();
    }
  };


  const pct = duration ? (time / duration) * 100 : 0;
  const needed = Math.max(0, requiredPct - watchPct);

  return (
    <div>
      <div className="xm-theatre">
      <div className="xm-theatre-frame">
      <div
        ref={wrapRef}
        tabIndex={0}
        role="region"
        aria-label={`Video player: ${title}`}
        onKeyDown={onKey}
        onPointerMove={showControls}
        onPointerDown={showControls}
        className={cn(
          "group/player xm-on-dark relative aspect-video w-full overflow-hidden bg-black select-none",
          !controlsVisible && playing && "cursor-none",
        )}
      >
        <video
          ref={videoRef}
          src={src}
          poster={poster ?? undefined}
          playsInline
          preload="metadata"
          className="absolute inset-0 size-full object-contain"
          onClick={toggle}
          onLoadedMetadata={(e) => applyMetadata(e.currentTarget)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setTime(v.currentTime);
            const cov = watched(v);
            setWatchPct((w) => Math.max(w, cov));
            // Once: if this send fails, the heartbeat tries again.
            if (!completedRef.current && !reachedGoal.current && cov >= requiredPct) {
              reachedGoal.current = true;
              void beat();
            }
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.buffered.length) setBuffered((v.buffered.end(v.buffered.length - 1) / (v.duration || 1)) * 100);
          }}
          onPlay={() => {
            setStarted(true);
            setPlaying(true);
            setEnded(false);
            playingSince.current = performance.now();
            showControls();
          }}
          onPause={() => {
            countSeconds();
            playingSince.current = null;
            setPlaying(false);
            setControlsVisible(true);
            void beat();
          }}
          onEnded={() => {
            setEnded(true);
            void beat();
          }}
          onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
          onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          onError={() => void renewSource()}
        />

        {/* Veil under the controls (branding: inset stone veil, never a flat black scrim) */}
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 shadow-media transition-opacity duration-200 ease-standard",
            controlsVisible || !playing ? "opacity-100" : "opacity-0",
          )}
        />

        {/* Centre play / replay */}
        {!playing ? (
          <button
            type="button"
            onClick={() => {
              if (ended && videoRef.current) videoRef.current.currentTime = 0;
              toggle();
            }}
            aria-label={ended ? "Replay" : started ? "Play" : `Play ${title}`}
            className="absolute top-1/2 left-1/2 grid size-[72px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-pill bg-primary text-white shadow-raised transition-[background-color,transform] duration-120 ease-standard hover:bg-primary-hover active:translate-y-[calc(-50%+1px)] md:size-20"
          >
            {ended ? <RotateCcw aria-hidden className="size-8 stroke-[2]" /> : <Play aria-hidden className="ml-1 size-8 fill-current stroke-[1.5]" />}
          </button>
        ) : null}

        {!started && startAt > 3 ? (
          <p className="absolute top-4 left-4 rounded-md bg-inverse px-3 py-1.5 font-ui text-[15px] font-semibold text-cloudy">
            Resumes at {formatClock(startAt)}
          </p>
        ) : null}

        {/* Controls */}
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 px-3 pt-6 pb-2 transition-opacity duration-200 ease-standard md:px-4 md:pb-3",
            controlsVisible || !playing ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <Scrubber
            value={pct}
            buffered={buffered}
            watched={duration ? Math.min(100, watchPct) : 0}
            duration={duration}
            onSeek={(p) => {
              const v = videoRef.current;
              if (v && duration) v.currentTime = (p / 100) * duration;
            }}
          />
          <div className="flex items-center gap-1 text-cloudy">
            <CtrlButton label={playing ? "Pause" : "Play"} onClick={toggle}>
              {playing ? <Pause aria-hidden className="fill-current" /> : <Play aria-hidden className="fill-current" />}
            </CtrlButton>
            <CtrlButton label={muted ? "Unmute" : "Mute"} onClick={() => videoRef.current && (videoRef.current.muted = !muted)}>
              {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
            </CtrlButton>
            <span className="ml-1 font-ui text-[15px] font-semibold tabular-nums">
              {formatClock(time)} <span className="text-cloudy/70">/ {formatClock(duration)}</span>
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => {
                const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
                if (videoRef.current) videoRef.current.playbackRate = next;
              }}
              aria-label={`Playback speed ${rate}x`}
              className="h-11 min-w-12 rounded-md px-2 font-ui text-[15px] font-semibold transition-colors duration-120 hover:bg-white/15"
            >
              {rate}x
            </button>
            {pipSupported ? (
              <CtrlButton
                label="Picture in picture"
                className="hidden md:grid"
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  if (document.pictureInPictureElement) void document.exitPictureInPicture();
                  else void v.requestPictureInPicture?.();
                }}
              >
                <PictureInPicture2 aria-hidden />
              </CtrlButton>
            ) : null}
            <CtrlButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={() => void toggleFullscreen()}>
              {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
            </CtrlButton>
          </div>
        </div>
      </div>
      </div>
      </div>

      {failures >= 2 ? <NotSaved signedOut={signedOut} /> : null}

      {/* Completion rule */}
      <div className="mx-auto mt-4 flex w-full max-w-[900px] items-center gap-3 px-4 md:px-8" aria-live="polite">
        {completed ? (
          <p className="flex items-center gap-2 font-ui text-[15px] font-semibold text-success">
            <span className="grid size-5 place-items-center rounded-pill bg-olive text-white">
              <Check aria-hidden className="size-3.5 stroke-[3]" />
            </span>
            Lesson complete
          </p>
        ) : (
          <>
            <div className="h-1.5 w-28 overflow-hidden rounded-pill bg-black/10" aria-hidden>
              <div className="h-full rounded-pill bg-primary transition-[width] duration-[340ms] ease-standard" style={{ width: `${Math.min(100, (watchPct / requiredPct) * 100)}%` }} />
            </div>
            <p className="text-[15px] text-muted">
              Watched {Math.floor(watchPct)}% · watch {requiredPct}% to complete
              {needed > 0 && duration ? ` (${formatClock((needed / 100) * duration)} to go)` : ""}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** Calm and in place, not a message that leaves: it stays until saving works again. */
function NotSaved({ signedOut }: { signedOut: boolean }) {
  const here = usePathname();
  return (
    <div role="alert" className="mx-auto mt-4 w-full max-w-[900px] px-4 md:px-8">
      <div className="flex items-start gap-3 rounded-lg bg-card p-4 shadow-card">
        <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-pill bg-toucan text-black">
          <TriangleAlert className="size-4 stroke-[2]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-ui text-[16px] font-semibold text-ink">Your progress is not being saved</p>
          <p className="mt-0.5 text-[15px] text-body">
            {signedOut
              ? "You are signed out. Sign in again in a new tab, then come back to this page. We will save what you watched."
              : "Check your internet connection and keep this page open. We will save what you watched as soon as it works again."}
          </p>
          {signedOut ? (
            <a href={`/login?next=${encodeURIComponent(here)}`} target="_blank" rel="noopener" className="xm-link inline-flex min-h-11 items-center font-ui text-[15px] font-semibold">
              Sign in again
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function CtrlButton({
  label,
  onClick,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid size-11 place-items-center rounded-md transition-colors duration-120 ease-standard hover:bg-white/15 [&_svg]:size-5 [&_svg]:stroke-[1.75]",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Scrubber({
  value,
  buffered,
  watched,
  duration,
  onSeek,
}: {
  value: number;
  buffered: number;
  watched: number;
  duration: number;
  onSeek: (pct: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const pctAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={-1}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round((value / 100) * duration)}
      aria-valuetext={`${formatClock((value / 100) * duration)} of ${formatClock(duration)}`}
      className="group/scrub relative -mt-6 flex h-11 cursor-pointer items-center touch-none"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        setDragging(true);
        onSeek(pctAt(e.clientX));
      }}
      onPointerMove={(e) => {
        setHover(pctAt(e.clientX));
        if (dragging) onSeek(pctAt(e.clientX));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerLeave={() => setHover(null)}
    >
      <div className="relative h-1 w-full overflow-hidden rounded-pill bg-white/25 transition-[height] duration-120 group-hover/scrub:h-1.5">
        <div className="absolute inset-y-0 left-0 bg-white/35" style={{ width: `${buffered}%` }} />
        <div className="absolute inset-y-0 left-0 bg-white/55" style={{ width: `${watched}%` }} />
        <div className="absolute inset-y-0 left-0 bg-toucan" style={{ width: `${value}%` }} />
      </div>
      <div
        className="absolute size-3.5 -translate-x-1/2 rounded-pill bg-toucan shadow-sticker transition-transform duration-120 group-hover/scrub:scale-110"
        style={{ left: `${value}%` }}
      />
      {hover !== null && duration ? (
        <span
          className="absolute -top-5 -translate-x-1/2 rounded-md bg-inverse px-2 py-1 font-ui text-[15px] font-semibold text-cloudy tabular-nums"
          style={{ left: `${hover}%` }}
        >
          {formatClock((hover / 100) * duration)}
        </span>
      ) : null}
    </div>
  );
}
