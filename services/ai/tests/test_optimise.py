import os

os.environ["AI_SERVICE_TOKEN"] = "t"
from fastapi.testclient import TestClient  # noqa: E402

from app import app  # noqa: E402

c = TestClient(app)
H = {"Authorization": "Bearer t"}


def stop(i, lat, lng, **kw):
    return {"id": i, "place": {"name": i, "lat": lat, "lng": lng}, **kw}


CTX = {"dow": 2, "dayStartMin": 480, "dayEndMin": 1260, "mode": "MAX_COVERAGE"}


def test_health_and_auth():
    assert c.get("/health").json() == {"status": "ok"}
    assert c.post("/optimise", json={"stops": [], "ctx": CTX}).status_code == 401


def test_untangles_zigzag_route():
    stops = [stop("A", 1.30, 103.80), stop("C", 1.30, 103.90), stop("B", 1.30, 103.82), stop("D", 1.30, 103.95)]
    r = c.post("/optimise", json={"stops": stops, "ctx": CTX}, headers=H).json()
    assert r["engine"] == "ortools"
    pos = {i: n for n, i in enumerate(r["order"])}
    # monotone along the east-west line (either direction) = no zig-zag
    assert pos["A"] < pos["B"] < pos["C"] < pos["D"] or pos["D"] < pos["C"] < pos["B"] < pos["A"]


def test_pinned_stops_are_excluded_from_the_order():
    stops = [stop("A", 1.3, 103.8), stop("P", 1.3, 103.9, confirmed=True, arriveMin=700), stop("B", 1.3, 103.82)]
    r = c.post("/optimise", json={"stops": stops, "ctx": CTX}, headers=H).json()
    assert sorted(r["order"]) == ["A", "B"]


def test_closed_place_is_pushed_later():
    # museum opens 13:00-17:00 on this weekday: should not be first when another stop is equally near
    hours = [{"open": {"day": 2, "hour": 13}, "close": {"day": 2, "hour": 17}}]
    stops = [{"id": "M", "place": {"name": "M", "lat": 1.3, "lng": 103.80, "hours": hours}}, stop("X", 1.3, 103.801)]
    r = c.post("/optimise", json={"stops": stops, "ctx": CTX}, headers=H).json()
    assert r["order"][0] == "X"
