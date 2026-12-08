"""No route falls back to a default game: leaving out `game_id` fails loudly."""

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from main import app


def test_every_route_taking_a_game_id_query_requires_it():
    optional = [
        f"{sorted(route.methods)} {route.path}"
        for route in app.routes
        if isinstance(route, APIRoute)
        for param in route.dependant.query_params
        if param.name == "game_id" and not param.required
    ]
    assert optional == []


def test_a_request_without_a_game_id_is_refused():
    client = TestClient(app)
    assert client.get("/api/game").status_code == 422
    assert client.post("/api/adjudicate").status_code == 422
    assert client.post("/api/test/seed", json={"scenario_id": "standard_1901"}).status_code == 422
