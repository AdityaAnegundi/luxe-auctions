"""PowerShell-friendly CLI database inspector for LuxeAuctions.

Usage:
    python -m backend.db_inspect
    python -m backend.db_inspect --table bids --limit 20
    python -m backend.db_inspect --schema
    python -m backend.db_inspect --table lots --schema
"""

import argparse
import asyncio
from typing import Any, List, Optional, Sequence

from sqlalchemy import func, select

import backend.models  # noqa: F401
from backend.config import get_settings
from backend.database import Base, dispose_engine, get_session_factory
from backend.routers.admin_db import REDACTED_COLUMNS, TABLE_ALIASES


def _truncate(val: Any, width: int = 32) -> str:
    if val is None:
        return "NULL"
    text = str(val).replace("\n", " ").replace("\r", " ")
    if len(text) > width:
        return text[: width - 1] + "…"
    return text


def _print_ascii_table(headers: Sequence[str], rows: Sequence[Sequence[str]]) -> None:
    widths = [len(h) for h in headers]
    for row in rows:
        for i, cell in enumerate(row):
            if len(cell) > widths[i]:
                widths[i] = len(cell)

    sep = "+-" + "-+-".join("-" * w for w in widths) + "-+"

    def fmt_row(vals: Sequence[str]) -> str:
        return "| " + " | ".join(v.ljust(widths[i]) for i, v in enumerate(vals)) + " |"

    print(sep)
    print(fmt_row(headers))
    print(sep)
    for row in rows:
        print(fmt_row(row))
    print(sep)


async def inspect_db(table_name: Optional[str], limit: int, show_schema: bool) -> None:
    settings = get_settings()
    session_factory = get_session_factory()
    print("Database URL: {}".format(settings.database_url))
    print()

    async with session_factory() as session:
        if not table_name:
            rows: List[List[str]] = []
            total = 0
            for name in sorted(Base.metadata.tables.keys()):
                tbl = Base.metadata.tables[name]
                cnt = int((await session.scalar(select(func.count()).select_from(tbl))) or 0)
                total += cnt
                rows.append([name, str(cnt), str(len(tbl.columns))])
            _print_ascii_table(["TABLE", "ROWS", "COLUMNS"], rows)
            print("Total: {} tables, {} rows".format(len(rows), total))

            if show_schema:
                print()
                for name in sorted(Base.metadata.tables.keys()):
                    tbl = Base.metadata.tables[name]
                    print("Schema: {}".format(name))
                    srows = [
                        [
                            c.name,
                            str(c.type),
                            "PK" if c.primary_key else "",
                            "NULL" if c.nullable else "NOT NULL",
                        ]
                        for c in tbl.columns
                    ]
                    _print_ascii_table(["COLUMN", "TYPE", "KEY", "NULLABLE"], srows)
                    print()
            return

        canonical = TABLE_ALIASES.get(table_name.lower().strip(), table_name.lower().strip())
        tbl = Base.metadata.tables.get(canonical)
        if tbl is None:
            print("Error: table '{}' not found.".format(table_name))
            print("Available tables: {}".format(", ".join(sorted(Base.metadata.tables.keys()))))
            return

        if show_schema:
            print("Schema: {}".format(tbl.name))
            srows = [
                [
                    c.name,
                    str(c.type),
                    "PK" if c.primary_key else "",
                    "NULL" if c.nullable else "NOT NULL",
                ]
                for c in tbl.columns
            ]
            _print_ascii_table(["COLUMN", "TYPE", "KEY", "NULLABLE"], srows)
            print()

        col_names = [c.name for c in tbl.columns][:8]
        total_cnt = int((await session.scalar(select(func.count()).select_from(tbl))) or 0)
        stmt = select(tbl).limit(limit)
        if "created_at" in tbl.c:
            stmt = stmt.order_by(tbl.c.created_at.desc())
        elif "issued_at" in tbl.c:
            stmt = stmt.order_by(tbl.c.issued_at.desc())
        result = await session.execute(stmt)
        records = result.mappings().all()

        print("Table: {} (showing {} of {} rows, first {} columns)".format(
            tbl.name, len(records), total_cnt, len(col_names)
        ))
        data_rows: List[List[str]] = []
        for rm in records:
            row_vals: List[str] = []
            for cn in col_names:
                val = rm[cn]
                if cn in REDACTED_COLUMNS and val is not None:
                    row_vals.append("[REDACTED]")
                else:
                    row_vals.append(_truncate(val, 26))
            data_rows.append(row_vals)
        _print_ascii_table([c.upper() for c in col_names], data_rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect LuxeAuctions database tables from PowerShell.")
    parser.add_argument("--table", type=str, default=None, help="Inspect rows of a specific table.")
    parser.add_argument("--limit", type=int, default=20, help="Maximum rows to display (default: 20).")
    parser.add_argument("--schema", action="store_true", help="Print column schema metadata.")
    args = parser.parse_args()
    asyncio.run(inspect_db(args.table, args.limit, args.schema))
    asyncio.run(dispose_engine())


if __name__ == "__main__":
    main()
