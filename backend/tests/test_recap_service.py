import sys
import types
import unittest
from pathlib import Path



sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
supabase_module = types.ModuleType("app.core.supabase")
supabase_module.supabase = object()
sys.modules.setdefault("app.core.supabase", supabase_module)

from app.services.recap_service import build_recap  # noqa: E402


def score(user_id, source_type, source_key, points, description=""):
    return {
        "user_id": user_id,
        "source_type": source_type,
        "source_key": source_key,
        "points": points,
        "description": description,
    }


class RecapTests(unittest.TestCase):
    def setUp(self):
        self.profiles = [
            {"id": "a", "display_name": "Me"},
            {"id": "b", "display_name": "Rival"},
            {"id": "c", "display_name": "Other"},
        ]
        self.teams = [{"id": name, "name": name.title()} for name in ("one", "two", "three", "four")]
        self.matches = [
            {"id": "md1", "stage": "GROUP", "matchday": 1, "actual_outcome": "TEAM_A_WIN"},
            {"id": "md2", "stage": "GROUP", "matchday": 2, "actual_outcome": "DRAW"},
            {"id": "r32", "stage": "ROUND_OF_32", "actual_winner_team_id": "one"},
            {"id": "bronze", "stage": "THIRD_PLACE", "actual_winner_team_id": "one", "team_a_id": "one", "team_b_id": "two"},
            {"id": "final", "stage": "FINAL", "actual_winner_team_id": "three", "team_a_id": "three", "team_b_id": "four"},
        ]
        self.events = [
            score("a", "GROUP_MATCH_PREDICTION", "md1", 2, "Group match underdog prediction correct."),
            score("b", "GROUP_MATCH_PREDICTION", "md1", 1),
            score("c", "GROUP_MATCH_PREDICTION", "md1", 0),
            score("a", "GROUP_MATCH_PREDICTION", "md2", -1, "Group match underdog prediction drew."),
            score("b", "GROUP_MATCH_PREDICTION", "md2", 0),
            score("c", "GROUP_MATCH_PREDICTION", "md2", -2),
            score("a", "GROUP_STANDING", "group:one", 2),
            score("a", "GROUP_WILDCARD", "group:one:1", 4),
            score("b", "GROUP_STANDING", "group:one", 5),
            score("c", "GROUP_STANDING", "group:one", 0),
            score("a", "KNOCKOUT_PREDICTION", "r32", 5),
            score("b", "KNOCKOUT_PREDICTION", "r32", 5),
            score("c", "KNOCKOUT_PREDICTION", "r32", 0),
            score("a", "KNOCKOUT_PREDICTION", "bronze", 10),
            score("a", "KNOCKOUT_WILDCARD", "FINAL", 20),
            score("a", "KNOCKOUT_PREDICTION", "final", -60, "Knockout underdog prediction wrong for FINAL."),
            score("a", "CHAMPION_PICK", "WORLD_CUP_2026_CHAMPION", 0),
            score("b", "KNOCKOUT_PREDICTION", "final", 30),
            score("c", "KNOCKOUT_PREDICTION", "final", -60),
        ]
        # Real third-place and final fixtures have different teams; the Final
        # wildcard's chosen team identifies which of those two games it modified.
        self.predictions = [
            {"match_id": "bronze", "predicted_winner_team_id": "one"},
            {"match_id": "final", "predicted_winner_team_id": "four"},
        ]
        self.wildcards = [{"wildcard_round": "FINAL", "team_id": "one"}]

    def recap(self):
        return build_recap("a", self.profiles, self.matches, self.teams, self.events, self.predictions, self.wildcards)

    def test_predictions_count_once_and_partial_credit_is_identified(self):
        recap = self.recap()
        self.assertEqual(recap["total_points"], -18)
        self.assertEqual(recap["predictions"], {"correct": 4, "incorrect": 3, "partial": 1})
        self.assertEqual(recap["underdogs"], {"taken": 3, "correct": 1, "match_picks": 5})
        self.assertEqual(recap["wildcards"], {"taken": 2, "correct": 2, "points": 24})

    def test_match_highlights_include_final_wildcard_on_third_place_fixture(self):
        recap = self.recap()
        self.assertEqual((recap["best_match"]["id"], recap["best_match"]["points"]), ("bronze", 30))
        self.assertEqual((recap["worst_match"]["id"], recap["worst_match"]["points"]), ("final", -60))

    def test_historical_standings_include_negative_points_and_group_standing_bonus(self):
        recap = self.recap()
        history = recap["history"]
        self.assertEqual([snapshot["phase"] for snapshot in history], ["GROUP_1", "GROUP_2", "GROUP", "ROUND_OF_32", "FINAL"])
        own_rows = [next(player for player in snapshot["players"] if player["id"] == "a") for snapshot in history]
        self.assertEqual([row["points"] for row in own_rows], [2, 1, 7, 12, -18])
        self.assertEqual([row["rank"] for row in own_rows], [1, 1, 1, 1, 2])
        self.assertEqual(recap["rank"], 2)
        self.assertEqual(recap["best_rank"], 1)

    def test_rival_is_closest_most_often_even_if_another_player_finishes_closer(self):
        recap = self.recap()
        self.assertEqual(recap["rival"]["id"], "b")
        self.assertEqual(recap["rival"]["closest_phases"], 4)
        self.assertEqual(recap["rival"]["final_gap"], 59)

    def test_account_without_predictions_has_no_fake_highlights_or_rival(self):
        recap = build_recap("a", self.profiles, self.matches, self.teams, [], [], [])
        self.assertEqual(recap["predictions"], {"correct": 0, "incorrect": 0, "partial": 0})
        self.assertIsNone(recap["best_match"])
        self.assertIsNone(recap["worst_match"])
        self.assertIsNone(recap["rival"])

    def test_worst_match_combines_underdog_and_wildcard_penalties(self):
        match = {"id": "qf", "stage": "QUARTER_FINAL", "actual_winner_team_id": "one"}
        events = [
            score("a", "KNOCKOUT_PREDICTION", "qf", -30, "Knockout underdog prediction wrong for QUARTER_FINAL."),
            score("a", "KNOCKOUT_WILDCARD", "QUARTER_FINAL", -45),
        ]
        predictions = [{"match_id": "qf", "predicted_winner_team_id": "two"}]
        wildcards = [{"wildcard_round": "QUARTER_FINAL", "team_id": "two"}]
        recap = build_recap("a", self.profiles, [match], self.teams, events, predictions, wildcards)
        self.assertEqual(recap["worst_match"]["points"], -75)
        self.assertEqual(recap["total_points"], -75)
        self.assertEqual(recap["predictions"]["incorrect"], 1)


if __name__ == "__main__":
    unittest.main()
