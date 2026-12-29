from collections import Counter, defaultdict
from typing import Any

from app.services.scoring_service import (
    GROUP_EXACT_POINTS,
    get_match_round,
    normalize_round,
    to_int_or_none,
)

# Group standings and their wildcards settle at the end of matchday three.
# The third-place game shares the Final prediction window in Road to 26.
PHASES = [
    ("GROUP_1", "Group matchday 1"),
    ("GROUP_2", "Group matchday 2"),
    ("GROUP", "Group stage finish"),
    ("ROUND_OF_32", "Round of 32"),
    ("ROUND_OF_16", "Round of 16"),
    ("QUARTER_FINAL", "Quarter-finals"),
    ("SEMI_FINAL", "Semi-finals"),
    ("FINAL", "Final & third place"),
]
PHASE_LABELS = dict(PHASES)
MATCH_TYPES = {"GROUP_MATCH_PREDICTION", "KNOCKOUT_PREDICTION"}
PREDICTION_TYPES = MATCH_TYPES | {"GROUP_STANDING", "CHAMPION_PICK"}
WILDCARD_TYPES = {"GROUP_WILDCARD", "KNOCKOUT_WILDCARD"}


def phase_for_round(round_name: str | None) -> str | None:
    return "FINAL" if round_name == "THIRD_PLACE" else round_name


def group_phase(match: dict) -> str:
    matchday = to_int_or_none(match.get("matchday"))
    return f"GROUP_{matchday}" if matchday in (1, 2) else "GROUP"


def event_phase(event: dict, matches: dict[str, dict]) -> str | None:
    source = event.get("source_type")
    key = event.get("source_key")
    if source == "GROUP_MATCH_PREDICTION":
        return group_phase(matches.get(key, {}))
    if source in {"GROUP_STANDING", "GROUP_WILDCARD"}:
        return "GROUP"
    if source == "KNOCKOUT_PREDICTION":
        return phase_for_round(get_match_round(matches.get(key)) or normalize_round(event.get("description")))
    if source == "KNOCKOUT_WILDCARD":
        return phase_for_round(normalize_round(key))
    if source == "CHAMPION_PICK":
        return "FINAL"
    return None


def player_name(profile: dict) -> str:
    return profile.get("display_name") or "Player"


def build_rank_history(profiles: list[dict], events: list[dict], matches: dict[str, dict]):
    points_by_phase = defaultdict(Counter)
    active_phases = set()
    for match in matches.values():
        if match.get("status") == "DUPLICATE":
            continue
        if match.get("stage") == "GROUP" and match.get("actual_outcome"):
            active_phases.add(group_phase(match))
        elif match.get("actual_winner_team_id"):
            active_phases.add(phase_for_round(get_match_round(match)))

    for event in events:
        phase = event_phase(event, matches)
        if phase in PHASE_LABELS:
            active_phases.add(phase)
            points_by_phase[phase][event["user_id"]] += int(event.get("points") or 0)

    totals = Counter({profile["id"]: 0 for profile in profiles})
    history = []
    for phase, label in PHASES:
        if phase not in active_phases:
            continue
        # Counter.update retains negative scores, including underdog penalties.
        totals.update(points_by_phase[phase])
        ordered = sorted(
            profiles,
            key=lambda profile: (-totals[profile["id"]], profile["id"]),
        )
        leaderboard = []
        for rank, profile in enumerate(ordered, 1):
            leaderboard.append({
                "id": profile["id"],
                "name": player_name(profile),
                "points": totals[profile["id"]],
                "rank": rank,
            })
        history.append({"phase": phase, "label": label, "players": leaderboard})

    return history


def find_rival(user_id: str, history: list[dict], participants: set[str]) -> dict | None:
    if user_id not in participants:
        return None

    closest_count = Counter()
    cumulative_gap = Counter()
    final_gap = {}
    for snapshot in history:
        players = snapshot["players"]
        own = next(player for player in players if player["id"] == user_id)
        gaps = {
            player["id"]: abs(own["points"] - player["points"])
            for player in players
            if player["id"] != user_id and player["id"] in participants
        }
        if not gaps:
            continue
        closest_gap = min(gaps.values())
        for player_id, gap in gaps.items():
            cumulative_gap[player_id] += gap
            if gap == closest_gap:
                closest_count[player_id] += 1
        final_gap = gaps

    if not closest_count:
        return None

    rival_id = min(
        closest_count,
        key=lambda player_id: (
            -closest_count[player_id], cumulative_gap[player_id], final_gap[player_id], player_id,
        ),
    )
    player = next(player for player in history[-1]["players"] if player["id"] == rival_id)
    return {
        **player,
        "closest_phases": closest_count[rival_id],
        "phase_count": len(history),
        "average_gap": round(cumulative_gap[rival_id] / len(history), 1),
        "final_gap": final_gap[rival_id],
    }


def match_highlights(
    events: list[dict], matches: dict[str, dict], teams: dict[str, dict],
    knockout_predictions: list[dict], knockout_wildcards: list[dict],
) -> tuple[dict | None, dict | None]:
    # Wildcard score events are keyed by round, so resolve them to their actual
    # match using the selected team, including the third-place Final wildcard.
    match_by_pick = {}
    for pick in knockout_predictions:
        match_id = pick.get("match_id")
        phase = phase_for_round(get_match_round(matches.get(match_id)))
        if phase and pick.get("predicted_winner_team_id"):
            match_by_pick[(phase, pick["predicted_winner_team_id"])] = match_id
    wildcard_matches = {
        normalize_round(wildcard.get("wildcard_round")): match_by_pick.get((
            phase_for_round(normalize_round(wildcard.get("wildcard_round"))),
            wildcard.get("team_id"),
        ))
        for wildcard in knockout_wildcards
    }

    match_points = Counter()
    for event in events:
        source = event.get("source_type")
        match_id = event.get("source_key")
        if source == "KNOCKOUT_WILDCARD":
            match_id = wildcard_matches.get(normalize_round(match_id))
        elif source not in MATCH_TYPES:
            continue
        if match_id in matches:
            match_points[match_id] += int(event.get("points") or 0)

    if not match_points:
        return None, None

    def describe(match_id):
        match = matches[match_id]
        round_name = get_match_round(match)
        return {
            "id": match_id,
            "team_a": teams.get(match.get("team_a_id"), {}).get("name") or "Team A",
            "team_b": teams.get(match.get("team_b_id"), {}).get("name") or "Team B",
            "flag_a": teams.get(match.get("team_a_id"), {}).get("flag_url"),
            "flag_b": teams.get(match.get("team_b_id"), {}).get("flag_url"),
            "phase": "Third place" if round_name == "THIRD_PLACE" else PHASE_LABELS.get(round_name, "Group stage"),
            "points": match_points[match_id],
        }

    ordered = sorted(match_points, key=lambda match_id: (match_points[match_id], str(match_id)))
    return describe(ordered[-1]), describe(ordered[0])


def build_recap(
    user_id: str,
    profiles: list[dict[str, Any]],
    matches: list[dict[str, Any]],
    teams: list[dict[str, Any]],
    events: list[dict[str, Any]],
    knockout_predictions: list[dict[str, Any]],
    knockout_wildcards: list[dict[str, Any]],
) -> dict:
    matches_by_id = {match["id"]: match for match in matches}
    teams_by_id = {team["id"]: team for team in teams}
    profile = next(profile for profile in profiles if profile["id"] == user_id)
    scored_events = [event for event in events if event.get("source_type") in PREDICTION_TYPES | WILDCARD_TYPES]
    own_events = [event for event in scored_events if event.get("user_id") == user_id]
    predictions = [event for event in own_events if event["source_type"] in PREDICTION_TYPES]
    match_picks = [event for event in predictions if event["source_type"] in MATCH_TYPES]
    underdogs = [event for event in match_picks if "underdog" in (event.get("description") or "").lower()]
    wildcards = [event for event in own_events if event["source_type"] in WILDCARD_TYPES]

    def won(rows):
        return sum(int(event.get("points") or 0) > 0 for event in rows)

    history = build_rank_history(profiles, scored_events, matches_by_id)
    own_history = [next(player for player in snapshot["players"] if player["id"] == user_id) for snapshot in history]
    best_match, worst_match = match_highlights(
        own_events, matches_by_id, teams_by_id, knockout_predictions, knockout_wildcards,
    )
    phase_points = Counter()
    for event in own_events:
        phase = event_phase(event, matches_by_id)
        if phase in PHASE_LABELS:
            phase_points[phase] += int(event.get("points") or 0)
    best_phase = max(phase_points, key=phase_points.get) if phase_points else None
    correct = won(predictions)
    return {
        "player": {"id": user_id, "name": player_name(profile)},
        "total_points": sum(int(event.get("points") or 0) for event in own_events),
        "predictions": {
            "correct": correct,
            "incorrect": len(predictions) - correct,
            "partial": sum(
                event["source_type"] == "GROUP_STANDING" and 0 < int(event.get("points") or 0) < GROUP_EXACT_POINTS
                for event in predictions
            ),
        },
        "underdogs": {"taken": len(underdogs), "correct": won(underdogs), "match_picks": len(match_picks)},
        "wildcards": {"taken": len(wildcards), "correct": won(wildcards), "points": sum(int(event.get("points") or 0) for event in wildcards)},
        "best_match": best_match,
        "worst_match": worst_match,
        "history": history,
        "rank": own_history[-1]["rank"] if own_history else None,
        "best_rank": min(player["rank"] for player in own_history) if own_history else None,
        "player_count": len(profiles),
        "rival": find_rival(user_id, history, {event["user_id"] for event in scored_events}),
        "best_phase": {"name": PHASE_LABELS[best_phase], "points": phase_points[best_phase]} if best_phase else None,
        "complete": any(get_match_round(match) == "FINAL" and match.get("actual_winner_team_id") for match in matches),
    }
