import { Music2, Pause, Play, SkipBack, SkipForward, Speaker, Volume2, VolumeX } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import {
  fetchPlaybackState,
  fetchPlayers,
  fetchVolume,
  nextTrack,
  playPause,
  previousTrack,
  seek,
  selectPlayer,
  setVolume,
  subscribeProgress,
  subscribeTrack,
  type Player,
} from "../../services/music";
import { tintFromCover } from "../../services/coverColor";
import { useSettings } from "../../stores/settings";
import { useUiStore } from "../../stores/ui";
import { useMusicStore } from "../../stores/music";
import { IconButton } from "../common/IconButton";
import { Pop, SlidePanel, SPRING } from "../common/Motion";

/** New track in from the side you skipped toward, old one out the other way. */
const SLIDE = {
  enter: (direction: number) => ({ x: `${direction * 100}%` }),
  rest: { x: 0 },
  leave: (direction: number) => ({ x: `${direction * -100}%` }),
};

/** Playing and idle push each other up through the card. */
const CARD = {
  initial: { y: "100%" },
  animate: { y: 0, transition: SPRING },
  exit: { y: "-100%", transition: { duration: 0.12, ease: "easeIn" } },
} as const;

export function MusicCard() {
  const track = useMusicStore((s) => s.track);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const positionSeconds = useMusicStore((s) => s.positionSeconds);
  const durationSeconds = useMusicStore((s) => s.durationSeconds);
  const positionUpdatedAt = useMusicStore((s) => s.positionUpdatedAt);
  const [, setTick] = useState(0);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const artworkUrl = track?.artworkUrl ?? null;

  useEffect(() => {
    setArtworkFailed(false);
  }, [artworkUrl]);

  useEffect(() => {
    let cancelled = false;
    const unsubs: Array<() => void> = [];

    fetchPlaybackState().then((state) => {
      if (!cancelled) useMusicStore.getState().applyPlaybackState(state);
    });

    subscribeTrack((event) => useMusicStore.getState().applyTrackEvent(event)).then(
      (unlisten) => {
        if (cancelled) unlisten();
        else unsubs.push(unlisten);
      },
    );
    subscribeProgress((event) =>
      useMusicStore.getState().applyProgressEvent(event),
    ).then((unlisten) => {
      if (cancelled) unlisten();
      else unsubs.push(unlisten);
    });

    const timer = window.setInterval(() => setTick((t) => t + 1), 500);

    return () => {
      cancelled = true;
      unsubs.forEach((unlisten) => unlisten());
      window.clearInterval(timer);
    };
  }, []);

  const hasTrack = track !== null;
  const canSeek = useMusicStore((s) => s.canSeek);
  const [dragged, setDragged] = useState<number | null>(null);
  const played =
    isPlaying && positionSeconds !== null && positionUpdatedAt !== null
      ? Math.min(
          positionSeconds + (Date.now() - positionUpdatedAt) / 1000,
          durationSeconds ?? positionSeconds,
        )
      : positionSeconds;

  const elapsed = dragged ?? played;
  const commitSeek = () => {
    if (dragged === null) return;
    useMusicStore.getState().applyProgressEvent({ positionSeconds: dragged, isPlaying });
    setDragged(null);
    seek(dragged).catch(() =>
      // Refused: go back to where the player really is.
      fetchPlaybackState().then(useMusicStore.getState().applyPlaybackState),
    );
  };

  const cover = artworkUrl && !artworkFailed ? artworkUrl : null;
  const showProgress = hasTrack && (durationSeconds ?? 0) > 0 && elapsed !== null;
  const percent = showProgress
    ? Math.min(100, Math.max(0, (elapsed / (durationSeconds ?? 1)) * 100))
    : 0;

  // Smooth between ticks, but stuck to the pointer while dragging.
  const glide =
    dragged === null
      ? "motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-linear"
      : "";

  const direction = useRef(1);
  const trackKey = `${track?.title}|${track?.artist}`;
  useEffect(() => {
    // Songs that end on their own move forward.
    direction.current = 1;
  }, [trackKey]);

  const coverColors = useSettings((s) => s.settings?.coverColors ?? false);
  useEffect(() => void tintFromCover(coverColors ? cover : null), [cover, coverColors]);

  const windowOpen = useUiStore((s) => s.windowOpen);
  const [players, setPlayers] = useState<Player[]>([]);
  useEffect(() => {
    if (!windowOpen) return;
    let active = true;
    fetchPlayers().then((next) => { if (active) setPlayers(next); }, () => undefined);
    return () => { active = false; };
  }, [windowOpen, trackKey]);
  const activeIndex = players.findIndex((player) => player.active);
  const nextPlayer = players.length > 1 ? players[(activeIndex + 1) % players.length] : null;

  const [volume, setLevel] = useState<number | null>(null);
  const toggleVolume = () => {
    if (volume !== null) return setLevel(null);
    fetchVolume().then(setLevel, () => undefined);
  };

  const slide = {
    custom: direction.current,
    variants: SLIDE,
    initial: "enter",
    animate: "rest",
    exit: "leave",
    transition: SPRING,
  };

  return (
    <section
      aria-label="Now playing"
      className="relative isolate h-[148px] shrink-0 short:h-[112px] overflow-hidden rounded-card bg-elevated"
    >
      {/* The room takes its color from the cover. */}
      <AnimatePresence initial={false} custom={direction.current}>
        {cover && (
          <motion.img
            key={cover}
            src={cover}
            alt=""
            className="absolute -inset-10 -z-10 h-[calc(100%+5rem)] w-[calc(100%+5rem)] max-w-none object-cover blur-2xl brightness-75 saturate-150"
            {...slide}
          />
        )}
      </AnimatePresence>
      {/* Keeps text readable over white covers. */}
      {cover && <div className="absolute inset-0 -z-10 bg-surface/50" />}

      <AnimatePresence mode="wait" initial={false}>
        {hasTrack ? (
          <motion.div
            key="track"
            {...CARD}
            className="flex h-full flex-col justify-between p-3.5 short:p-2.5"
          >
            <div className="flex items-center gap-3.5">
              <motion.div
                animate={{ scale: isPlaying ? 1 : 0.92 }}
                transition={SPRING}
                className="relative size-[84px] shrink-0 short:size-[68px] overflow-hidden rounded-control bg-ink/10 shadow-[0_6px_18px_rgb(12_7_18/0.45)]"
              >
                <AnimatePresence initial={false} custom={direction.current}>
                  <motion.div
                    key={cover ?? "none"}
                    {...slide}
                    className="absolute inset-0 flex items-center justify-center"
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt=""
                        className="size-full object-cover"
                        onError={() => setArtworkFailed(true)}
                      />
                    ) : (
                      <Music2 size={28} strokeWidth={1.5} />
                    )}
                  </motion.div>
                </AnimatePresence>
              </motion.div>

              <div className="min-w-0 flex-1">
                <div className="relative overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false} custom={direction.current}>
                    <motion.div key={trackKey} {...slide} className="w-full">
                      <p className="truncate font-display text-xl leading-tight short:text-base short:leading-tight font-semibold" title={track.title}>
                        {track.title || "Untitled"}
                      </p>
                      <p className="truncate text-[13px] text-ink/85 short:text-xs">
                        {track.artist || "Unknown artist"}
                      </p>
                    </motion.div>
                  </AnimatePresence>
                </div>
                <div className="mt-1.5 -ml-2 flex h-8 short:mt-0 items-center">
                  {/* Padding leaves room for focus rings inside the clip. */}
                  <div className="-mx-1 min-w-0 flex-1 overflow-x-clip px-1">
                  <AnimatePresence mode="wait" initial={false}>
                    {volume === null ? (
                      <SlidePanel key="controls" from="left" className="flex h-8 items-center">
                        <IconButton
                          label="Previous track"
                          className="text-ink hover:bg-ink/15"
                          onClick={() => {
                            direction.current = -1;
                            void previousTrack();
                          }}
                        >
                          <SkipBack size={17} fill="currentColor" />
                        </IconButton>
                        <IconButton
                          label={isPlaying ? "Pause" : "Play"}
                          className="text-ink hover:bg-ink/15"
                          onClick={() => void playPause()}
                        >
                          <Pop id={isPlaying ? "pause" : "play"}>
                            {isPlaying ? (
                              <Pause size={20} fill="currentColor" strokeWidth={1} />
                            ) : (
                              <Play size={20} fill="currentColor" />
                            )}
                          </Pop>
                        </IconButton>
                        <IconButton
                          label="Next track"
                          className="text-ink hover:bg-ink/15"
                          onClick={() => {
                            direction.current = 1;
                            void nextTrack();
                          }}
                        >
                          <SkipForward size={17} fill="currentColor" />
                        </IconButton>
                        {nextPlayer && (
                          <IconButton
                            label={`Switch to ${nextPlayer.name}`}
                            className="ml-auto text-ink hover:bg-ink/15"
                            onClick={() => {
                              void selectPlayer(nextPlayer.id).then(() =>
                                setPlayers((all) => all.map((p) => ({ ...p, active: p.id === nextPlayer.id }))),
                              );
                            }}
                          >
                            <Speaker size={16} />
                          </IconButton>
                        )}
                      </SlidePanel>
                    ) : (
                      <SlidePanel key="volume" from="right" className="flex h-8 items-center px-2">
                        <input
                          type="range"
                          autoFocus
                          aria-label="Volume"
                          min={0}
                          max={100}
                          value={Math.round(volume * 100)}
                          onChange={(event) => {
                            const level = Number(event.target.value) / 100;
                            setLevel(level);
                            void setVolume(level).catch(() => undefined);
                          }}
                          onKeyDown={(event) => { if (event.key === "Escape") setLevel(null); }}
                          className="h-1 min-w-0 flex-1 cursor-pointer accent-orb"
                        />
                      </SlidePanel>
                    )}
                  </AnimatePresence>
                  </div>
                  <IconButton
                    label={volume === null ? "Volume" : "Close volume"}
                    aria-expanded={volume !== null}
                    className="text-ink hover:bg-ink/15"
                    onClick={toggleVolume}
                  >
                    {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
                  </IconButton>
                </div>
              </div>
            </div>

            {showProgress && (
              <div className="flex items-center gap-2.5 text-xs font-medium tabular-nums">
                <span>{formatTime(elapsed)}</span>
                <div
                  className="relative h-3 flex-1 rounded-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-orb"
                >
                  <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-ink/25">
                    <div
                      className={`h-full origin-left bg-ink/80 ${glide}`}
                      style={{ transform: `scaleX(${percent / 100})` }}
                    />
                  </div>
                  {/* Full-width carrier, so the orb moves by transform alone. */}
                  <div
                    className={`absolute inset-y-0 right-3 left-0 ${glide}`}
                    style={{ transform: `translateX(${percent}%)` }}
                  >
                    <span className="block size-3 rounded-full bg-orb shadow-[0_0_10px_2px_rgb(255_246_214/0.5)]" />
                  </div>
                  {/* The real control: invisible, over the drawn bar. */}
                  <input
                    type="range"
                    aria-label="Track position"
                    aria-valuetext={`${formatTime(elapsed)} of ${formatTime(durationSeconds ?? 0)}`}
                    disabled={!canSeek}
                    min={0}
                    max={Math.floor(durationSeconds ?? 0)}
                    value={Math.floor(elapsed)}
                    onChange={(event) => setDragged(Number(event.target.value))}
                    onPointerUp={commitSeek}
                    onKeyUp={commitSeek}
                    onBlur={commitSeek}
                    className="absolute -inset-y-1.5 left-0 w-full opacity-0 enabled:cursor-pointer"
                  />
                </div>
                <span>{formatTime(durationSeconds ?? 0)}</span>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="idle"
            {...CARD}
            className="flex h-full items-center gap-3.5 p-3.5 short:p-2.5"
          >
            <div className="flex size-[84px] shrink-0 short:size-[68px] items-center justify-center rounded-control bg-raised text-ink-muted">
              <Music2 size={28} strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-display text-xl leading-tight font-semibold">Nothing playing</p>
              <p className="mt-0.5 text-[13px] text-ink-secondary">
                Start a song and it shows up here
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}
