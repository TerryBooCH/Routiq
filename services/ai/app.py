"""Routiq AI / travel-processing service.

Currently provides itinerary sequencing with Google OR-Tools (time windows + priority-weighted arrival).
The Next.js app treats results as *candidates*: they are only used if they score better than the built-in
heuristic under the same deterministic cost function, and users must still accept any proposal.
"""
import math
import os
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Routiq AI service", version="0.1.0")
TOKEN = os.environ.get("AI_SERVICE_TOKEN", "")


def auth(authorization: str = Header(default="")):
    if not TOKEN or authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="unauthorised")


class Place(BaseModel):
    name: str
    lat: float
    lng: float
    hours: Optional[list[dict]] = None  # Google Places regularOpeningHours.periods
    estCost: Optional[float] = None


class Stop(BaseModel):
    id: str
    kind: Literal["PLACE", "MEAL", "FREE"] = "PLACE"
    place: Optional[Place] = None
    arriveMin: Optional[int] = None
    durationMin: int = 60
    travelMode: Literal["WALK", "DRIVE", "BICYCLE", "TRANSIT"] = "WALK"
    confirmed: bool = False
    priority: int = 3


class Ctx(BaseModel):
    dow: int
    dayStartMin: int
    dayEndMin: int
    mode: Literal["MAX_COVERAGE", "BALANCED"] = "MAX_COVERAGE"


class OptimiseRequest(BaseModel):
    stops: list[Stop]
    ctx: Ctx
    matrix: Optional[dict[str, dict]] = None  # "fromId>toId" -> {minutes, meters, source}


class OptimiseResponse(BaseModel):
    order: list[str] = Field(description="Ids of the UNPINNED stops in suggested order")
    objective: float
    engine: str = "ortools"


SPEED_KMH = {"WALK": 4.8, "BICYCLE": 14, "DRIVE": 28, "TRANSIT": 20}
DETOUR = {"WALK": 1.3, "BICYCLE": 1.3, "DRIVE": 1.4, "TRANSIT": 1.4}
OVERHEAD = {"WALK": 0, "BICYCLE": 1, "DRIVE": 3, "TRANSIT": 8}


def haversine_m(a: Place, b: Place) -> float:
    r = 6371008.8
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    dphi, dl = p2 - p1, math.radians(b.lng - a.lng)
    h = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1, math.sqrt(h)))


def travel_min(a: Stop, b: Stop, matrix) -> int:
    if matrix and f"{a.id}>{b.id}" in matrix:
        return int(matrix[f"{a.id}>{b.id}"]["minutes"])
    if not a.place or not b.place:
        return 0
    meters = haversine_m(a.place, b.place) * DETOUR[b.travelMode]
    return max(1, round(meters / 1000 / SPEED_KMH[b.travelMode] * 60 + (OVERHEAD[b.travelMode] if meters > 150 else 0)))


def open_windows(place: Optional[Place], dow: int) -> list[tuple[int, int]] | None:
    """Opening windows (minutes from midnight) for weekday `dow`, or None when hours are unknown."""
    if not place or not place.hours:
        return None
    ps = place.hours
    if len(ps) == 1 and "close" not in ps[0]:
        return [(0, 1440)]
    week = 7 * 1440
    out: list[tuple[int, int]] = []
    for p in ps:
        if "close" not in p:
            continue
        o = p["open"]["day"] * 1440 + p["open"]["hour"] * 60 + p["open"].get("minute", 0)
        c = p["close"]["day"] * 1440 + p["close"]["hour"] * 60 + p["close"].get("minute", 0)
        if c <= o:
            c += week
        for shift in (-week, 0, week):
            s, e = o + shift - dow * 1440, c + shift - dow * 1440
            if e > 0 and s < 2880:
                out.append((max(s, 0), min(e, 2880)))
    return sorted(out)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/optimise", response_model=OptimiseResponse, dependencies=[Depends(auth)])
def optimise(req: OptimiseRequest):
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    free = [s for s in req.stops if not s.confirmed]
    pinned = [s for s in req.stops if s.confirmed]
    if len(free) < 2:
        return OptimiseResponse(order=[s.id for s in free], objective=0)
    if len(free) > 40:
        raise HTTPException(status_code=413, detail="too many stops for exact sequencing")

    n = len(free)
    # nodes: 0 = virtual depot (free start/end), 1..n = free stops
    def idx_stop(i: int) -> Stop:
        return free[i - 1]

    def transit(i: int, j: int) -> int:
        if i == 0 or j == 0:
            return 0
        a, b = idx_stop(i), idx_stop(j)
        return a.durationMin + travel_min(a, b, req.matrix)

    mgr = pywrapcp.RoutingIndexManager(n + 1, 1, 0)
    routing = pywrapcp.RoutingModel(mgr)

    def cost_cb(fi, ti):
        i, j = mgr.IndexToNode(fi), mgr.IndexToNode(ti)
        if i == 0 or j == 0:
            return 0
        return travel_min(idx_stop(i), idx_stop(j), req.matrix) * 10

    routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(cost_cb))

    def time_cb(fi, ti):
        return transit(mgr.IndexToNode(fi), mgr.IndexToNode(ti))

    routing.AddDimension(routing.RegisterTransitCallback(time_cb), 240, 2880, False, "Time")  # up to 4h waiting slack
    time = routing.GetDimensionOrDie("Time")
    time.CumulVar(routing.Start(0)).SetRange(req.ctx.dayStartMin, req.ctx.dayStartMin)
    start_pen = 1 if req.ctx.mode == "MAX_COVERAGE" else 0.4

    for i in range(1, n + 1):
        s = idx_stop(i)
        var = time.CumulVar(mgr.NodeToIndex(i))
        wins = open_windows(s.place, req.ctx.dow)
        if wins:
            # soft constraints: closing time violations are costly but never make the problem infeasible
            latest_start = max(e - s.durationMin for _, e in wins)
            earliest = min(b for b, _ in wins)
            var.SetRange(req.ctx.dayStartMin, 2880)
            time.SetCumulVarSoftLowerBound(mgr.NodeToIndex(i), earliest, 20 * 10)
            time.SetCumulVarSoftUpperBound(mgr.NodeToIndex(i), max(latest_start, earliest), 40 * 10)
        else:
            var.SetRange(req.ctx.dayStartMin, 2880)
        # high-priority stops should come earlier: soft deadline that tightens with priority
        deadline = req.ctx.dayStartMin + (7 - s.priority) * 90
        time.SetCumulVarSoftUpperBound(mgr.NodeToIndex(i), deadline, int(3 * s.priority * start_pen))

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.seconds = 2
    sol = routing.SolveWithParameters(params)
    if not sol:
        raise HTTPException(status_code=422, detail="no solution")
    order, index = [], routing.Start(0)
    while not routing.IsEnd(index):
        node = mgr.IndexToNode(index)
        if node != 0:
            order.append(idx_stop(node).id)
        index = sol.Value(routing.NextVar(index))
    _ = pinned
    return OptimiseResponse(order=order, objective=sol.ObjectiveValue() / 10)
