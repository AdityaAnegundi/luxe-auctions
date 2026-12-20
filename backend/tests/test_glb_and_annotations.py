"""Tests for 3D .GLB upload/reset validation, static serving, RBAC, and spatial annotations."""

import json
import struct
from pathlib import Path
from typing import List

import pytest
from sqlalchemy import select

from backend.audit import verify_audit_chain
from backend.config import MODELS_DIR
from backend.database import get_session_factory
from backend.models import AuditLog, Lot
from backend.tests.conftest import auth_headers, create_live_lot, create_user


def _build_minimal_glb() -> bytes:
    """Build a valid binary glTF 2.0 (.glb) container in memory."""
    gltf_json = json.dumps(
        {
            "asset": {"version": "2.0", "generator": "luxe-test"},
            "scenes": [{"nodes": []}],
        },
        separators=(",", ":"),
    ).encode("utf-8")
    # glTF 2.0 binary chunks must be padded to 4-byte boundaries with spaces (0x20)
    pad_len = (4 - (len(gltf_json) % 4)) % 4
    chunk_data = gltf_json + (b" " * pad_len)
    chunk_header = struct.pack("<II", len(chunk_data), 0x4E4F534A)  # JSON chunk
    total_length = 12 + len(chunk_header) + len(chunk_data)
    glb_header = struct.pack("<4sII", b"glTF", 2, total_length)
    return glb_header + chunk_header + chunk_data


@pytest.mark.asyncio
async def test_glb_upload_serving_replace_and_delete_reset(client):
    consignor = await create_user("glb_owner@example.com", role="consignor", paddle_handle="Paddle #9100")
    admin = await create_user("glb_admin@example.com", role="admin", paddle_handle="Paddle #0091")
    lot = await create_live_lot(consignor_id=consignor.id, lot_number="LA-GLB-001")

    valid_glb = _build_minimal_glb()
    created_files: List[Path] = []
    try:
        # Owning consignor uploads valid glTF 2.0 .glb
        up1 = await client.post(
            "/api/v1/lots/{}/model".format(lot.id),
            files={"file": ("tourbillon.glb", valid_glb, "model/gltf-binary")},
            headers=auth_headers(consignor),
        )
        assert up1.status_code == 200
        body1 = up1.json()
        model_url1 = body1["model_url"]
        assert model_url1 and model_url1.startswith("/static/models/") and model_url1.endswith(".glb")

        disk_file1 = MODELS_DIR / Path(model_url1).name
        assert disk_file1.is_file()
        created_files.append(disk_file1)

        # Static file mount serves exact uploaded bytes with glTF-binary MIME type
        served = await client.get(model_url1)
        assert served.status_code == 200
        assert served.headers.get("content-type", "").startswith("model/gltf-binary")
        assert served.content == valid_glb

        # House Admin replaces the model -> previous .glb cleaned up from disk
        up2 = await client.post(
            "/api/v1/lots/{}/model".format(lot.id),
            files={"file": ("tourbillon_v2.GLB", valid_glb, "model/gltf-binary")},
            headers=auth_headers(admin),
        )
        assert up2.status_code == 200
        model_url2 = up2.json()["model_url"]
        assert model_url2 != model_url1
        disk_file2 = MODELS_DIR / Path(model_url2).name
        assert disk_file2.is_file()
        assert not disk_file1.exists()
        created_files.append(disk_file2)

        # DELETE resets lot back to procedural geometry and deletes file
        deleted = await client.delete(
            "/api/v1/lots/{}/model".format(lot.id),
            headers=auth_headers(consignor),
        )
        assert deleted.status_code == 200
        assert deleted.json()["model_url"] is None
        assert not disk_file2.exists()

        # Verify persisted NULL in detail endpoint & valid hash-chained audit trail
        detail = await client.get("/api/v1/lots/{}".format(lot.id))
        assert detail.status_code == 200
        assert detail.json()["model_url"] is None

        sf = get_session_factory()
        async with sf() as session:
            actions = list(
                (
                    await session.scalars(
                        select(AuditLog.action)
                        .where(AuditLog.entity_id == lot.id)
                        .order_by(AuditLog.chain_seq.asc())
                    )
                ).all()
            )
            assert "lot.model_uploaded" in actions
            assert "lot.model_reset" in actions
            chain_status = await verify_audit_chain(session)
            assert chain_status["valid"] is True
    finally:
        for p in created_files:
            if p.is_file():
                p.unlink()


@pytest.mark.asyncio
async def test_glb_rejects_corrupt_spoofed_and_oversized_files(client, monkeypatch):
    consignor = await create_user("glb_bad@example.com", role="consignor", paddle_handle="Paddle #9102")
    lot = await create_live_lot(consignor_id=consignor.id, lot_number="LA-GLB-002")

    # 1. Wrong file extension
    bad_ext = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("payload.exe", _build_minimal_glb(), "application/octet-stream")},
        headers=auth_headers(consignor),
    )
    assert bad_ext.status_code == 400

    # 2. Truncated header (< 12 bytes)
    too_short = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("short.glb", b"glTF\x02\x00", "model/gltf-binary")},
        headers=auth_headers(consignor),
    )
    assert too_short.status_code == 400

    # 3. Spoofed magic bytes
    bad_magic = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("spoof.glb", b"FAKE" + struct.pack("<II", 2, 16) + b"1234", "model/gltf-binary")},
        headers=auth_headers(consignor),
    )
    assert bad_magic.status_code == 400

    # 4. Wrong glTF version (v1 instead of v2)
    bad_ver = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("v1.glb", struct.pack("<4sII", b"glTF", 1, 16) + b"1234", "model/gltf-binary")},
        headers=auth_headers(consignor),
    )
    assert bad_ver.status_code == 400

    # 5. Declared byte-length mismatch
    bad_len = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("corrupt.glb", struct.pack("<4sII", b"glTF", 2, 9999) + b"1234", "model/gltf-binary")},
        headers=auth_headers(consignor),
    )
    assert bad_len.status_code == 400

    # 6. Exceeds configured max_glb_upload_bytes
    from backend.config import get_settings

    monkeypatch.setenv("MAX_GLB_UPLOAD_BYTES", "64")
    get_settings.cache_clear()
    valid_glb = _build_minimal_glb()
    assert len(valid_glb) > 64
    too_big = await client.post(
        "/api/v1/lots/{}/model".format(lot.id),
        files={"file": ("oversized.glb", valid_glb, "model/gltf-binary")},
        headers=auth_headers(consignor),
    )
    assert too_big.status_code == 400


@pytest.mark.asyncio
async def test_glb_and_annotations_rbac_blocks_non_owner_and_bidder(client):
    owner = await create_user("rbac_owner@example.com", role="consignor", paddle_handle="Paddle #9110")
    other_consignor = await create_user("rbac_other@example.com", role="consignor", paddle_handle="Paddle #9111")
    bidder = await create_user("rbac_bidder@example.com", role="bidder", paddle_handle="Paddle #9112")
    lot = await create_live_lot(consignor_id=owner.id, lot_number="LA-GLB-003")

    valid_glb = _build_minimal_glb()
    pins_payload = {
        "annotations": [
            {"id": "pin-1", "label": "Tourbillon Cage", "detail": "Hand-beveled bridge", "position": [0.2, 0.4, 0.1]}
        ]
    }

    # Unauthenticated blocked (401)
    assert (
        await client.post(
            "/api/v1/lots/{}/model".format(lot.id),
            files={"file": ("m.glb", valid_glb, "model/gltf-binary")},
        )
    ).status_code == 401
    assert (
        await client.put("/api/v1/lots/{}/annotations".format(lot.id), json=pins_payload)
    ).status_code == 401

    # Bidder & non-owning Consignor blocked (403)
    for actor in (bidder, other_consignor):
        hdrs = auth_headers(actor)
        assert (
            await client.post(
                "/api/v1/lots/{}/model".format(lot.id),
                files={"file": ("m.glb", valid_glb, "model/gltf-binary")},
                headers=hdrs,
            )
        ).status_code == 403
        assert (
            await client.delete("/api/v1/lots/{}/model".format(lot.id), headers=hdrs)
        ).status_code == 403
        assert (
            await client.put("/api/v1/lots/{}/annotations".format(lot.id), json=pins_payload, headers=hdrs)
        ).status_code == 403


@pytest.mark.asyncio
async def test_spatial_annotations_persistence_clamping_and_limit(client):
    consignor = await create_user("ann_owner@example.com", role="consignor", paddle_handle="Paddle #9120")
    lot = await create_live_lot(consignor_id=consignor.id, lot_number="LA-ANN-001")

    # Exceeding 12 pins rejected (400)
    too_many = {
        "annotations": [
            {"id": "p{}".format(i), "label": "Pin {}".format(i), "detail": "Note", "position": [0.0, 0.2, 0.0]}
            for i in range(13)
        ]
    }
    over_resp = await client.put(
        "/api/v1/lots/{}/annotations".format(lot.id),
        json=too_many,
        headers=auth_headers(consignor),
    )
    assert over_resp.status_code == 400

    # Invalid position length rejected (400)
    bad_pos = await client.put(
        "/api/v1/lots/{}/annotations".format(lot.id),
        json={"annotations": [{"id": "p1", "label": "Bad Pos", "detail": "", "position": [0.1, 0.2]}]},
        headers=auth_headers(consignor),
    )
    assert bad_pos.status_code == 400

    # Valid save with clamping & auto-id generation
    save_resp = await client.put(
        "/api/v1/lots/{}/annotations".format(lot.id),
        json={
            "annotations": [
                {
                    "id": "bezel-pin",
                    "label": "Enamel Bezel",
                    "detail": "Original kiln-fired cobalt enamel",
                    "part": "raycast",
                    "position": [12.3456, -8.9, 0.45678],
                },
                {
                    "id": "",
                    "label": "Hallmark Stamp",
                    "detail": "1958 Geneva seal on lug underside",
                    "part": "custom",
                    "position": [-0.5, 0.25, 0.75],
                },
            ]
        },
        headers=auth_headers(consignor),
    )
    assert save_resp.status_code == 200
    saved = save_resp.json()["annotations"]
    assert len(saved) == 2
    assert saved[0]["id"] == "bezel-pin"
    assert saved[0]["position"] == [5.0, -5.0, 0.457]
    assert saved[1]["id"].startswith("pin-2-")

    # Persists in DB and returned on lot detail endpoint
    detail = await client.get("/api/v1/lots/{}".format(lot.id))
    assert detail.status_code == 200
    assert len(detail.json()["annotations"]) == 2
    assert detail.json()["annotations"][0]["label"] == "Enamel Bezel"

    sf = get_session_factory()
    async with sf() as session:
        lot_row = await session.scalar(select(Lot).where(Lot.id == lot.id))
        assert lot_row is not None
        assert "Enamel Bezel" in lot_row.annotations_json
        chain_status = await verify_audit_chain(session)
        assert chain_status["valid"] is True
