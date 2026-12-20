"""Admin-only live Database Explorer endpoints under /api/admin/db."""

import csv
import io
import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import String, Table, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

import backend.models  # noqa: F401
from backend.audit import record_audit_log
from backend.database import Base, get_db, utc_now
from backend.models import User
from backend.rate_limit import get_client_ip
from backend.security import require_roles
from backend.seed import seed_database

router = APIRouter(prefix="/api/admin/db", tags=["admin-db"])

REDACTED_COLUMNS = {"password_hash", "token_hash", "totp_secret", "secret"}
TABLE_ALIASES = {
    "watchlists": "watchlist_items",
    "invoices": "escrow_invoices",
}


def _resolve_table(table_name: str) -> Table:
    canonical = TABLE_ALIASES.get(table_name.lower().strip(), table_name.lower().strip())
    table = Base.metadata.tables.get(canonical)
    if table is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Table '{}' does not exist.".format(table_name),
        )
    return table


def _serialize_cell(col_name: str, value: Any) -> Any:
    if col_name in REDACTED_COLUMNS and value is not None:
        return "•••••••• [REDACTED]"
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def _serialize_row(table: Table, row_mapping: Any) -> Dict[str, Any]:
    return {col.name: _serialize_cell(col.name, row_mapping[col.name]) for col in table.columns}


def _column_metadata(table: Table) -> List[Dict[str, Any]]:
    return [
        {
            "name": col.name,
            "type": str(col.type),
            "primary_key": bool(col.primary_key),
            "nullable": bool(col.nullable),
            "redacted": col.name in REDACTED_COLUMNS,
        }
        for col in table.columns
    ]


def _apply_search(stmt, table: Table, search: Optional[str]):
    if not search or not search.strip():
        return stmt, []
    pattern = "%{}%".format(search.strip().lower())
    searchable = [
        func.lower(cast(col, String)).like(pattern)
        for col in table.columns
        if col.name not in REDACTED_COLUMNS
    ]
    if not searchable:
        return stmt, []
    return stmt.where(or_(*searchable)), searchable


def _table_order_by(table: Table):
    for candidate in ("created_at", "issued_at", "updated_at", "sort_order", "lot_number", "id"):
        if candidate in table.c:
            col = table.c[candidate]
            if candidate in ("created_at", "issued_at", "updated_at"):
                return col.desc()
            return col.asc()
    return next(iter(table.columns)).asc()


@router.get("/tables")
async def list_database_tables(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    tables_info: List[Dict[str, Any]] = []
    for name in sorted(Base.metadata.tables.keys()):
        table = Base.metadata.tables[name]
        count = int((await session.scalar(select(func.count()).select_from(table))) or 0)
        tables_info.append(
            {
                "name": name,
                "row_count": count,
                "columns": _column_metadata(table),
            }
        )
    return {
        "tables": tables_info,
        "total_tables": len(tables_info),
        "total_rows": sum(t["row_count"] for t in tables_info),
        "server_now": utc_now().isoformat(),
    }


@router.get("/tables/{table_name}")
async def get_table_rows(
    table_name: str,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    search: Optional[str] = Query(default=None, max_length=120),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    table = _resolve_table(table_name)

    count_stmt = select(func.count()).select_from(table)
    count_stmt, _ = _apply_search(count_stmt, table, search)
    total = int((await session.scalar(count_stmt)) or 0)

    rows_stmt = select(table)
    rows_stmt, _ = _apply_search(rows_stmt, table, search)
    rows_stmt = rows_stmt.order_by(_table_order_by(table)).offset(offset).limit(limit)

    result = await session.execute(rows_stmt)
    rows = [_serialize_row(table, rm) for rm in result.mappings().all()]

    return {
        "table": table.name,
        "columns": _column_metadata(table),
        "rows": rows,
        "total": total,
        "limit": limit,
        "offset": offset,
        "server_now": utc_now().isoformat(),
    }


@router.get("/export/{table_name}")
async def export_table_data(
    table_name: str,
    export_format: str = Query(default="csv", alias="format"),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
):
    table = _resolve_table(table_name)
    fmt = export_format.lower().strip()
    if fmt not in ("csv", "json"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format must be 'csv' or 'json'.",
        )

    stmt = select(table).order_by(_table_order_by(table))
    result = await session.execute(stmt)
    rows = [_serialize_row(table, rm) for rm in result.mappings().all()]
    filename = "luxeauctions_{}.{}".format(table.name, fmt)

    if fmt == "json":
        return JSONResponse(
            content={"table": table.name, "exported_at": utc_now().isoformat(), "rows": rows},
            headers={"Content-Disposition": 'attachment; filename="{}"'.format(filename)},
        )

    buf = io.StringIO()
    col_names = [col.name for col in table.columns]
    writer = csv.DictWriter(buf, fieldnames=col_names)
    writer.writeheader()
    for row in rows:
        safe_row = {}
        for k, v in row.items():
            if isinstance(v, (dict, list)):
                safe_row[k] = json.dumps(v)
            else:
                safe_row[k] = "" if v is None else str(v)
        writer.writerow(safe_row)

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="{}"'.format(filename)},
    )


@router.post("/reset-seed")
async def reset_and_reseed_demo(
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    await seed_database(reset=True)
    # Re-resolve actor_id safely (reset clears non-demo users while recreating demo admin).
    actor_id = await session.scalar(select(User.id).where(User.id == current_user.id))
    if actor_id is None:
        actor_id = await session.scalar(select(User.id).where(User.email == "admin@luxeauctions.com"))
    await record_audit_log(
        session=session,
        action="admin.database_reset_seed",
        entity_type="database",
        entity_id="all_tables",
        actor_id=actor_id,
        ip_address=get_client_ip(request),
        metadata={"triggered_by": current_user.email},
    )
    await session.commit()
    return {
        "status": "ok",
        "message": "Database reset and demo seed data regenerated with fresh live timers.",
        "server_now": utc_now().isoformat(),
    }
