from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.badges import build_badges_for_profile, get_manual_badge_keys
from app.api.scoreboard import get_user_id_from_token, is_valid_uuid
from app.core.supabase import supabase
from app.services.recap_service import build_recap
from app.services.scoring_service import fetch_all

router = APIRouter()


@router.get("/me")
def get_my_recap(response: Response, user_id: str = Depends(get_user_id_from_token)):
    response.headers["Cache-Control"] = "private, no-store"
    profiles = fetch_all("profiles", order_by=("id",))
    profile = next((profile for profile in profiles if profile.get("id") == user_id), None)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found")

    matches = fetch_all("matches", order_by=("id",))
    teams = fetch_all("teams", order_by=("id",))
    events = fetch_all("user_score_events", order_by=("user_id", "source_type", "source_key"))
    knockout_predictions = (
        supabase.table("knockout_predictions").select("*").eq("user_id", user_id).execute().data or []
    )
    knockout_wildcards = (
        supabase.table("knockout_wildcards").select("*").eq("user_id", user_id).execute().data or []
    )
    recap = build_recap(user_id, profiles, matches, teams, events, knockout_predictions, knockout_wildcards)
    recap["badges"] = build_badges_for_profile(profile, get_manual_badge_keys(user_id))

    profiles_by_id = {profile["id"]: profile for profile in profiles}
    people = [recap["player"]]
    if recap["rival"]:
        people.append(recap["rival"])
    avatar_ids = {
        profiles_by_id[person["id"]].get("avatar_id") for person in people
        if is_valid_uuid(profiles_by_id[person["id"]].get("avatar_id"))
    }
    avatars = {}
    if avatar_ids:
        result = supabase.table("avatars").select("id,image_url").in_("id", list(avatar_ids)).execute()
        avatars = {avatar["id"]: avatar.get("image_url") for avatar in result.data or []}
    for person in people:
        person["avatar_url"] = avatars.get(profiles_by_id[person["id"]].get("avatar_id"))

    return recap
