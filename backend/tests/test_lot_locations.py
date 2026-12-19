"""Tests for database-backed lot location metadata, filtering, and admin updates."""

import pytest

from backend.tests.conftest import auth_headers, create_user


@pytest.mark.asyncio
async def test_lot_location_create_filter_update_and_db_explorer(client):
    consignor = await create_user("loc_cons@example.com", role="consignor", paddle_handle="Paddle #9101")
    admin = await create_user("loc_admin@example.com", role="admin", paddle_handle="Paddle #0091")
    bidder = await create_user("loc_bid@example.com", role="bidder", paddle_handle="Paddle #9102")

    # Invalid salon_wing or out-of-range coordinate rejected cleanly
    bad_wing = await client.post(
        "/api/v1/consignor/lots",
        json={
            "title": "Invalid Wing Lot",
            "maker": "Test Maison",
            "category": "watches",
            "description": "Testing salon wing validation constraint rejection.",
            "estimate_low_cents": 100_000,
            "estimate_high_cents": 200_000,
            "starting_price_cents": 80_000,
            "salon_wing": "Secret Basement",
        },
        headers=auth_headers(consignor),
    )
    assert bad_wing.status_code == 422

    bad_coord = await client.post(
        "/api/v1/consignor/lots",
        json={
            "title": "Invalid Coord Lot",
            "maker": "Test Maison",
            "category": "watches",
            "description": "Testing normalized coordinate bounds validation.",
            "estimate_low_cents": 100_000,
            "estimate_high_cents": 200_000,
            "starting_price_cents": 80_000,
            "map_x": 145.0,
        },
        headers=auth_headers(consignor),
    )
    assert bad_coord.status_code == 422

    # Valid submission with explicit location metadata
    create_resp = await client.post(
        "/api/v1/consignor/lots",
        json={
            "title": "Breguet Tourbillon Messidor",
            "subtitle": "Rose Gold Openworked Tourbillon",
            "maker": "Breguet",
            "year_label": "2024",
            "category": "watches",
            "description": "Extraordinary openworked tourbillon floating within twin sapphire plates.",
            "estimate_low_cents": 12_000_000,
            "estimate_high_cents": 16_000_000,
            "starting_price_cents": 10_000_000,
            "vault_region": "Middle East",
            "vault_location": "Dubai DIFC Private Vault",
            "salon_wing": "Horology Vault",
            "map_x": 64.3,
            "map_y": 38.3,
            "floor_x": 28.5,
            "floor_y": 24.5,
            "submit_immediately": True,
        },
        headers=auth_headers(consignor),
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    lot_id = created["id"]
    assert created["vault_region"] == "Middle East"
    assert created["vault_location"] == "Dubai DIFC Private Vault"
    assert created["salon_wing"] == "Horology Vault"
    assert created["map_x"] == 64.3
    assert created["floor_y"] == 24.5

    # Approve to make public
    appr = await client.post(
        "/api/v1/admin/lots/{}/approve".format(lot_id),
        json={"ends_at": "2099-01-01T00:00:00+00:00", "is_featured": False},
        headers=auth_headers(admin),
    )
    assert appr.status_code == 200

    # Filter catalog by region and wing
    filtered = await client.get("/api/v1/lots?region=Middle%20East&wing=Horology%20Vault")
    assert filtered.status_code == 200
    assert len(filtered.json()["items"]) == 1
    assert filtered.json()["items"][0]["id"] == lot_id

    empty_filtered = await client.get("/api/v1/lots?region=North%20America")
    assert empty_filtered.status_code == 200
    assert empty_filtered.json()["total"] == 0

    # Non-admin blocked from admin location patch
    denied = await client.patch(
        "/api/v1/admin/lots/{}/location".format(lot_id),
        json={"vault_region": "Europe"},
        headers=auth_headers(bidder),
    )
    assert denied.status_code == 403

    # Admin relocates lot on both floorplan and global map
    moved = await client.patch(
        "/api/v1/admin/lots/{}/location".format(lot_id),
        json={
            "vault_region": "Asia-Pacific",
            "vault_location": "Tokyo Ginza Horology Vault",
            "salon_wing": "High Jewelry Salon",
            "map_x": 89.5,
            "map_y": 30.2,
            "floor_x": 74.0,
            "floor_y": 72.0,
        },
        headers=auth_headers(admin),
    )
    assert moved.status_code == 200
    assert moved.json()["vault_region"] == "Asia-Pacific"
    assert moved.json()["salon_wing"] == "High Jewelry Salon"
    assert moved.json()["floor_x"] == 74.0

    # Database Explorer exposes all 7 new columns
    db_resp = await client.get("/api/admin/db/tables/lots", headers=auth_headers(admin))
    assert db_resp.status_code == 200
    col_names = {c["name"] for c in db_resp.json()["columns"]}
    assert {
        "vault_region",
        "vault_location",
        "salon_wing",
        "map_x",
        "map_y",
        "floor_x",
        "floor_y",
    }.issubset(col_names)
    row = next(r for r in db_resp.json()["rows"] if r["id"] == lot_id)
    assert row["vault_location"] == "Tokyo Ginza Horology Vault"
    assert row["floor_y"] == 72.0


@pytest.mark.asyncio
async def test_seed_reset_populates_locations(client):
    admin = await create_user("seed_loc_adm@example.com", role="admin", paddle_handle="Paddle #0092")
    reset_resp = await client.post("/api/admin/db/reset-seed", headers=auth_headers(admin))
    assert reset_resp.status_code == 200

    cat = await client.get("/api/v1/lots?page_size=24")
    assert cat.status_code == 200
    items = cat.json()["items"]
    assert len(items) == 12
    regions = {i["vault_region"] for i in items}
    wings = {i["salon_wing"] for i in items}
    assert regions == {"Europe", "North America", "Middle East", "Asia-Pacific"}
    assert wings == {
        "Horology Vault",
        "Coachworks Pavilion",
        "High Jewelry Salon",
        "Fine Art Gallery",
    }
    for item in items:
        assert 0.0 <= item["map_x"] <= 100.0
        assert 0.0 <= item["map_y"] <= 100.0
        assert 0.0 <= item["floor_x"] <= 100.0
        assert 0.0 <= item["floor_y"] <= 100.0
