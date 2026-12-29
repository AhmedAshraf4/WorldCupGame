"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { UserBadge } from "@/components/BadgeGrid";
import { RecapMusic } from "./RecapMusic";
import styles from "./recap.module.css";

type Player = { id: string; name: string; points: number; rank: number };
type Snapshot = { phase: string; label: string; players: Player[] };
type MatchHighlight = {
  id: string;
  team_a: string;
  team_b: string;
  flag_a: string | null;
  flag_b: string | null;
  phase: string;
  points: number;
};

export type RecapData = {
  player: { id: string; name: string; avatar_url: string | null };
  total_points: number;
  predictions: { correct: number; incorrect: number; partial: number };
  underdogs: { taken: number; correct: number; match_picks: number };
  wildcards: { taken: number; correct: number; points: number };
  best_match: MatchHighlight | null;
  worst_match: MatchHighlight | null;
  badges: UserBadge[];
  history: Snapshot[];
  rank: number | null;
  best_rank: number | null;
  player_count: number;
  rival:
    | (Player & {
        avatar_url: string | null;
        closest_phases: number;
        phase_count: number;
        average_gap: number;
        final_gap: number;
      })
    | null;
  best_phase: { name: string; points: number } | null;
  complete: boolean;
};

const PHASE_DURATION = 2500;
const PHASE_SHORT: Record<string, string> = {
  GROUP_1: "MD1",
  GROUP_2: "MD2",
  GROUP: "GS",
  ROUND_OF_32: "R32",
  ROUND_OF_16: "R16",
  QUARTER_FINAL: "QF",
  SEMI_FINAL: "SF",
  FINAL: "FIN",
};
const SLIDES = [
  { id: "cover", theme: "lime", label: "Kickoff", duration: 6500 },
  { id: "points", theme: "blue", label: "Points", duration: 7000 },
  {
    id: "accuracy",
    theme: "paper",
    label: "Prediction record",
    duration: 8500,
  },
  { id: "underdogs", theme: "orange", label: "Underdogs", duration: 8000 },
  { id: "wildcards", theme: "purple", label: "Wildcards", duration: 8000 },
  { id: "best", theme: "lime", label: "Best match", duration: 7000 },
  { id: "worst", theme: "red", label: "Worst match", duration: 7000 },
  { id: "badges", theme: "paper", label: "Badges", duration: 8500 },
  { id: "race", theme: "dark", label: "Rank journey", duration: 8000 },
  { id: "rival", theme: "orange", label: "Biggest rival", duration: 8500 },
  { id: "summary", theme: "lime", label: "Final recap", duration: 8000 },
] as const;

const lastSlide = SLIDES.length - 1;
const number = (value: number) => value.toLocaleString("en-US");
const signed = (value: number) => `${value > 0 ? "+" : ""}${number(value)}`;
const percentage = (wins: number, total: number) =>
  total ? Math.round((wins / total) * 100) : 0;

function subscribeMotion(listener: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
function subscribeVisibility(listener: () => void) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
const serverFalse = () => false;

function Avatar({
  name,
  url,
  className = "",
}: {
  name: string;
  url?: string | null;
  className?: string;
}) {
  return (
    <span className={`${styles.avatar} ${className}`} aria-label={name}>
      <span aria-hidden="true">
        {name.trim().slice(0, 2).toUpperCase() || "?"}
      </span>
      {url && (
        <img
          src={url}
          alt=""
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      )}
    </span>
  );
}

function Headline({
  kicker,
  children,
}: {
  kicker: string;
  children: ReactNode;
}) {
  return (
    <header className={styles.headline}>
      <p className={styles.kicker}>{kicker}</p>
      <h1>{children}</h1>
    </header>
  );
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className={styles.stat}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function MatchCard({
  match,
  worst,
}: {
  match: MatchHighlight | null;
  worst: boolean;
}) {
  const title = !match
    ? "Still waiting on a result."
    : worst
      ? match.points < 0
        ? "Fumble of the tournament."
        : match.points === 0
          ? "A game to forget."
          : "Even your worst paid off."
      : match.points > 0
        ? "Absolute cinema."
        : "Your highest-scoring game.";
  return (
    <>
      <Headline kicker={worst ? "The lowlight" : "Match of the tournament"}>
        {title}
      </Headline>
      {match ? (
        <>
          <div className={styles.matchTicket}>
            <span className={styles.ticketLabel}>{match.phase}</span>
            <div className={styles.teams}>
              <div>
                {match.flag_a && <img src={match.flag_a} alt="" />}
                <strong>{match.team_a}</strong>
              </div>
              <span>VS</span>
              <div>
                {match.flag_b && <img src={match.flag_b} alt="" />}
                <strong>{match.team_b}</strong>
              </div>
            </div>
            <div className={styles.ticketScore}>
              <strong>{signed(match.points)}</strong>
              <span>NET POINTS</span>
            </div>
          </div>
          <p className={styles.caption}>
            {worst
              ? match.points < 0
                ? "That one hurt. Straight out of your points tally."
                : match.points === 0
                  ? "Zero points. At least it didn't cost you any."
                  : "A positive return, even on your lowest-scoring pick."
              : "Your biggest return from a single match, including any wildcard."}
          </p>
        </>
      ) : (
        <p className={styles.caption}>
          Once your match picks have settled, your{" "}
          {worst ? "lowlight" : "highlight"} goes here.
        </p>
      )}
    </>
  );
}

function RankRace({
  data,
  phaseIndex,
  onPhase,
}: {
  data: RecapData;
  phaseIndex: number;
  onPhase: (index: number) => void;
}) {
  if (!data.history.length)
    return (
      <>
        <Headline kicker="The race">The standings are waiting.</Headline>
        <p className={styles.caption}>
          Your rankings will show up as results are scored.
        </p>
      </>
    );

  const snapshot = data.history[phaseIndex];
  const own = snapshot.players.find((player) => player.id === data.player.id)!;
  const final = data.history[data.history.length - 1];
  // Keep a fixed field of competitors so their lanes can animate across rounds.
  const comparisonIds = new Set<string>([data.player.id]);
  if (data.rival) comparisonIds.add(data.rival.id);
  for (const player of [
    data.history[0].players[0],
    final.players[0],
    ...final.players,
  ]) {
    if (comparisonIds.size >= 5) break;
    if (player) comparisonIds.add(player.id);
  }
  const compared = snapshot.players.filter((player) =>
    comparisonIds.has(player.id),
  );
  const scale = Math.max(
    1,
    ...compared.map((player) => Math.abs(player.points)),
  );
  const previous = data.history[phaseIndex - 1]?.players.find(
    (player) => player.id === own.id,
  );
  const movement = previous ? previous.rank - own.rank : 0;

  return (
    <div className={styles.raceSlide}>
      <Headline kicker="The race">The table in motion.</Headline>
      <div className={styles.raceHeading}>
        <div>
          <p className={styles.kicker}>{snapshot.label}</p>
          <strong>#{own.rank}</strong>
          <span> / {data.player_count}</span>
        </div>
        <span className={styles.movement}>
          {movement > 0
            ? `↑ ${movement} places`
            : movement < 0
              ? `↓ ${-movement} places`
              : `${signed(own.points)} pts`}
        </span>
      </div>
      <div
        className={styles.raceRows}
        style={{ "--rows": compared.length } as CSSProperties}
      >
        {[...compared]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((player) => {
            const lane = compared.findIndex((other) => other.id === player.id);
            const isOwn = player.id === own.id;
            return (
              <div
                key={player.id}
                className={`${styles.raceRow} ${isOwn ? styles.ownRow : ""}`}
                style={{ "--lane": lane } as CSSProperties}
              >
                <span className={styles.rowRank}>#{player.rank}</span>
                <div className={styles.rowLabel}>
                  <span>{isOwn ? "You" : player.name}</span>
                  <div className={styles.rowTrack}>
                    <div
                      className={styles.rowBar}
                      style={{
                        width: `${(Math.abs(player.points) / scale) * 100}%`,
                        ...(player.points < 0 ? { background: "#ff746e" } : {}),
                      }}
                    />
                  </div>
                </div>
                <strong>{number(player.points)}</strong>
              </div>
            );
          })}
      </div>
      <div className={styles.phaseStrip} aria-label="Tournament phases">
        {data.history.map((phase, index) => {
          const rank = phase.players.find(
            (player) => player.id === own.id,
          )?.rank;
          return (
            <button
              key={phase.phase}
              type="button"
              aria-label={`${phase.label}, rank ${rank}`}
              aria-pressed={index === phaseIndex}
              onClick={() => onPhase(index)}
            >
              <span>{PHASE_SHORT[phase.phase] || phase.phase}</span>
              <strong>#{rank}</strong>
            </button>
          );
        })}
      </div>
      <p className={styles.raceNote}>
        Global ranks at each phase · ties follow the scoreboard order. Tap a
        phase to replay it.
      </p>
    </div>
  );
}

function SlideContent({
  data,
  slide,
  elapsed,
  playing,
  onPhase,
  onReplay,
}: {
  data: RecapData;
  slide: (typeof SLIDES)[number]["id"];
  elapsed: number;
  playing: boolean;
  onPhase: (index: number) => void;
  onReplay: () => void;
}) {
  const picks = data.predictions.correct + data.predictions.incorrect;
  const accuracy = percentage(data.predictions.correct, picks);
  const underdogs = data.underdogs;
  const wildcards = data.wildcards;
  const countUp = playing
    ? Math.round(
        data.total_points * (1 - Math.pow(1 - Math.min(1, elapsed / 1300), 3)),
      )
    : data.total_points;

  switch (slide) {
    case "cover":
      return (
        <div className={styles.cover}>
          <p className={styles.kicker}>
            The World Cup Game · {data.complete ? "Year in review" : "So far"}
          </p>
          <div className={styles.coverTitle} aria-label="Your 2026 recap">
            <span>YOUR</span>
            <strong>26</strong>
            <span>RECAP.</span>
          </div>
          <div className={styles.coverPlayer}>
            <Avatar name={data.player.name} url={data.player.avatar_url} />
            <div>
              <span>Made for</span>
              <strong>{data.player.name}</strong>
            </div>
          </div>
          <p className={styles.caption}>
            The big calls. The bad calls. All the receipts.
          </p>
        </div>
      );
    case "points":
      return (
        <>
          <Headline kicker="The points tally">
            You put numbers on the board.
          </Headline>
          <div
            className={styles.pointBall}
            aria-label={`${data.total_points} net points`}
          >
            <strong>{number(countUp)}</strong>
            <span>NET POINTS</span>
          </div>
          {data.best_phase && (
            <div className={styles.stamp}>
              <span>
                {data.best_phase.points > 0
                  ? "Peak form"
                  : "Highest-scoring phase"}{" "}
                / {data.best_phase.name}
              </span>
              <strong>{signed(data.best_phase.points)} pts</strong>
            </div>
          )}
          <p className={styles.caption}>
            Every bonus, every penalty, all added up.
          </p>
        </>
      );
    case "accuracy":
      return (
        <>
          <Headline kicker="The prediction record">
            {!picks
              ? "No settled picks yet."
              : accuracy >= 70
                ? "Somebody knows ball."
                : accuracy >= 50
                  ? "You called it."
                  : "Football had other plans."}
          </Headline>
          <div className={styles.accuracy}>
            <strong>{picks ? `${accuracy}%` : "—"}</strong>
            <span>HIT RATE</span>
          </div>
          <div
            className={styles.meter}
            aria-label={`${accuracy}% scoring predictions`}
          >
            <span style={{ width: `${accuracy}%` }} />
          </div>
          <div className={styles.statPair}>
            <Stat
              value={number(data.predictions.correct)}
              label="Correct / scoring"
            />
            <Stat
              value={number(data.predictions.incorrect)}
              label="Incorrect"
            />
          </div>
          <p className={styles.caption}>
            {picks
              ? `${number(picks)} settled match, standing and champion picks. ${data.predictions.partial ? `Includes ${data.predictions.partial} partial-credit standings.` : "Wildcards counted separately."}`
              : "Your accuracy becomes available when predictions settle."}
          </p>
        </>
      );
    case "underdogs": {
      const safe =
        underdogs.match_picks > 0 &&
        underdogs.taken / underdogs.match_picks <= 0.15;
      return (
        <>
          <Headline kicker="Against the odds">
            {!underdogs.match_picks
              ? "Waiting for the upsets."
              : safe
                ? "You played it safe."
                : underdogs.correct > underdogs.taken / 2
                  ? "Upset merchant."
                  : "Risk was your middle name."}
          </Headline>
          <div className={styles.riskGraphic}>
            <span>
              UNDERDOG
              <br />
              PICKS
            </span>
            <strong>{number(underdogs.taken)}</strong>
            <i aria-hidden="true">↗</i>
          </div>
          <div className={styles.statPair}>
            <Stat value={underdogs.correct} label="Came through" />
            <Stat
              value={underdogs.taken - underdogs.correct}
              label="Didn't land"
            />
          </div>
          <p className={styles.caption}>
            {underdogs.taken
              ? `${percentage(underdogs.correct, underdogs.taken)}% success rate on scored underdog picks.`
              : "No settled underdog picks on your record."}
          </p>
        </>
      );
    }
    case "wildcards":
      return (
        <>
          <Headline kicker="The big bets">
            {!wildcards.taken
              ? "You kept the trump card."
              : wildcards.correct > wildcards.taken / 2
                ? "Certified sniper."
                : "High risk. High drama."}
          </Headline>
          <div className={styles.target} aria-hidden="true">
            <span />
            <span />
            <span />
            <div>
              <strong>
                {wildcards.correct}
                <small>/{wildcards.taken}</small>
              </strong>
              <b>LANDED</b>
            </div>
          </div>
          <div className={styles.stamp}>
            <span>Wildcard bonuses & penalties</span>
            <strong>{signed(wildcards.points)} pts</strong>
          </div>
          <p className={styles.caption}>
            {wildcards.taken
              ? `${percentage(wildcards.correct, wildcards.taken)}% of your settled wildcards earned points.`
              : "You have no settled wildcards yet."}
          </p>
        </>
      );
    case "best":
      return <MatchCard match={data.best_match} worst={false} />;
    case "worst":
      return <MatchCard match={data.worst_match} worst />;
    case "badges":
      return (
        <>
          <Headline kicker="The trophy cabinet">
            Look what you collected.
          </Headline>
          <div className={styles.badgeCount}>
            <strong>{data.badges.length}</strong>
            <span>
              BADGES
              <br />
              UNLOCKED
            </span>
          </div>
          <div className={styles.badgeCollection}>
            {data.badges.map((badge, index) => (
              <div
                key={badge.key}
                style={{ "--stagger": `${index * 90}ms` } as CSSProperties}
              >
                <img src={badge.image_url} alt="" />
                <span>{badge.name}</span>
              </div>
            ))}
          </div>
          <p className={styles.caption}>Proof you were part of the journey.</p>
        </>
      );
    case "race":
      return (
        <RankRace
          data={data}
          phaseIndex={Math.min(
            Math.max(0, data.history.length - 1),
            Math.floor(elapsed / PHASE_DURATION),
          )}
          onPhase={onPhase}
        />
      );
    case "rival":
      return (
        <>
          <Headline kicker="Your biggest rival">
            {data.rival ? "It was personal." : "No rivalry on record."}
          </Headline>
          {data.rival ? (
            <>
              <div className={styles.rivalFaceoff}>
                <div>
                  <Avatar
                    name={data.player.name}
                    url={data.player.avatar_url}
                  />
                  <strong>You</strong>
                </div>
                <span>VS</span>
                <div>
                  <Avatar name={data.rival.name} url={data.rival.avatar_url} />
                  <strong>{data.rival.name}</strong>
                </div>
              </div>
              <div className={styles.rivalStat}>
                <strong>
                  {data.rival.closest_phases}
                  <small>/{data.rival.phase_count}</small>
                </strong>
                <span>
                  PHASES AS YOUR
                  <br />
                  CLOSEST COMPETITOR
                </span>
              </div>
              <div className={styles.statPair}>
                <Stat
                  value={number(data.rival.average_gap)}
                  label="Avg. points apart"
                />
                <Stat
                  value={number(data.rival.final_gap)}
                  label={
                    data.complete ? "Final points gap" : "Current points gap"
                  }
                />
              </div>
              <p className={styles.caption}>
                The player who stayed closest to your score at the most phase
                checkpoints.
              </p>
            </>
          ) : (
            <p className={styles.caption}>
              A rivalry needs two players with settled predictions.
            </p>
          )}
        </>
      );
    case "summary":
      return (
        <>
          <Headline
            kicker={data.complete ? "Full time · 2026" : "2026 recap so far"}
          >
            {data.rank === 1 && picks ? "Top of the table." : "What a run."}
          </Headline>
          <div className={styles.summaryCard}>
            <div className={styles.summaryPlayer}>
              <Avatar name={data.player.name} url={data.player.avatar_url} />
              <strong>{data.player.name}</strong>
            </div>
            <div className={styles.summaryMain}>
              <div>
                <span>{data.complete ? "FINAL RANK" : "CURRENT RANK"}</span>
                <strong>{data.rank === null ? "—" : `#${data.rank}`}</strong>
              </div>
              <div>
                <span>NET POINTS</span>
                <strong>{number(data.total_points)}</strong>
              </div>
            </div>
            <div className={styles.summaryStats}>
              <Stat value={data.predictions.correct} label="Scoring picks" />
              <Stat value={data.badges.length} label="Badges" />
              <Stat value={underdogs.correct} label="Upsets called" />
            </div>
            {data.best_rank !== null && (
              <p>
                Best rank #{data.best_rank} · {data.player_count} players
              </p>
            )}
          </div>
          <p className={styles.caption}>Thanks for being part of Road to 26.</p>
          <div className={styles.summaryActions}>
            <button type="button" onClick={onReplay}>
              <RotateCcw size={17} /> Replay
            </button>
            <Link href="/">Back home</Link>
          </div>
        </>
      );
  }
}

export function RecapStory({ data }: { data: RecapData }) {
  const [position, setPosition] = useState({ index: 0, elapsed: 0 });
  const [playOverride, setPlayOverride] = useState<boolean | null>(null);
  const [holding, setHolding] = useState(false);
  const [replayCount, setReplayCount] = useState(0);
  const pointer = useRef<{ x: number; y: number; time: number } | null>(null);
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    serverFalse,
  );
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    () => document.hidden,
    serverFalse,
  );
  const slide = SLIDES[position.index];
  const duration =
    slide.id === "race"
      ? Math.max(slide.duration, data.history.length * PHASE_DURATION + 800)
      : slide.duration;
  const playing =
    (playOverride ?? !reduced) &&
    !holding &&
    !hidden &&
    position.index < lastSlide;

  const navigate = useCallback((direction: number) => {
    setPosition((current) => {
      const index = Math.max(0, Math.min(lastSlide, current.index + direction));
      return index === current.index ? current : { index, elapsed: 0 };
    });
  }, []);

  useEffect(() => {
    if (!playing) return;
    let previousTime = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      const delta = now - previousTime;
      previousTime = now;
      setPosition((current) => {
        if (current.index === lastSlide) return current;
        const currentSlide = SLIDES[current.index];
        const length =
          currentSlide.id === "race"
            ? Math.max(
                currentSlide.duration,
                data.history.length * PHASE_DURATION + 800,
              )
            : currentSlide.duration;
        const elapsed = current.elapsed + delta;
        return elapsed >= length
          ? { index: current.index + 1, elapsed: 0 }
          : { ...current, elapsed };
      });
    }, 50);
    return () => window.clearInterval(interval);
  }, [playing, data.history.length]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight") navigate(1);
      else if (event.key === "ArrowLeft") navigate(-1);
      else if (
        event.code === "Space" &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest("button, a")
        )
      ) {
        event.preventDefault();
        setPlayOverride((value) => !(value ?? !reduced));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, reduced]);

  function startGesture(event: PointerEvent<HTMLElement>) {
    if (
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      event.target.closest("button, a")
    )
      return;
    pointer.current = {
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setHolding(true);
  }

  function finishGesture(event: PointerEvent<HTMLElement>) {
    const start = pointer.current;
    pointer.current = null;
    setHolding(false);
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy))
      navigate(dx < 0 ? 1 : -1);
    else if (
      Math.abs(dx) < 12 &&
      Math.abs(dy) < 12 &&
      performance.now() - start.time < 280
    ) {
      const bounds = event.currentTarget.getBoundingClientRect();
      navigate(start.x - bounds.left < bounds.width * 0.38 ? -1 : 1);
    }
  }

  function selectPhase(index: number) {
    setPlayOverride(false);
    setPosition((current) => ({ ...current, elapsed: index * PHASE_DURATION }));
  }

  function replay() {
    setPosition({ index: 0, elapsed: 0 });
    setPlayOverride(null);
    setReplayCount((count) => count + 1);
  }

  return (
    <main className={styles.viewport}>
      <section
        className={styles.frame}
        data-theme={slide.theme}
        aria-label="Your 2026 recap"
      >
        <div className={styles.texture} aria-hidden="true" />
        <header className={styles.storyHeader}>
          <nav className={styles.progress} aria-label="Recap stories">
            {SLIDES.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Story ${index + 1}: ${item.label}`}
                aria-current={index === position.index ? "step" : undefined}
                onClick={() => setPosition({ index, elapsed: 0 })}
              >
                <span
                  style={{
                    width: `${index < position.index || position.index === lastSlide ? 100 : index === position.index ? Math.min(100, (position.elapsed / duration) * 100) : 0}%`,
                  }}
                />
              </button>
            ))}
          </nav>
          <div className={styles.headerRow}>
            <span className={styles.wordmark}>
              ROAD TO <b>26</b>
            </span>
            <div>
              <RecapMusic replayCount={replayCount} />
              <button
                type="button"
                aria-label={playing ? "Pause recap" : "Play recap"}
                disabled={position.index === lastSlide}
                onClick={() => setPlayOverride((value) => !(value ?? !reduced))}
              >
                {playing ? <Pause size={19} /> : <Play size={19} />}
              </button>
              <Link href="/" aria-label="Close recap">
                <X size={23} />
              </Link>
            </div>
          </div>
        </header>
        <section
          key={slide.id}
          className={styles.stage}
          aria-label={slide.label}
          onPointerDown={startGesture}
          onPointerUp={finishGesture}
          onPointerCancel={() => {
            pointer.current = null;
            setHolding(false);
          }}
        >
          <SlideContent
            data={data}
            slide={slide.id}
            elapsed={position.elapsed}
            playing={playing}
            onPhase={selectPhase}
            onReplay={replay}
          />
        </section>
        <footer className={styles.footer}>
          <button
            type="button"
            aria-label="Previous story"
            disabled={position.index === 0}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft size={22} />
          </button>
          <span>
            {String(position.index + 1).padStart(2, "0")} / {SLIDES.length}
          </span>
          <button
            type="button"
            aria-label="Next story"
            disabled={position.index === lastSlide}
            onClick={() => navigate(1)}
          >
            <ChevronRight size={22} />
          </button>
        </footer>
      </section>
    </main>
  );
}
